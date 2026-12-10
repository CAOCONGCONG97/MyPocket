import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { app, globalShortcut, ipcMain, Notification } from 'electron'
import {
  HAXUN_AUTOFILL_PREF_FILE,
  HAXUN_CREDENTIAL_TARGET,
  HAXUN_DEFAULT_HOTKEY,
  HAXUN_SCAN_INTERVAL_MS,
  HAXUN_SCAN_WINDOW_MS,
  checkAccount,
  checkPassword,
  formatHotkeyLabel,
  normalizeHotkey,
  readAutofillPref,
  serializeAutofillPref,
  type FillPhase
} from '../../shared/haxun-autofill'
import type { HaxunVaultPort } from '../../shared/haxun-vault'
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
  hotkey: string
  hotkeyLabel: string
  scanning: boolean
  scanRemainingMs: number
  vaultLocked: boolean
}

export type TotpCodeProvider = () => { code: string; accountId: string; name: string } | null

export type HaxunAutofillOptions = {
  credentialTarget?: string
  client?: HaxunClientTarget
  intervalMs?: number
  scanWindowMs?: number
  helperPath?: string
  totpProvider?: TotpCodeProvider
  /** 单测里关掉真正的全局快捷键注册 */
  registerHotkeys?: boolean
  notify?: (title: string, body: string) => void
  /** 密码库是重启后的来源。不传时只保留旧的会话凭据路径，便于单测。 */
  vault?: HaxunVaultPort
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
  'failed',
  'armed-idle'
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
  private hotkey = HAXUN_DEFAULT_HOTKEY
  private phase: FillPhase = 'no-login'
  private tickTimer: NodeJS.Timeout | null = null
  private scanStopTimer: NodeJS.Timeout | null = null
  private scanEndsAt = 0
  private ticking = false
  private stopping = false
  private registeredHotkey: string | null = null
  private readonly credentialTarget: string
  private readonly client: HaxunClientTarget
  private readonly intervalMs: number
  private readonly scanWindowMs: number
  private readonly helperPathOverride: string | undefined
  private readonly shouldRegisterHotkeys: boolean
  private readonly notify: (title: string, body: string) => void
  private totpProvider: TotpCodeProvider | null
  private vaultEntryId = ''
  private vaultLocked = false
  private readonly vault: HaxunVaultPort | null

  constructor(options: HaxunAutofillOptions = {}) {
    this.credentialTarget = options.credentialTarget ?? HAXUN_CREDENTIAL_TARGET
    this.client = options.client ?? defaultClientTarget(process.env.ProgramFiles)
    this.intervalMs = options.intervalMs ?? HAXUN_SCAN_INTERVAL_MS
    this.scanWindowMs = options.scanWindowMs ?? HAXUN_SCAN_WINDOW_MS
    this.helperPathOverride = options.helperPath
    this.totpProvider = options.totpProvider ?? null
    this.shouldRegisterHotkeys = options.registerHotkeys !== false && process.platform === 'win32'
    this.notify =
      options.notify ??
      ((title, body) => {
        if (!Notification.isSupported()) {
          return
        }
        new Notification({ title, body }).show()
      })
    this.vault = options.vault ?? null
  }

  setTotpProvider(provider: TotpCodeProvider | null): void {
    this.totpProvider = provider
  }

  selectedTotpAccountId(): string {
    return this.totpAccountId
  }

  hotkeyLabel(): string {
    return formatHotkeyLabel(this.hotkey)
  }

  hotkeyAccelerator(): string {
    return this.hotkey
  }

  isScanning(): boolean {
    return this.scanEndsAt > Date.now()
  }

  init(): void {
    const pref = readAutofillPref(this.readPrefRaw())
    this.enabled = pref.enabled
    this.totpAccountId = pref.totpAccountId
    this.hotkey = pref.hotkey
    this.vaultEntryId = pref.vaultEntryId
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
        this.stopScan()
        const storedPassword = await this.persistLogin(account.account, password.password)
        await this.run('save', encodeSaveInput(account.account, storedPassword))
        this.enabled = true
        this.saved = true
        this.account = account.account
        this.vaultLocked = false
        this.phase = 'armed-idle'
        this.writePref()
        this.syncHotkeyRegistration()
        return this.state()
      }
    )
    ipcMain.handle('haxun:forget', async () => {
      this.vault?.forget(this.vaultEntryId)
      await this.run('forget')
      this.saved = false
      this.account = ''
      this.vaultEntryId = ''
      this.vaultLocked = false
      this.enabled = false
      this.phase = 'no-login'
      this.writePref()
      this.stopScan()
      this.syncHotkeyRegistration()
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
        this.phase = 'armed-idle'
      } else {
        this.phase = 'no-login'
        this.stopScan()
      }
      this.syncHotkeyRegistration()
      return this.state()
    })
    ipcMain.handle('haxun:setTotpAccount', (_event, accountId: string) => {
      this.totpAccountId = typeof accountId === 'string' ? accountId : ''
      this.writePref()
      return this.state()
    })
    ipcMain.handle('haxun:setHotkey', (_event, hotkey: string) => {
      this.hotkey = normalizeHotkey(hotkey)
      this.writePref()
      this.syncHotkeyRegistration()
      return this.state()
    })
    ipcMain.handle('haxun:triggerScan', () => this.triggerScan())
  }

  /** 启动时只注册快捷键，绝不开始常驻扫描。 */
  startIfEnabled(): void {
    if (!this.enabled) {
      this.syncHotkeyRegistration()
      return
    }
    void this.refresh()
      .then((state) => {
        if (state.saved && this.enabled && !state.vaultLocked) {
          this.phase = 'armed-idle'
        }
        this.syncHotkeyRegistration()
      })
      .catch(() => {
        this.phase = 'failed'
        this.syncHotkeyRegistration()
      })
  }

  /** 快捷键或托盘菜单：开启约 30 秒限时扫描。 */
  triggerScan(): HaxunAutofillState {
    if (!this.enabled) {
      throw new Error('请先打开「允许快捷键填写」')
    }
    if (!this.saved) {
      throw new Error('请先保存公司邮箱和账号密码')
    }
    if (process.platform !== 'win32') {
      throw new Error('安全助手填写只在 Windows 上可用')
    }
    this.beginScanWindow()
    return this.state()
  }

  stop(): void {
    this.stopping = true
    this.stopScan()
    this.unregisterHotkey()
  }

  private state(): HaxunAutofillState {
    const scanning = this.scanEndsAt > Date.now()
    return {
      enabled: this.enabled,
      saved: this.saved,
      account: this.account,
      phase: this.enabled ? this.phase : 'no-login',
      totpAccountId: this.totpAccountId,
      hotkey: this.hotkey,
      hotkeyLabel: formatHotkeyLabel(this.hotkey),
      scanning,
      scanRemainingMs: scanning ? Math.max(0, this.scanEndsAt - Date.now()) : 0,
      vaultLocked: this.vaultLocked
    }
  }

  /**
   * 密码库记下邮箱和密码。password 为空表示沿用库里已有的密码。
   * 返回值只交给填写助手的标准输入，用来补上当次登录凭据，重启后由 refresh 再装一次。
   */
  private async persistLogin(account: string, password: string | null): Promise<string> {
    if (!this.vault) {
      if (!password) {
        throw new Error('请输入账号密码')
      }
      return password
    }
    const saved = this.vault.save(this.vaultEntryId, account, password)
    this.vaultEntryId = saved.id
    const stored = this.vault.read(saved.id)
    if (!stored.ok) {
      throw new Error(stored.locked ? '密码库还锁着，没能写入哈讯登录' : '没有写入密码库')
    }
    return stored.record.password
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
      serializeAutofillPref({
        enabled: this.enabled,
        totpAccountId: this.totpAccountId,
        hotkey: this.hotkey,
        vaultEntryId: this.vaultEntryId
      }),
      'utf8'
    )
  }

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
    if (this.vault) {
      const found = this.vault.read(this.vaultEntryId)
      if (found.ok) {
        this.vaultEntryId = found.record.id
        this.saved = true
        this.account = found.record.account
        this.vaultLocked = false
        await this.run('save', encodeSaveInput(found.record.account, found.record.password))
        if (this.enabled && this.scanEndsAt <= Date.now()) {
          this.phase = 'armed-idle'
        }
        this.writePref()
        return this.state()
      }
      this.vaultLocked = found.locked
      if (found.locked) {
        this.saved = this.vaultEntryId.trim().length > 0
        this.account = ''
        this.phase = 'no-login'
        return this.state()
      }
    }
    this.vaultLocked = false
    const parsed = parseJsonLine((await this.run('query')).stdout)
    this.saved = parsed?.saved === true
    this.account = this.saved && typeof parsed?.account === 'string' ? parsed.account : ''
    if (!this.saved) {
      this.phase = 'no-login'
    } else if (this.enabled && this.scanEndsAt <= Date.now()) {
      this.phase = 'armed-idle'
    }
    return this.state()
  }

  private beginScanWindow(): void {
    if (this.stopping) {
      return
    }
    this.stopScan()
    this.scanEndsAt = Date.now() + this.scanWindowMs
    this.phase = 'no-client'
    this.notify('私人口袋', `开始填写安全助手（约 ${Math.round(this.scanWindowMs / 1000)} 秒）`)
    const tick = () => {
      void this.runTick()
    }
    tick()
    this.tickTimer = setInterval(tick, this.intervalMs)
    this.scanStopTimer = setTimeout(() => {
      this.stopScan()
      if (this.enabled && this.saved) {
        this.phase = 'armed-idle'
      }
      this.notify('私人口袋', '安全助手限时填写已结束')
    }, this.scanWindowMs)
  }

  private stopScan(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer)
      this.tickTimer = null
    }
    if (this.scanStopTimer) {
      clearTimeout(this.scanStopTimer)
      this.scanStopTimer = null
    }
    this.scanEndsAt = 0
  }

  private async runTick(): Promise<void> {
    if (this.ticking || this.stopping || !this.enabled || this.scanEndsAt <= Date.now()) {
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

  private syncHotkeyRegistration(): void {
    if (!this.shouldRegisterHotkeys) {
      return
    }
    this.unregisterHotkey()
    if (!this.enabled || this.stopping) {
      return
    }
    try {
      const ok = globalShortcut.register(this.hotkey, () => {
        try {
          this.triggerScan()
        } catch {
          // 未保存等情况：静默，设置页会显示原因
        }
      })
      if (ok) {
        this.registeredHotkey = this.hotkey
      } else {
        this.phase = 'failed'
      }
    } catch {
      this.phase = 'failed'
    }
  }

  private unregisterHotkey(): void {
    if (!this.shouldRegisterHotkeys) {
      this.registeredHotkey = null
      return
    }
    if (this.registeredHotkey) {
      try {
        globalShortcut.unregister(this.registeredHotkey)
      } catch {
        // ignore
      }
    } else {
      try {
        globalShortcut.unregister(this.hotkey)
      } catch {
        // ignore
      }
    }
    this.registeredHotkey = null
  }

  private helperPath(): string {
    return resolveHelperPath(this.helperPathOverride)
  }

  private spawn(op: HelperOp): ChildProcessWithoutNullStreams {
    if (process.platform !== 'win32') {
      throw new Error('安全助手填写只在 Windows 上可用')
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
