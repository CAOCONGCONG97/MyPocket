import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import type { EngineSnapshot } from '../core/types'
import { createForegroundHelper, hwndOf, loadWin32Foreground, type ForegroundHelper } from './foreground'
import {
  OVERLAY_GUARD_INTERVAL_MS,
  coversDisplay,
  overlayLevel,
  overlayWindowOptions,
  pickFocusDisplayId,
  planOverlays,
  type Rect
} from './overlay-layout'

function rendererPage(name: string): string {
  if (process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/${name}/index.html`
  }
  return join(__dirname, `../renderer/${name}/index.html`)
}

interface OverlayEntry {
  win: BrowserWindow
  bounds: Rect
  loaded: boolean
}

/**
 * 每个显示器一个全屏置顶遮罩。
 * 页面加载完才显示（避免空白框），显示后铺满整块屏（含任务栏），并把鼠标所在屏的遮罩切到前台。
 * 休息期间定时复查置顶、铺满与焦点，被其它窗口抢走时拉回来。
 * 无法覆盖 UAC/安全桌面/部分独占全屏游戏——产品需诚实说明。
 */
export class OverlayManager {
  private entries = new Map<number, OverlayEntry>()
  private lastSnapshot: EngineSnapshot | null = null
  private visible = false
  private belowShutdownToast = false
  private focusDisplayId: number | null = null
  private guardTimer: NodeJS.Timeout | null = null
  private refocusTimer: NodeJS.Timeout | null = null
  private allowClose = false
  private readonly foreground: ForegroundHelper

  constructor(
    private readonly preloadPath: string,
    foreground: ForegroundHelper = createForegroundHelper(loadWin32Foreground())
  ) {
    this.foreground = foreground
    screen.on('display-added', () => this.relayout())
    screen.on('display-removed', () => this.relayout())
    screen.on('display-metrics-changed', () => this.relayout())
  }

  show(snapshot: EngineSnapshot): void {
    this.visible = true
    this.lastSnapshot = snapshot
    this.ensureWindows()
    this.broadcast(snapshot)
    this.startGuard()
  }

  update(snapshot: EngineSnapshot): void {
    this.lastSnapshot = snapshot
    if (!this.visible) {
      return
    }
    this.broadcast(snapshot)
  }

  hide(): void {
    this.visible = false
    this.lastSnapshot = null
    this.stopGuard()
    for (const { win } of this.entries.values()) {
      if (!win.isDestroyed()) {
        win.hide()
      }
    }
  }

  destroy(): void {
    this.visible = false
    this.allowClose = true
    this.stopGuard()
    for (const { win } of this.entries.values()) {
      if (!win.isDestroyed()) {
        win.destroy()
      }
    }
    this.entries.clear()
  }

  /** 让关机提醒窗可以叠在遮罩之上时，遮罩仍保持 top，但 level 略低，也不再抢焦点 */
  setBelowShutdownToast(active: boolean): void {
    if (this.belowShutdownToast === active) {
      return
    }
    this.belowShutdownToast = active
    for (const { win } of this.entries.values()) {
      if (!win.isDestroyed()) {
        win.setAlwaysOnTop(true, overlayLevel(active))
      }
    }
  }

  private ensureWindows(): void {
    const displays = screen.getAllDisplays()
    const plan = planOverlays(
      displays.map((display) => display.id),
      [...this.entries.keys()].filter((id) => !this.entries.get(id)?.win.isDestroyed())
    )
    for (const displayId of [...this.entries.keys()]) {
      const entry = this.entries.get(displayId)
      if (plan.remove.includes(displayId) || !entry || entry.win.isDestroyed()) {
        if (entry && !entry.win.isDestroyed()) {
          entry.win.destroy()
        }
        this.entries.delete(displayId)
      }
    }

    this.focusDisplayId = pickFocusDisplayId(
      displays,
      safeCursorPoint(),
      screen.getPrimaryDisplay().id
    )

    for (const display of displays) {
      let entry = this.entries.get(display.id)
      if (!entry) {
        entry = this.createWindow(display.id, display.bounds)
        this.entries.set(display.id, entry)
      } else {
        entry.bounds = display.bounds
      }
      if (entry.loaded) {
        this.present(display.id, entry)
      }
    }
  }

  private createWindow(displayId: number, bounds: Rect): OverlayEntry {
    const win = new BrowserWindow({
      ...overlayWindowOptions(bounds),
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    const entry: OverlayEntry = { win, bounds, loaded: false }
    win.setMenuBarVisibility(false)
    win.webContents.on('did-finish-load', () => {
      entry.loaded = true
      if (!this.visible || this.entries.get(displayId) !== entry) {
        return
      }
      if (this.lastSnapshot) {
        win.webContents.send('overlay:state', this.lastSnapshot)
      }
      this.present(displayId, entry)
    })
    win.webContents.on('render-process-gone', () => {
      entry.loaded = false
      if (!win.isDestroyed()) {
        win.webContents.reload()
      }
    })
    win.on('close', (event) => {
      if (this.visible && !this.allowClose) {
        event.preventDefault()
      }
    })
    win.on('blur', () => this.scheduleRefocus())
    win.on('leave-full-screen', () => {
      if (this.visible) {
        this.fitToDisplay(entry)
      }
    })
    win.on('closed', () => {
      if (this.entries.get(displayId)?.win === win) {
        this.entries.delete(displayId)
      }
    })
    void win.loadURL(rendererPage('overlay'))
    return entry
  }

  /** 先铺满、置顶，再显示；只有鼠标所在屏的遮罩拿焦点，其余不激活，避免几块屏互相抢焦点 */
  private present(displayId: number, entry: OverlayEntry): void {
    const { win } = entry
    if (win.isDestroyed() || !this.visible) {
      return
    }
    win.setAlwaysOnTop(true, overlayLevel(this.belowShutdownToast))
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    this.fitToDisplay(entry)
    const takesFocus = displayId === this.focusDisplayId && !this.belowShutdownToast
    if (takesFocus) {
      win.show()
      this.fitToDisplay(entry)
      this.takeForeground(entry)
    } else {
      win.showInactive()
      this.fitToDisplay(entry)
      win.moveTop()
    }
  }

  private fitToDisplay(entry: OverlayEntry): void {
    const { win, bounds } = entry
    if (win.isDestroyed()) {
      return
    }
    if (!coversDisplay(win.getBounds(), bounds)) {
      // 跨 DPI 的屏第一次 setBounds 会按旧缩放换算，需要再设一次
      win.setBounds(bounds)
      win.setBounds(bounds)
    }
    if (!win.isFullScreen()) {
      win.setFullScreen(true)
    }
  }

  private takeForeground(entry: OverlayEntry): void {
    const { win } = entry
    if (win.isDestroyed()) {
      return
    }
    win.moveTop()
    win.focus()
    this.foreground.force(hwndOf(win.getNativeWindowHandle()))
    win.webContents.focus()
  }

  private overlayHasForeground(): boolean {
    const live = [...this.entries.values()].filter(({ win }) => !win.isDestroyed())
    const native = this.foreground.isForeground(live.map(({ win }) => hwndOf(win.getNativeWindowHandle())))
    if (native !== null) {
      return native
    }
    return live.some(({ win }) => win.isFocused())
  }

  private scheduleRefocus(): void {
    if (!this.visible || this.belowShutdownToast || this.refocusTimer) {
      return
    }
    this.refocusTimer = setTimeout(() => {
      this.refocusTimer = null
      this.reclaimFocus()
    }, 150)
  }

  private reclaimFocus(): void {
    if (!this.visible || this.belowShutdownToast || this.overlayHasForeground()) {
      return
    }
    const entry = this.focusDisplayId !== null ? this.entries.get(this.focusDisplayId) : undefined
    const target = entry && entry.loaded && !entry.win.isDestroyed()
      ? entry
      : [...this.entries.values()].find((candidate) => candidate.loaded && !candidate.win.isDestroyed())
    if (target) {
      this.takeForeground(target)
    }
  }

  private guard(): void {
    if (!this.visible) {
      return
    }
    for (const [displayId, entry] of this.entries) {
      const { win } = entry
      if (win.isDestroyed() || !entry.loaded) {
        continue
      }
      if (!win.isVisible()) {
        this.present(displayId, entry)
        continue
      }
      win.setAlwaysOnTop(true, overlayLevel(this.belowShutdownToast))
      this.fitToDisplay(entry)
      win.moveTop()
    }
    this.reclaimFocus()
  }

  private startGuard(): void {
    if (this.guardTimer) {
      return
    }
    this.guardTimer = setInterval(() => this.guard(), OVERLAY_GUARD_INTERVAL_MS)
  }

  private stopGuard(): void {
    if (this.guardTimer) {
      clearInterval(this.guardTimer)
      this.guardTimer = null
    }
    if (this.refocusTimer) {
      clearTimeout(this.refocusTimer)
      this.refocusTimer = null
    }
  }

  private broadcast(snapshot: EngineSnapshot): void {
    for (const { win, loaded } of this.entries.values()) {
      if (!win.isDestroyed() && loaded) {
        win.webContents.send('overlay:state', snapshot)
      }
    }
  }

  private relayout(): void {
    if (!this.visible || !this.lastSnapshot) {
      return
    }
    this.ensureWindows()
    this.broadcast(this.lastSnapshot)
  }
}

function safeCursorPoint(): { x: number; y: number } | null {
  try {
    return screen.getCursorScreenPoint()
  } catch {
    return null
  }
}
