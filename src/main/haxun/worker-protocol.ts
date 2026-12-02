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

export type WorkerOp = 'query' | 'save' | 'forget' | 'watch'

/** 命令行里只有操作名、凭据条目名和窗口特征，邮箱和密码一律走标准输入 */
export function workerArgs(
  scriptPath: string,
  op: WorkerOp,
  options: { target: string; parentPid: number; client: HaxunClientTarget; intervalMs?: number }
): string[] {
  const args = [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    scriptPath,
    '-Op',
    op,
    '-Target',
    options.target,
    '-ParentPid',
    String(options.parentPid)
  ]
  if (op === 'watch') {
    args.push(
      '-ClientPath',
      options.client.clientPath,
      '-WindowClass',
      options.client.windowClass,
      '-WindowTitle',
      options.client.windowTitle,
      '-IntervalMs',
      String(options.intervalMs ?? 1500)
    )
  }
  return args
}

/** save 的标准输入：第一行邮箱，第二行密码的 Base64；password 为 null 时第二行留空，表示沿用已保存的密码 */
export function encodeSaveInput(account: string, password: string | null): string {
  const encoded = password === null ? '' : Buffer.from(password, 'utf8').toString('base64')
  return `${account}\n${encoded}\n`
}

/**
 * Windows PowerShell 5.1 按系统代码页读没有 BOM 的脚本，中文控件名会变成乱码而永远匹配不上，
 * 所以落盘时要带 UTF-8 BOM。
 */
export function workerScriptText(source: string): string {
  return source.startsWith('\uFEFF') ? source : `\uFEFF${source}`
}
