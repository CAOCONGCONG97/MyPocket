/**
 * 对本机已安装路径做一次自启写入验证（不启动 UI）。
 * 优先 D:\mypocket\私人口袋.exe，其次 release\win-unpacked。
 * 用法：node scripts/verify-autostart.mjs
 *
 * 必须用 PowerShell -EncodedCommand：Node→reg.exe / 裸 -Command 会把中文弄坏。
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const candidates = [
  'D:\\mypocket\\私人口袋.exe',
  join(root, 'release', 'win-unpacked', '私人口袋.exe')
]
const exe = candidates.find((p) => existsSync(p))
const valueName = '私人口袋'

if (!exe) {
  console.error('missing installed/unpacked exe, run pack+install first:', candidates)
  process.exit(1)
}

function esc(value) {
  return String(value).replace(/'/g, "''")
}

function encodeCommand(script) {
  return Buffer.from(script, 'utf16le').toString('base64')
}

function ps(script) {
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodeCommand(script)],
    { windowsHide: true, encoding: 'utf8' }
  ).trim()
}

const command = `"${exe}"`
const runPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
const approvedPath =
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'

console.log('--- write Run + StartupApproved via PowerShell -EncodedCommand ---')
ps(`Set-ItemProperty -LiteralPath '${runPath}' -Name '${esc(valueName)}' -Value '${esc(command)}' -Force`)
ps(
  [
    `if (-not (Test-Path -LiteralPath '${approvedPath}')) { New-Item -Path '${approvedPath}' -Force | Out-Null }`,
    `$bytes = [byte[]](0x02,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00)`,
    `New-ItemProperty -LiteralPath '${approvedPath}' -Name '${esc(valueName)}' -PropertyType Binary -Value $bytes -Force | Out-Null`
  ].join('; ')
)

console.log('--- read back ---')
const runValueB64 = ps(
  `$v = (Get-ItemProperty -LiteralPath '${runPath}').'${esc(valueName)}'; if ($null -eq $v) { exit 2 }; [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$v))`
)
const runValue = Buffer.from(runValueB64, 'base64').toString('utf8')
const normalized = runValue.replace(/^"|"$/g, '')
const pathOk = normalized.toLowerCase() === exe.toLowerCase()

const approvedHex = ps(
  `$v = (Get-ItemProperty -LiteralPath '${approvedPath}').'${esc(valueName)}'; if ($null -eq $v) { exit 2 }; ($v | ForEach-Object { $_.ToString('X2') }) -join ''`
)
const enabled = approvedHex.toLowerCase().startsWith('02')

console.log(JSON.stringify({ runValue, expected: exe, pathOk, approvedHex, startupApprovedEnabled: enabled }, null, 2))
if (!(pathOk && enabled)) process.exit(2)
console.log('verify-autostart: OK')
