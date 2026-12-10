/** Windows 凭据管理器里的目标名。和原来的自动填写用同一条，重装超拼 iOA 也不会另存一份。 */
export const HAXUN_CREDENTIAL_TARGET = 'HaxunVPN/login'

/** 只记录开关、认证器账号和快捷键。邮箱和密码不进这个文件。 */
export const HAXUN_AUTOFILL_PREF_FILE = 'haxun-autofill.json'

/** 按下快捷键后限时扫描的时长 */
export const HAXUN_SCAN_WINDOW_MS = 30_000

/** 限时扫描期间的轮询间隔 */
export const HAXUN_SCAN_INTERVAL_MS = 1_500

/** Electron accelerator；Windows 上即 Ctrl+Shift+I */
export const HAXUN_DEFAULT_HOTKEY = 'CommandOrControl+Shift+I'

export type FieldPresence = 'missing' | 'empty' | 'filled' | 'disabled'

export type LoginSnapshot = {
  window: boolean
  email: FieldPresence
  password: FieldPresence
  code: FieldPresence
  codeVisible: boolean
}

export type FillPhase =
  | 'no-login'
  | 'no-client'
  | 'no-form'
  | 'mfa'
  | 'busy'
  | 'present'
  | 'filled'
  | 'code-filled'
  | 'failed'
  | 'armed-idle'

export type FillPlan =
  | { action: 'wait'; phase: Exclude<FillPhase, 'filled' | 'code-filled' | 'failed'> }
  | { action: 'fill'; email: boolean; password: boolean; phase: 'filled' }
  | { action: 'fill-code'; phase: 'code-filled' }

export type AutofillPref = {
  /** 为 true 时注册快捷键；不会常驻后台扫描。关掉则快捷键无效。 */
  enabled: boolean
  /** 认证器账号 id；空字符串表示用默认账号（或唯一账号） */
  totpAccountId: string
  /** Electron 快捷键，如 CommandOrControl+Shift+I */
  hotkey: string
  /** 密码库里哈讯那条的 id。不存邮箱和密码。 */
  vaultEntryId: string
}

export function serializeAutofillPref(pref: AutofillPref | boolean): string {
  if (typeof pref === 'boolean') {
    return JSON.stringify({
      enabled: pref === true,
      totpAccountId: '',
      hotkey: HAXUN_DEFAULT_HOTKEY,
      vaultEntryId: ''
    })
  }
  return JSON.stringify({
    enabled: pref.enabled === true,
    totpAccountId: typeof pref.totpAccountId === 'string' ? pref.totpAccountId : '',
    hotkey: normalizeHotkey(pref.hotkey),
    vaultEntryId: typeof pref.vaultEntryId === 'string' ? pref.vaultEntryId : ''
  })
}

export function readAutofillPref(raw: string | null | undefined): AutofillPref {
  if (!raw) {
    return { enabled: false, totpAccountId: '', hotkey: HAXUN_DEFAULT_HOTKEY, vaultEntryId: '' }
  }
  try {
    const parsed = JSON.parse(raw) as {
      enabled?: unknown
      totpAccountId?: unknown
      hotkey?: unknown
      vaultEntryId?: unknown
    }
    return {
      enabled: parsed.enabled === true,
      totpAccountId: typeof parsed.totpAccountId === 'string' ? parsed.totpAccountId : '',
      hotkey: normalizeHotkey(typeof parsed.hotkey === 'string' ? parsed.hotkey : HAXUN_DEFAULT_HOTKEY),
      vaultEntryId: typeof parsed.vaultEntryId === 'string' ? parsed.vaultEntryId : ''
    }
  } catch {
    return { enabled: false, totpAccountId: '', hotkey: HAXUN_DEFAULT_HOTKEY, vaultEntryId: '' }
  }
}

/** 校验并归一化快捷键；不合法时回退默认。 */
export function normalizeHotkey(value: string | null | undefined): string {
  const raw = (value ?? '').trim()
  if (!raw) {
    return HAXUN_DEFAULT_HOTKEY
  }
  const parts = raw.split('+').map((part) => part.trim()).filter(Boolean)
  if (parts.length < 2) {
    return HAXUN_DEFAULT_HOTKEY
  }
  const key = parts[parts.length - 1]
  const mods = parts.slice(0, -1).map((part) => part.toLowerCase())
  if (!key || key.length > 20) {
    return HAXUN_DEFAULT_HOTKEY
  }
  const allowed = new Set(['commandorcontrol', 'cmdorctrl', 'control', 'ctrl', 'command', 'cmd', 'alt', 'option', 'shift', 'super', 'meta'])
  if (!mods.every((mod) => allowed.has(mod))) {
    return HAXUN_DEFAULT_HOTKEY
  }
  if (!mods.some((mod) => mod === 'commandorcontrol' || mod === 'cmdorctrl' || mod === 'control' || mod === 'ctrl' || mod === 'command' || mod === 'cmd' || mod === 'super' || mod === 'meta')) {
    return HAXUN_DEFAULT_HOTKEY
  }
  const normalizedMods = mods.map((mod) => {
    if (mod === 'ctrl' || mod === 'control' || mod === 'cmdorctrl') return 'CommandOrControl'
    if (mod === 'cmd' || mod === 'command') return 'Command'
    if (mod === 'option') return 'Alt'
    if (mod === 'alt') return 'Alt'
    if (mod === 'shift') return 'Shift'
    if (mod === 'super' || mod === 'meta') return 'Super'
    return 'CommandOrControl'
  })
  // 去重并保序
  const unique: string[] = []
  for (const mod of normalizedMods) {
    if (!unique.includes(mod)) unique.push(mod)
  }
  const keyPart = /^[a-z]$/i.test(key) ? key.toUpperCase() : key
  return [...unique, keyPart].join('+')
}

export function formatHotkeyLabel(accelerator: string): string {
  return normalizeHotkey(accelerator)
    .replace(/CommandOrControl/g, 'Ctrl')
    .replace(/Command/g, 'Cmd')
    .replace(/Control/g, 'Ctrl')
    .replace(/Super/g, 'Win')
}

export type HotkeyKeyboardLike = {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

const MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'OS',
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight'
])

function keyTokenFromEvent(event: HotkeyKeyboardLike): string | null {
  if (MODIFIER_KEYS.has(event.key)) {
    return null
  }
  if (/^F([1-9]|1[0-2])$/i.test(event.key)) {
    return event.key.toUpperCase()
  }
  if (/^[a-z]$/i.test(event.key)) {
    return event.key.toUpperCase()
  }
  if (/^[0-9]$/.test(event.key)) {
    return event.key
  }
  const code = event.code ?? ''
  if (/^Digit[0-9]$/.test(code)) {
    return code.slice(5)
  }
  if (/^Key[A-Z]$/.test(code)) {
    return code.slice(3)
  }
  const named: Record<string, string> = {
    Space: 'Space',
    ' ': 'Space',
    Tab: 'Tab',
    Enter: 'Enter',
    Escape: 'Esc',
    Esc: 'Esc',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Insert: 'Insert',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    '`': '`',
    '-': '-',
    '=': '=',
    '[': '[',
    ']': ']',
    '\\': '\\',
    ';': ';',
    "'": "'",
    ',': ',',
    '.': '.',
    '/': '/'
  }
  if (named[event.key]) {
    return named[event.key]
  }
  if (event.key.length === 1) {
    return event.key.toUpperCase()
  }
  return null
}

/**
 * 把一次真实按键转成 Electron accelerator。
 * 只按修饰键、或没有 Ctrl/Alt/Win 时返回 null（还在组合中或不合格）。
 */
export function acceleratorFromKeyboardEvent(event: HotkeyKeyboardLike): string | null {
  const key = keyTokenFromEvent(event)
  if (!key) {
    return null
  }
  const mods: string[] = []
  if (event.ctrlKey || event.metaKey) {
    mods.push('CommandOrControl')
  }
  if (event.altKey) {
    mods.push('Alt')
  }
  if (event.shiftKey) {
    mods.push('Shift')
  }
  if (mods.length === 0) {
    return null
  }
  return normalizeHotkey([...mods, key].join('+'))
}

export function checkAccount(value: string): { ok: true; account: string } | { ok: false; message: string } {
  const account = value.trim()
  if (!account || account.length > 254 || !account.includes('@') || /\s/.test(account)) {
    return { ok: false, message: '请输入登录框里的公司邮箱' }
  }
  return { ok: true, account }
}

export function checkPassword(
  password: string,
  confirm: string,
  alreadySaved: boolean
): { ok: true; password: string | null } | { ok: false; message: string } {
  if (!password && !confirm) {
    if (alreadySaved) {
      return { ok: true, password: null }
    }
    return { ok: false, message: '请输入账号密码' }
  }
  if (!password || password !== confirm) {
    return { ok: false, message: '两次密码不一致，或密码为空' }
  }
  return { ok: true, password }
}

/**
 * 登录页填邮箱/密码；动态验证码页在有码可填且输入框为空时填验证码。
 * 不会计划点击「验证并登录」。
 */
export function planFill(snapshot: LoginSnapshot, hasLogin: boolean, hasTotp = false): FillPlan {
  if (!hasLogin) {
    return { action: 'wait', phase: 'no-login' }
  }
  if (!snapshot.window) {
    return { action: 'wait', phase: 'no-client' }
  }
  if (snapshot.codeVisible && snapshot.password === 'missing') {
    if (hasTotp && snapshot.code === 'empty') {
      return { action: 'fill-code', phase: 'code-filled' }
    }
    return { action: 'wait', phase: 'mfa' }
  }
  if (snapshot.password === 'missing') {
    return { action: 'wait', phase: 'no-form' }
  }
  if (snapshot.password === 'disabled') {
    return { action: 'wait', phase: 'busy' }
  }
  const email = snapshot.email === 'empty'
  const password = snapshot.password === 'empty'
  if (!email && !password) {
    return { action: 'wait', phase: 'present' }
  }
  return { action: 'fill', email, password, phase: 'filled' }
}

export function phaseLabel(
  phase: FillPhase,
  enabled: boolean,
  saved = false,
  options?: { scanning?: boolean; hotkey?: string; vaultLocked?: boolean }
): string {
  const hotkey = formatHotkeyLabel(options?.hotkey ?? HAXUN_DEFAULT_HOTKEY)
  if (options?.vaultLocked) {
    return '密码库还锁着。解锁后再打开助手，才能继续填写哈讯'
  }
  if (!enabled) {
    return saved
      ? `快捷键填写已关闭（${hotkey} 无效）。登录信息仍留在密码库里`
      : `快捷键填写已关闭（${hotkey} 无效）`
  }
  if (!options?.scanning) {
    if (phase === 'no-login') {
      return '还没有保存公司邮箱和账号密码'
    }
    return `已就绪。按 ${hotkey} 后约 30 秒内每 1.5 秒尝试填写，到时自动停；平时不扫描`
  }
  switch (phase) {
    case 'no-login':
      return '还没有保存公司邮箱和账号密码'
    case 'no-client':
      return '限时扫描中：安全助手还没打开或不是登录窗'
    case 'no-form':
      return '限时扫描中：当前不是登录页'
    case 'mfa':
      return '限时扫描中：请确认动态验证码，再点击登录'
    case 'busy':
      return '限时扫描中：登录框正在验证'
    case 'present':
    case 'filled':
      return '限时扫描中：已填入公司邮箱和账号密码'
    case 'code-filled':
      return '限时扫描中：已填入动态验证码。请确认后点击登录'
    case 'failed':
      return '限时扫描中：没写进去，还会继续试到时间结束'
    case 'armed-idle':
      return `已就绪。按 ${hotkey} 后约 30 秒内尝试填写`
    default:
      return '限时扫描中'
  }
}
