// 只驱动休息遮罩的测试宿主：在后台进程里弹出遮罩，记录每个窗口的状态后自动收起。
// 由 scripts/e2e/overlay-e2e.mjs 打包并启动，不读写任何用户数据。
import { app, BrowserWindow, screen } from 'electron'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OverlayManager } from '../../src/main/overlay-manager'
import type { EngineSnapshot } from '../../src/core/types'

const outFile = process.env.OVERLAY_E2E_OUT
if (!outFile) {
  throw new Error('OVERLAY_E2E_OUT is required')
}
app.setPath('userData', mkdtempSync(join(tmpdir(), 'mypocket-overlay-e2e-')))
const delayMs = Number(process.env.OVERLAY_E2E_DELAY ?? '1500')
const holdMs = Number(process.env.OVERLAY_E2E_HOLD ?? '3500')
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const snapshot = {
  phase: 'resting',
  restRemainingMs: 5 * 60 * 1000,
  workRemainingMs: 0
} as unknown as EngineSnapshot

async function describeWindows(): Promise<unknown[]> {
  return Promise.all(
    BrowserWindow.getAllWindows().map(async (win) => ({
      visible: win.isVisible(),
      focused: win.isFocused(),
      alwaysOnTop: win.isAlwaysOnTop(),
      fullScreen: win.isFullScreen(),
      kiosk: win.isKiosk(),
      bounds: win.getBounds(),
      loading: win.webContents.isLoading(),
      countdown: await win.webContents
        .executeJavaScript(`document.getElementById('countdown')?.textContent ?? null`)
        .catch(() => null)
    }))
  )
}

void app.whenReady().then(async () => {
  const overlays = new OverlayManager(join(__dirname, '../preload/index.js'))
  await sleep(delayMs)
  const shownAt = Date.now()
  overlays.show(snapshot)
  const samples: unknown[] = []
  for (const at of [200, 1200, holdMs]) {
    await sleep(Math.max(0, shownAt + at - Date.now()))
    samples.push({
      at,
      displays: screen.getAllDisplays().map((display) => ({ id: display.id, bounds: display.bounds, scaleFactor: display.scaleFactor })),
      windows: await describeWindows()
    })
  }
  writeFileSync(outFile, JSON.stringify({ samples }, null, 2))
  overlays.hide()
  await sleep(300)
  overlays.destroy()
  app.quit()
})
