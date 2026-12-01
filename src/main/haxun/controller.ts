import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import workerSource from './worker.ps1?raw'
import {
  HAXUN_AUTOFILL_PREF_FILE,
  HAXUN_CREDENTIAL_TARGET,
  checkAccount,
  checkPassword,
  readAutofillPref,
  serializeAutofillPref,
  type FillPhase
} from '../../shared/haxun-autofill'
import {
  defaultClientTarget,
  encodeSaveInput,
  workerArgs,
  workerScriptText,
  type HaxunClientTarget,
  type WorkerOp
} from './worker-protocol'

export type HaxunAutofillState = {
  enabled: boolean
  saved: boolean
  account: string
  phase: FillPhase
}

export type HaxunAutofillOptions = {
  credentialTarget?: string
  client?: HaxunClientTarget
  intervalMs?: number
}

type WorkerResult = { stdout: string; stderr: string }

function powershellPath(): string {
  const root = process.env.SystemRoot || 'C:\\Windows'
  return join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

const FILL_PHASES: readonly FillPhase[] = [
  'no-login',
  'no-client',
  'no-form',
  'mfa',
  'busy',
  'present',
  'filled',
  'failed'
]

function isFillPhase(value: string): value is FillPhase {
  return (FILL_PHASES as readonly string[]).includes(value)
}

function workerError(stderr: string): Error {
  const known = ['登录信息不完整', '还没有保存过密码', '写入凭据管理器失败', '没有收到登录信息', '登录信息无法读取']
  return new Error(known.find((item) => stderr.includes(item)) ?? '自动填写没有完成')
}

function parseJsonLine(text: string): Record<string, unknown> | null {
  const line = text
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter((item) => item.startsWith('{'))
    .at(-1)
  if (!line) {
    return null
  }
  try {
    return JSON.parse(line) as Record<string, unknown>
  } catch {
    return null
  }
}

export class HaxunAutofillController {
  private enabled = false
  private saved = false
  private account = ''
  private phase: FillPhase = 'no-login'
  private watchChild: ChildProcessWithoutNullStreams | null = null
  private stopping = false
  private restartTimer: NodeJS.Timeout | null = null
  private readonly credentialTarget: string
  private readonly client: HaxunClientTarget
  private readonly intervalMs: number | undefined

  constructor(options: HaxunAutofillOptions = {}) {
    this.credentialTarget = options.credentialTarget ?? HAXUN_CREDENTIAL_TARGET
    this.client = options.client ?? defaultClientTarget(process.env.ProgramFiles)
    this.intervalMs = options.intervalMs
  }

  init(): void {
    this.enabled = readAutofillPref(this.readPrefRaw())
    ipcMain.handle('haxun:state', () => this.state())
    ipcMain.handle('haxun:refresh', () => this.refresh())
    ipcMain.handle(
      'haxun:save',
      async (_event, input: { account?: string; password?: string; confirm?: string }) => {
        const account = checkAccount(input?.account ?? '')
        if (!account.ok) {
          throw new Error(account.message)
        }
        const current = await this.refresh()
        const password = checkPassword(input?.password ?? '', input?.confirm ?? '', current.saved)
        if (!password.ok) {
          throw new Error(password.message)
        }
        this.stopWatch()
        try {
          await this.run('save', encodeSaveInput(account.account, password.password))
        } catch (error) {
          if (this.enabled) {
            this.startWatch()
          }
          throw error
        }
        this.enabled = true
        this.writePref()
        this.saved = true
        this.account = account.account
        this.phase = 'no-client'
        this.startWatch()
        return this.state()
      }
    )
    ipcMain.handle('haxun:forget', async () => {
      await this.run('forget')
      this.saved = false
      this.account = ''
      this.enabled = false
      this.phase = 'no-login'
      this.writePref()
      this.stopWatch()
      return this.state()
    })
    ipcMain.handle('haxun:enabled', async (_event, enabled: boolean) => {
      if (enabled) {
        const current = await this.refresh()
        if (!current.saved) {
          throw new Error('请先保存公司邮箱和账号密码')
        }
      }
      this.enabled = enabled === true
      this.writePref()
      if (this.enabled) {
        this.phase = 'no-client'
        this.startWatch()
      } else {
        this.phase = 'no-login'
        this.stopWatch()
      }
      return this.state()
    })
  }

  /** 只有用户在私人口袋里亲手开过才启动；凭据管理器里已有同名条目也不会自动打开 */
  startIfEnabled(): void {
    if (!this.enabled) {
      return
    }
    void this.refresh()
      .then((state) => {
        if (state.saved && this.enabled) {
          this.phase = 'no-client'
          this.startWatch()
        }
      })
      .catch(() => {
        this.phase = 'failed'
      })
  }

  stop(): void {
    this.stopping = true
    this.stopWatch()
  }

  private state(): HaxunAutofillState {
    return {
      enabled: this.enabled,
      saved: this.saved,
      account: this.account,
      phase: this.enabled ? this.phase : 'no-login'
    }
  }

  private prefPath(): string {
    return join(app.getPath('userData'), HAXUN_AUTOFILL_PREF_FILE)
  }

  private readPrefRaw(): string | null {
    try {
      return readFileSync(this.prefPath(), 'utf8')
    } catch {
      return null
    }
  }

  private writePref(): void {
    const path = this.prefPath()
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, serializeAutofillPref(this.enabled), 'utf8')
  }

  private ensureScript(): string {
    const path = join(app.getPath('userData'), 'haxun-autofill-worker.ps1')
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, workerScriptText(workerSource), 'utf8')
    return path
  }

  private async refresh(): Promise<HaxunAutofillState> {
    const parsed = parseJsonLine((await this.run('query')).stdout)
    this.saved = parsed?.saved === true
    this.account = this.saved && typeof parsed?.account === 'string' ? parsed.account : ''
    if (!this.saved) {
      this.phase = 'no-login'
    }
    return this.state()
  }

  private startWatch(): void {
    if (process.platform !== 'win32' || this.stopping) {
      return
    }
    this.stopWatch()
    const child = this.spawn('watch')
    child.stdin.end()
    this.watchChild = child
    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const parsed = parseJsonLine(line)
        const phase = parsed?.phase
        if (typeof phase === 'string' && isFillPhase(phase)) {
          this.phase = phase
        }
      }
    })
    child.stderr.resume()
    child.on('error', () => {
      this.phase = 'failed'
    })
    child.on('exit', () => {
      if (this.watchChild !== child) {
        return
      }
      this.watchChild = null
      if (this.enabled && !this.stopping) {
        this.restartTimer = setTimeout(() => this.startWatch(), 2000)
      }
    })
  }

  private stopWatch(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    const child = this.watchChild
    this.watchChild = null
    if (child && !child.killed) {
      child.kill()
    }
  }

  private spawn(op: WorkerOp): ChildProcessWithoutNullStreams {
    if (process.platform !== 'win32') {
      throw new Error('超拼 iOA 自动填写只在 Windows 上可用')
    }
    return spawn(
      powershellPath(),
      workerArgs(this.ensureScript(), op, {
        target: this.credentialTarget,
        parentPid: process.pid,
        client: this.client,
        intervalMs: this.intervalMs
      }),
      { windowsHide: true, stdio: 'pipe' }
    )
  }

  private run(op: Exclude<WorkerOp, 'watch'>, stdin?: string): Promise<WorkerResult> {
    const child = this.spawn(op)
    return new Promise((resolve, reject) => {
      let stdout = ''
      let stderr = ''
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk
      })
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk
      })
      child.on('error', () => reject(new Error('无法启动自动填写')))
      child.on('exit', (code) => {
        if (code === 0) {
          resolve({ stdout, stderr })
          return
        }
        reject(workerError(stderr))
      })
      if (stdin) {
        child.stdin.write(stdin, 'utf8')
      }
      child.stdin.end()
    })
  }
}
