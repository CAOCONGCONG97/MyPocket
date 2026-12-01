import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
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
  encodeTickInput,
  helperArgs,
  resolveHelperPath,
  type HaxunClientTarget,
  type HelperOp
} from './helper-protocol'

export type HaxunAutofillState = {
  enabled: boolean
  saved: boolean
  account: string
  phase: FillPhase
  totpAccountId: string
}

export type TotpCodeProvider = () => { code: string; accountId: string; name: string } | null

export type HaxunAutofillOptions = {
  credentialTarget?: string
  client?: HaxunClientTarget
  intervalMs?: number
  helperPath?: string
  totpProvider?: TotpCodeProvider
}

type WorkerResult = { stdout: string; stderr: string }

const FILL_PHASES: readonly FillPhase[] = [
  'no-login',
  'no-client',
  'no-form',
  'mfa',
  'busy',
  'present',
  'filled',
  'code-filled',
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
  private totpAccountId = ''
  private phase: FillPhase = 'no-login'
  private tickTimer: NodeJS.Timeout | null = null
  private ticking = false
  private stopping = false
  private readonly credentialTarget: string
  private readonly client: HaxunClientTarget
  private readonly intervalMs: number
  private readonly helperPathOverride: string | undefined
  private totpProvider: TotpCodeProvider | null

  constructor(options: HaxunAutofillOptions = {}) {
    this.credentialTarget = options.credentialTarget ?? HAXUN_CREDENTIAL_TARGET
    this.client = options.client ?? defaultClientTarget(process.env.ProgramFiles)
    this.intervalMs = options.intervalMs ?? 1500
    this.helperPathOverride = options.helperPath
    this.totpProvider = options.totpProvider ?? null
  }

  setTotpProvider(provider: TotpCodeProvider | null): void {
    this.totpProvider = provider
  }

  selectedTotpAccountId(): string {
    return this.totpAccountId
  }

  init(): void {
    const pref = readAutofillPref(this.readPrefRaw())
    this.enabled = pref.enabled
    this.totpAccountId = pref.totpAccountId
    this.purgeLegacyWorkerScript()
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
    ipcMain.handle('haxun:setTotpAccount', (_event, accountId: string) => {
      this.totpAccountId = typeof accountId === 'string' ? accountId : ''
      this.writePref()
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
      phase: this.enabled ? this.phase : 'no-login',
      totpAccountId: this.totpAccountId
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
    writeFileSync(
      path,
      serializeAutofillPref({ enabled: this.enabled, totpAccountId: this.totpAccountId }),
      'utf8'
    )
  }

  /** 旧版会把可改的 ps1 写进 userData；内置助手启用后清掉它。 */
  private purgeLegacyWorkerScript(): void {
    try {
      const legacy = join(app.getPath('userData'), 'haxun-autofill-worker.ps1')
      if (existsSync(legacy)) {
        unlinkSync(legacy)
      }
    } catch {
      // ignore
    }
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
    const tick = () => {
      void this.runTick()
    }
    tick()
    this.tickTimer = setInterval(tick, this.intervalMs)
  }

  private stopWatch(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer)
      this.tickTimer = null
    }
  }

  private async runTick(): Promise<void> {
    if (this.ticking || this.stopping || !this.enabled) {
      return
    }
    this.ticking = true
    try {
      const totp = this.totpProvider?.() ?? null
      const stdin = encodeTickInput(totp?.code ?? null)
      const parsed = parseJsonLine((await this.run('tick', stdin)).stdout)
      const phase = parsed?.phase
      if (typeof phase === 'string' && isFillPhase(phase)) {
        this.phase = phase
      }
    } catch {
      this.phase = 'failed'
    } finally {
      this.ticking = false
    }
  }

  private helperPath(): string {
    return resolveHelperPath(this.helperPathOverride)
  }

  private spawn(op: HelperOp): ChildProcessWithoutNullStreams {
    if (process.platform !== 'win32') {
      throw new Error('超拼 iOA 自动填写只在 Windows 上可用')
    }
    const path = this.helperPath()
    if (!existsSync(path)) {
      throw new Error('找不到内置填写助手，请重新安装私人口袋')
    }
    const { command, args } = helperArgs(path, op, {
      target: this.credentialTarget,
      parentPid: process.pid,
      client: this.client,
      intervalMs: this.intervalMs
    })
    return spawn(command, args, { windowsHide: true, stdio: 'pipe' })
  }

  private run(op: Exclude<HelperOp, 'watch'>, stdin?: string): Promise<WorkerResult> {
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
