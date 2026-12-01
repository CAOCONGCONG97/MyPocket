import { app, BrowserWindow, screen } from 'electron'
import { APP_DISPLAY_NAME } from '../shared/app-name'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { guardNavigation } from './navigation-guard'

type WindowBounds = { x: number; y: number; width: number; height: number }

function boundsFile(): string {
  return join(app.getPath('userData'), 'pocket-window.json')
}

function readBounds(): WindowBounds | null {
  try {
    if (!existsSync(boundsFile())) {
      return null
    }
    const parsed = JSON.parse(readFileSync(boundsFile(), 'utf8')) as Partial<WindowBounds>
    if (
      typeof parsed.x !== 'number' ||
      typeof parsed.y !== 'number' ||
      typeof parsed.width !== 'number' ||
      typeof parsed.height !== 'number'
    ) {
      return null
    }
    return {
      x: Math.round(parsed.x),
      y: Math.round(parsed.y),
      width: Math.min(1600, Math.max(420, Math.round(parsed.width))),
      height: Math.min(1400, Math.max(480, Math.round(parsed.height)))
    }
  } catch {
    return null
  }
}

function boundsOnScreen(bounds: WindowBounds): boolean {
  return screen.getAllDisplays().some((display) => {
    const area = display.workArea
    const centerX = bounds.x + bounds.width / 2
    const centerY = bounds.y + bounds.height / 2
    return centerX >= area.x && centerX <= area.x + area.width && centerY >= area.y && centerY <= area.y + area.height
  })
}

function writeBounds(bounds: Electron.Rectangle): void {
  const payload: WindowBounds = {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height)
  }
  try {
    writeFileSync(boundsFile(), JSON.stringify(payload), 'utf8')
  } catch {
    console.warn('[pocket] window bounds save failed')
  }
}

function pageUrl(name: string): string {
  if (process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/${name}/index.html`
  }
  return join(__dirname, `../renderer/${name}/index.html`)
}

function windowIconPath(): string | undefined {
  const candidates = [
    join(process.resourcesPath, 'icon.ico'),
    join(__dirname, '../../resources/icon.ico'),
    join(__dirname, '../../../resources/icon.ico')
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate
    }
  }
  return undefined
}

export class SettingsWindowController {
  private window: BrowserWindow | null = null
  private restWindow: BrowserWindow | null = null

  constructor(private readonly preloadPath: string) {}

  showHaxun(): void {
    const created = !this.window || this.window.isDestroyed()
    this.open()
    const contents = this.window?.webContents
    if (!contents) {
      return
    }
    const send = (): void => contents.send('settings:show-haxun')
    if (created || contents.isLoading()) {
      contents.once('did-finish-load', send)
    } else {
      send()
    }
  }

  open(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.show()
      this.window.focus()
      return
    }
    const saved = readBounds()
    const placed = saved && boundsOnScreen(saved) ? saved : null
    this.window = new BrowserWindow({
      // 窄于顶栏一行时拉开，标题在左、操作在右；用户再缩小后仍记住新宽度
      width: saved && saved.width >= 720 ? saved.width : 920,
      height: saved?.height ?? 680,
      x: placed?.x,
      y: placed?.y,
      minWidth: 420,
      minHeight: 480,
      resizable: true,
      minimizable: true,
      maximizable: false,
      title: APP_DISPLAY_NAME,
      show: false,
      backgroundColor: '#eef2f6',
      icon: windowIconPath(),
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    this.window.setMenuBarVisibility(false)
    guardNavigation(this.window)
    let saveTimer: NodeJS.Timeout | null = null
    const scheduleSave = (): void => {
      if (saveTimer) {
        clearTimeout(saveTimer)
      }
      saveTimer = setTimeout(() => {
        if (this.window && !this.window.isDestroyed()) {
          writeBounds(this.window.getBounds())
        }
      }, 200)
    }
    this.window.on('resize', scheduleSave)
    this.window.on('move', scheduleSave)
    this.window.on('close', () => {
      if (saveTimer) {
        clearTimeout(saveTimer)
      }
      if (this.window && !this.window.isDestroyed()) {
        writeBounds(this.window.getBounds())
      }
    })
    this.window.once('ready-to-show', () => {
      this.window?.show()
    })
    this.window.on('closed', () => {
      this.window = null
    })
    this.window.loadURL(pageUrl('settings'))
  }

  close(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.close()
    }
  }

  /** 把休息设置弹出成独立窗口。主窗口里的「设置提醒」仍留在首页流程中。 */
  openRest(): void {
    if (this.restWindow && !this.restWindow.isDestroyed()) {
      this.restWindow.show()
      this.restWindow.focus()
      return
    }
    this.restWindow = new BrowserWindow({
      width: 520,
      height: 720,
      minWidth: 420,
      minHeight: 480,
      resizable: true,
      minimizable: true,
      maximizable: false,
      title: `${APP_DISPLAY_NAME} — 设置提醒`,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: '#eef2f6',
      icon: windowIconPath(),
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    this.restWindow.once('ready-to-show', () => this.restWindow?.show())
    this.restWindow.on('closed', () => {
      this.restWindow = null
    })
    const page = pageUrl('settings')
    if (page.startsWith('http://') || page.startsWith('https://')) {
      void this.restWindow.loadURL(`${page}?view=rest`)
      return
    }
    void this.restWindow.loadFile(page, { query: { view: 'rest' } })
  }
}

export class SetupWindowController {
  private window: BrowserWindow | null = null
  private resolveClosed: (() => void) | null = null

  constructor(private readonly preloadPath: string) {}

  /** 首次强制设密；关闭且已设密后 resolve */
  openAndWait(): Promise<void> {
    return new Promise((resolve) => {
      this.resolveClosed = resolve
      if (this.window && !this.window.isDestroyed()) {
        this.window.show()
        this.window.focus()
        return
      }
      this.window = new BrowserWindow({
        width: 420,
        height: 460,
        resizable: false,
        minimizable: false,
        maximizable: false,
        closable: false,
        title: `${APP_DISPLAY_NAME} — 首次设置紧急密码`,
        show: false,
        backgroundColor: '#eef2f6',
        icon: windowIconPath(),
        webPreferences: {
          preload: this.preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false
        }
      })
      this.window.setMenuBarVisibility(false)
      this.window.once('ready-to-show', () => this.window?.show())
      this.window.loadURL(pageUrl('setup'))
    })
  }

  /** 设密成功后由主进程调用以放行 */
  markComplete(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.destroy()
    }
    this.window = null
    this.resolveClosed?.()
    this.resolveClosed = null
  }
}
