/** Windows 凭据管理器里的目标名。和原来的自动填写用同一条，重装超拼 iOA 也不会另存一份。 */
export const HAXUN_CREDENTIAL_TARGET = 'HaxunVPN/login'

/** 只记录开关和选用的认证器账号。邮箱和密码不进这个文件。 */
export const HAXUN_AUTOFILL_PREF_FILE = 'haxun-autofill.json'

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

export type FillPlan =
  | { action: 'wait'; phase: Exclude<FillPhase, 'filled' | 'code-filled' | 'failed'> }
  | { action: 'fill'; email: boolean; password: boolean; phase: 'filled' }
  | { action: 'fill-code'; phase: 'code-filled' }

export type AutofillPref = {
  enabled: boolean
  /** 认证器账号 id；空字符串表示用默认账号（或唯一账号） */
  totpAccountId: string
}

export function serializeAutofillPref(pref: AutofillPref | boolean): string {
  if (typeof pref === 'boolean') {
    return JSON.stringify({ enabled: pref === true, totpAccountId: '' })
  }
  return JSON.stringify({
    enabled: pref.enabled === true,
    totpAccountId: typeof pref.totpAccountId === 'string' ? pref.totpAccountId : ''
  })
}

export function readAutofillPref(raw: string | null | undefined): AutofillPref {
  if (!raw) {
    return { enabled: false, totpAccountId: '' }
  }
  try {
    const parsed = JSON.parse(raw) as { enabled?: unknown; totpAccountId?: unknown }
    return {
      enabled: parsed.enabled === true,
      totpAccountId: typeof parsed.totpAccountId === 'string' ? parsed.totpAccountId : ''
    }
  } catch {
    return { enabled: false, totpAccountId: '' }
  }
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

export function phaseLabel(phase: FillPhase, enabled: boolean, saved = false): string {
  if (!enabled) {
    return saved ? '自动填写已关闭。登录信息仍留在凭据管理器里' : '自动填写已关闭'
  }
  switch (phase) {
    case 'no-login':
      return '还没有保存公司邮箱和账号密码'
    case 'no-client':
      return '超拼 iOA 还没打开。打开后，登录框出现时会自动填写'
    case 'no-form':
      return '自动填写已开启。当前不是登录页'
    case 'mfa':
      return '请确认动态验证码，再点击登录。没有可用的认证器账号时需要自己输入'
    case 'busy':
      return '登录框正在验证，稍后再填写'
    case 'present':
    case 'filled':
      return '已填入公司邮箱和账号密码。出现动态验证码时会继续填写'
    case 'code-filled':
      return '已填入动态验证码。请确认后点击登录，不会自动点'
    case 'failed':
      return '登录框已出现，但没有写进去，会继续重试'
    default:
      return '自动填写已开启'
  }
}
