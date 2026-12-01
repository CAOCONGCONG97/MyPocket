// 把 native/haxun-fill/Program.cs 编成 resources/haxun-fill/haxun-fill.exe，随安装包进 Program Files。
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'native/haxun-fill/Program.cs')
const outDir = join(root, 'resources/haxun-fill')
const outExe = join(outDir, 'haxun-fill.exe')
const framework = join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319')
const csc = join(framework, 'csc.exe')
const gac = join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'assembly', 'GAC_MSIL')

function findGacDll(name) {
  const base = join(gac, name)
  if (!existsSync(base)) {
    throw new Error(`找不到 ${name}`)
  }
  for (const folder of readdirSync(base)) {
    const candidate = join(base, folder, `${name}.dll`)
    if (existsSync(candidate)) {
      return candidate
    }
  }
  throw new Error(`找不到 ${name}.dll`)
}

if (process.platform !== 'win32') {
  console.log('skip haxun-fill helper outside Windows')
  process.exit(0)
}
if (!existsSync(csc)) {
  console.error(`缺少 csc：${csc}`)
  process.exit(1)
}

mkdirSync(outDir, { recursive: true })
const uac = findGacDll('UIAutomationClient')
const uat = findGacDll('UIAutomationTypes')
const result = spawnSync(
  csc,
  ['/nologo', '/optimize+', '/target:exe', `/out:${outExe}`, `/r:${uac}`, `/r:${uat}`, source],
  { encoding: 'utf8' }
)
if (result.stdout) process.stdout.write(result.stdout)
if (result.stderr) process.stderr.write(result.stderr)
if (result.status !== 0 || !existsSync(outExe)) {
  console.error('编译 haxun-fill.exe 失败')
  process.exit(result.status || 1)
}
console.log(`built ${outExe}`)
