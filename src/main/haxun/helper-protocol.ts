import { join } from 'node:path'
import { existsSync } from 'node:fs'

/** 超拼 iOA 客户端：只认装在这个路径、标题对得上的窗口 */
export type HaxunClientTarget = {
  clientPath: string
  windowClass: string
  windowTitle: string
}

export function defaultClientTarget(programFiles = 'C:\\Program Files'): HaxunClientTarget {
  return {
    clientPath: `${programFiles.replace(/[\\/]+$/, '')}\\HaxunVPN\\haxun-ui.exe`,
    windowClass: 'WailsWebviewWindow',
    windowTitle: '超拼iOA零信任'
  }
}

export type HelperOp = 'query' | 'save' | 'forget' | 'tick' | 'watch'

/** 安装后在 resources/haxun-fill；开发时在仓库 resources/haxun-fill。绝不写到 userData。 */
export function resolveHelperPath(override?: string): string {
  if (override) {
    return override
  }
  const candidates = [
    join(process.resourcesPath || '', 'haxun-fill', 'haxun-fill.exe'),
    join(__dirname, '../../resources/haxun-fill/haxun-fill.exe'),
    join(__dirname, '../../../resources/haxun-fill/haxun-fill.exe')
  ]
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as typeof import('electron')
    if (electron?.app?.getAppPath) {
      candidates.splice(1, 0, join(electron.app.getAppPath(), 'resources', 'haxun-fill', 'haxun-fill.exe'))
    }
  } catch {
    // 单测环境可能没有 electron
  }
  for (const path of candidates) {
    if (path && existsSync(path)) {
      return path
    }
  }
  return candidates[0] ?? 'haxun-fill.exe'
}

/** 命令行里只有操作名、凭据条目名和窗口特征，邮箱、密码、验证码一律走标准输入 */
export function helperArgs(
  helperPath: string,
  op: HelperOp,
  options: { target: string; parentPid?: number; client: HaxunClientTarget; intervalMs?: number }
): { command: string; args: string[] } {
  const args = ['-Op', op, '-Target', options.target]
  if (op === 'tick' || op === 'watch') {
    args.push(
      '-ClientPath',
      options.client.clientPath,
      '-WindowClass',
      options.client.windowClass,
      '-WindowTitle',
      options.client.windowTitle
    )
  }
  if (op === 'watch') {
    args.push('-ParentPid', String(options.parentPid ?? 0), '-IntervalMs', String(options.intervalMs ?? 1500))
  }
  return { command: helperPath, args }
}

/** save 的标准输入：第一行邮箱，第二行密码的 Base64；password 为 null 时第二行留空，表示沿用已保存的密码 */
export function encodeSaveInput(account: string, password: string | null): string {
  const encoded = password === null ? '' : Buffer.from(password, 'utf8').toString('base64')
  return `${account}\n${encoded}\n`
}

/**
 * 没带登录时仍是一行验证码，兼容旧助手。
 * 带登录时三行：邮箱、密码的 Base64、验证码。密码不进命令行，也不再写入当次 Windows 凭据。
 */
export function encodeTickInput(
  totpCode: string | null,
  login?: { account: string; password: string } | null
): string {
  if (!login) {
    return totpCode ? `${totpCode}\n` : '\n'
  }
  const encoded = Buffer.from(login.password, 'utf8').toString('base64')
  return `${login.account}\n${encoded}\n${totpCode ?? ''}\n`
}
