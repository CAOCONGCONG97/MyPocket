/** Windows 凭据管理器里的目标名。和原来的自动填写用同一条，重装超拼 iOA 也不会另存一份。 */
export const HAXUN_CREDENTIAL_TARGET = 'HaxunVPN/login'

/** 只记录开关。邮箱和密码不进这个文件。 */
export const HAXUN_AUTOFILL_PREF_FILE = 'haxun-autofill.json'

export type FieldPresence = 'missing' | 'empty' | 'filled' | 'disabled'

export type LoginSnapshot = {
  window: boolean
  email: FieldPresence
  password: FieldPresence
  codeVisible: boolean
}

export type FillPhase = 'no-login' | 'no-client' | 'no-form' | 'mfa' | 'busy' | 'present' | 'filled' | 'failed'

export type FillPlan =
  | { action: 'wait'; phase: Exclude<FillPhase, 'filled' | 'failed'> }
  | { action: 'fill'; email: boolean; password: boolean; phase: 'filled' }

export function serializeAutofillPref(enabled: boolean): string {
  return JSON.stringify({ enabled: enabled === true })
}

export function readAutofillPref(raw: string | null | undefined): boolean {
  if (!raw) {
    return false
  }
  try {
    const parsed = JSON.parse(raw) as { enabled?: unknown }
    return parsed.enabled === true
  } catch {
    return false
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
 * 只计划填写公司邮箱和账号密码。
 * 动态验证码页面返回 mfa，不会产生验证码填写动作。
 */
export function planFill(snapshot: LoginSnapshot, hasLogin: boolean): FillPlan {
  if (!hasLogin) {
    return { action: 'wait', phase: 'no-login' }
  }
  if (!snapshot.window) {
    return { action: 'wait', phase: 'no-client' }
  }
  if (snapshot.codeVisible && snapshot.password === 'missing') {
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
      return '请手动输入 6 位动态验证码，再点击登录'
    case 'busy':
      return '登录框正在验证，稍后再填写'
    case 'present':
    case 'filled':
      return '已填入公司邮箱和账号密码。请输入动态验证码后点击登录'
    case 'failed':
      return '登录框已出现，但没有写进去，会继续重试'
    default:
      return '自动填写已开启'
  }
}
