// 休息遮罩端到端检查：npm run build 之后执行 node scripts/e2e/overlay-e2e.mjs
// 会在每块屏上弹出几秒遮罩再自动收起；可传 OVERLAY_E2E_SHOT=目录 在中途截屏。
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(import.meta.url)
const electronPath = require('electron')
const work = mkdtempSync(join(tmpdir(), 'mypocket-overlay-run-'))
const outFile = join(work, 'state.json')
const harness = join(root, 'out', 'e2e', 'overlay-harness.js')
const delayMs = 1500
const holdMs = 3500

await build({
  entryPoints: [join(root, 'scripts', 'e2e', 'overlay-harness.ts')],
  outfile: harness,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron', 'koffi'],
  logLevel: 'error'
})

const foregroundScript = `
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class Fg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
}
"@
[Fg]::SetProcessDpiAwarenessContext([IntPtr]::new(-4)) | Out-Null
$h = [Fg]::GetForegroundWindow(); $fgPid = 0; [Fg]::GetWindowThreadProcessId($h, [ref]$fgPid) | Out-Null
$name = (Get-Process -Id $fgPid -ErrorAction SilentlyContinue).ProcessName
Write-Output $name
if ($env:OVERLAY_E2E_SHOT) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $i = 0
  foreach ($screen in [System.Windows.Forms.Screen]::AllScreens) {
    $b = $screen.Bounds; $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $bmp.Save((Join-Path $env:OVERLAY_E2E_SHOT ("overlay-screen-$i.png"))); $g.Dispose(); $bmp.Dispose(); $i++
  }
}
`

const child = spawn(electronPath, [harness], {
  env: { ...process.env, OVERLAY_E2E_OUT: outFile, OVERLAY_E2E_DELAY: String(delayMs), OVERLAY_E2E_HOLD: String(holdMs), ELECTRON_RENDERER_URL: '' },
  stdio: 'ignore'
})
await new Promise((resolve) => setTimeout(resolve, delayMs + 2500))
const foreground = spawnSync('powershell.exe', ['-NoProfile', '-Command', foregroundScript], { encoding: 'utf8' }).stdout.trim()
await new Promise((resolve) => child.on('exit', resolve))

const state = JSON.parse(readFileSync(outFile, 'utf8'))
rmSync(work, { recursive: true, force: true })
rmSync(dirname(harness), { recursive: true, force: true })

const results = []
const check = (name, ok, detail) => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` — ${JSON.stringify(detail)}`}`)
}
for (const sample of state.samples) {
  const displays = sample.displays
  const windows = sample.windows
  check(`${sample.at}ms one overlay per display`, windows.length === displays.length, { displays, windows })
  for (const display of displays) {
    const covered = windows.some(
      (win) =>
        win.visible &&
        win.bounds.x <= display.bounds.x &&
        win.bounds.y <= display.bounds.y &&
        win.bounds.x + win.bounds.width >= display.bounds.x + display.bounds.width &&
        win.bounds.y + win.bounds.height >= display.bounds.y + display.bounds.height
    )
    check(`${sample.at}ms display ${display.id} fully covered`, covered, { display, windows })
  }
  check(`${sample.at}ms overlays stay on top`, windows.every((win) => win.alwaysOnTop), windows)
  if (sample.at >= 1200) {
    check(`${sample.at}ms countdown rendered`, windows.every((win) => win.countdown && win.countdown !== '--:--'), windows)
    check(`${sample.at}ms one overlay has focus`, windows.some((win) => win.focused), windows)
  }
}
check('overlay is the foreground window', foreground === 'electron', foreground)
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed > 0 ? 1 : 0)
