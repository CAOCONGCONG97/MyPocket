/**
 * 开机自启注册表：路径和值名含中文时，不能用 Node → reg.exe（命令行代码页会把
 * 「私人口袋」和 exe 路径写坏）。统一走 PowerShell，Unicode 安全。
 */

export const AUTOSTART_RUN_VALUE = '私人口袋'
export const AUTOSTART_RUN_PS_PATH =
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
export const AUTOSTART_APPROVED_PS_PATH =
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'

/** 兼容旧测试/调用：逻辑键路径（reg.exe 风格）。 */
export const AUTOSTART_RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
export const AUTOSTART_APPROVED_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'

export function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''")
}

/** PowerShell -EncodedCommand：UTF-16LE → Base64，避开 Node 传中文脚本时的代码页问题。 */
export function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}

export function buildSetRunValueScript(valueName: string, command: string): string {
  const name = escapePowerShellSingleQuoted(valueName)
  const data = escapePowerShellSingleQuoted(command)
  return [
    `$ErrorActionPreference = 'Stop'`,
    `Set-ItemProperty -LiteralPath '${AUTOSTART_RUN_PS_PATH}' -Name '${name}' -Value '${data}' -Force`
  ].join('; ')
}

export function buildRemoveRunValueScript(valueName: string): string {
  const name = escapePowerShellSingleQuoted(valueName)
  return [
    `$ErrorActionPreference = 'SilentlyContinue'`,
    `Remove-ItemProperty -LiteralPath '${AUTOSTART_RUN_PS_PATH}' -Name '${name}' -Force`
  ].join('; ')
}

export function buildGetRunValueScript(valueName: string): string {
  const name = escapePowerShellSingleQuoted(valueName)
  return [
    `$ErrorActionPreference = 'Stop'`,
    `$v = (Get-ItemProperty -LiteralPath '${AUTOSTART_RUN_PS_PATH}').'${name}'`,
    `if ($null -eq $v) { exit 2 }`,
    // Base64 回传，避免控制台代码页弄坏中文路径
    `[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$v))`
  ].join('; ')
}

/** StartupApproved：12 字节，首字节 0x02=启用，0x03=禁用。 */
export function buildEnableStartupApprovedScript(valueName: string): string {
  const name = escapePowerShellSingleQuoted(valueName)
  return [
    `$ErrorActionPreference = 'Stop'`,
    `if (-not (Test-Path -LiteralPath '${AUTOSTART_APPROVED_PS_PATH}')) { New-Item -Path '${AUTOSTART_APPROVED_PS_PATH}' -Force | Out-Null }`,
    `$bytes = [byte[]](0x02,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00)`,
    `New-ItemProperty -LiteralPath '${AUTOSTART_APPROVED_PS_PATH}' -Name '${name}' -PropertyType Binary -Value $bytes -Force | Out-Null`
  ].join('; ')
}

export function buildRemoveStartupApprovedScript(valueName: string): string {
  const name = escapePowerShellSingleQuoted(valueName)
  return [
    `$ErrorActionPreference = 'SilentlyContinue'`,
    `Remove-ItemProperty -LiteralPath '${AUTOSTART_APPROVED_PS_PATH}' -Name '${name}' -Force`
  ].join('; ')
}

export function buildGetStartupApprovedScript(valueName: string): string {
  const name = escapePowerShellSingleQuoted(valueName)
  return [
    `$ErrorActionPreference = 'Stop'`,
    `$v = (Get-ItemProperty -LiteralPath '${AUTOSTART_APPROVED_PS_PATH}').'${name}'`,
    `if ($null -eq $v) { exit 2 }`,
    `($v | ForEach-Object { $_.ToString('X2') }) -join ''`
  ].join('; ')
}

export function runCommandPointsToPath(command: string, expectedPath: string): boolean {
  const normalized = command.trim().replace(/^"|"$/g, '').replace(/\//g, '\\').toLowerCase()
  const needle = expectedPath.replace(/\//g, '\\').toLowerCase()
  return normalized === needle || normalized.startsWith(needle + ' ')
}

export function startupApprovedHexEnabled(hex: string): boolean | null {
  const cleaned = hex.replace(/\s+/g, '').toLowerCase()
  if (cleaned.length < 2) return null
  if (cleaned.startsWith('02')) return true
  if (cleaned.startsWith('03')) return false
  return null
}

/** @deprecated 保留给旧测试名；请用 runCommandPointsToPath */
export function runQueryPointsToPath(queryOutput: Buffer | string, expectedPath: string): boolean {
  const text = typeof queryOutput === 'string' ? queryOutput : queryOutput.toString('utf8')
  return runCommandPointsToPath(text, expectedPath) || text.toLowerCase().includes(expectedPath.replace(/\//g, '\\').toLowerCase())
}

/** @deprecated 保留给旧测试；请用 startupApprovedHexEnabled */
export function startupApprovedEnabledFromQuery(queryOutput: Buffer | string): boolean | null {
  const text = typeof queryOutput === 'string' ? queryOutput : queryOutput.toString('latin1')
  const spaced = text.match(/REG_BINARY\s+([0-9A-Fa-f]{2})(?:\s+[0-9A-Fa-f]{2})*/i)
  if (spaced) {
    const first = spaced[1].toLowerCase()
    if (first === '02') return true
    if (first === '03') return false
    return null
  }
  return startupApprovedHexEnabled(text)
}
