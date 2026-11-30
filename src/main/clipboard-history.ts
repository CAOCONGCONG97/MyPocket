import { app, BrowserWindow, clipboard, dialog, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_DISPLAY_NAME } from '../shared/app-name'
import { rememberClipboardText } from '../shared/clipboard-history'

type HistoryFile = {
  version: 1
  items: string[]
}

/**
 * 本机剪贴板文字历史。只存纯文本，最多 50 条。
 * 密码工具箱刚写入的密码不记入。日志里不出现剪贴板内容。
 */
export class ClipboardHistoryController {
  private items: string[] = []
  private mainWindow: BrowserWindow | null = null
  private ipcRegistered = false
  private pollTimer: NodeJS.Timeout | null = null
  private lastSeen = ''
  private readonly filePath: string
  private readonly shouldIgnore: (text: string) => boolean

  constructor(
    private readonly preloadPath: string,
    shouldIgnore: (text: string) => boolean
  ) {
    const dir = join(app.getPath('userData'), 'clipboard')
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    this.filePath = join(dir, 'history.json')
    this.shouldIgnore = shouldIgnore
    this.load()
  }

  init(): void {
    this.registerIpc()
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => this.captureCurrent(), 1000)
    }
    this.captureCurrent()
  }

  open(): void {
    this.init()
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.show()
      this.mainWindow.focus()
      return
    }
    this.mainWindow = new BrowserWindow({
      width: 560,
      height: 640,
      minWidth: 420,
      minHeight: 360,
      show: false,
      title: `${APP_DISPLAY_NAME} — 剪贴板`,
      autoHideMenuBar: true,
      backgroundColor: '#f4f6f8',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    this.mainWindow.once('ready-to-show', () => this.mainWindow?.show())
    this.mainWindow.on('closed', () => {
      this.mainWindow = null
    })
    const page = process.env.ELECTRON_RENDERER_URL
      ? `${process.env.ELECTRON_RENDERER_URL}/clipboard/index.html`
      : join(__dirname, '../renderer/clipboard/index.html')
    void this.mainWindow.loadURL(page)
  }

  dispose(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
  }

  private captureCurrent(): void {
    let text = ''
    try {
      text = clipboard.readText()
    } catch {
      return
    }
    if (!text || text === this.lastSeen || this.shouldIgnore(text)) {
      this.lastSeen = text
      return
    }
    this.lastSeen = text
    const next = rememberClipboardText(this.items, text)
    if (next === this.items) {
      return
    }
    this.items = next
    this.persist()
    this.publish()
  }

  private registerIpc(): void {
    if (this.ipcRegistered) {
      return
    }
    this.ipcRegistered = true
    const host = (): BrowserWindow | undefined =>
      this.mainWindow && !this.mainWindow.isDestroyed() ? this.mainWindow : undefined

    ipcMain.handle('clipboard:list', () => ({ items: this.items.slice() }))

    ipcMain.handle('clipboard:copy', (_event, index: number) => {
      const text = this.items[index]
      if (typeof text !== 'string') {
        return { ok: false, message: '这条记录不存在' }
      }
      this.lastSeen = text
      clipboard.writeText(text)
      this.items = rememberClipboardText(this.items, text)
      this.persist()
      this.publish()
      return { ok: true, items: this.items.slice() }
    })

    ipcMain.handle('clipboard:clear', async () => {
      const parent = host()
      const options: Electron.MessageBoxOptions = {
        type: 'warning',
        buttons: ['取消', '清空'],
        defaultId: 0,
        cancelId: 0,
        title: '清空剪贴板历史',
        message: '确定清空本机保存的复制记录？',
        detail: '只删除私人口袋里的列表，不会上传。'
      }
      const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
      if (result.response !== 1) {
        return { ok: false, cancelled: true, items: this.items.slice() }
      }
      this.items = []
      this.persist()
      this.publish()
      return { ok: true, items: [] }
    })
  }

  private publish(): void {
    const win = this.mainWindow
    if (!win || win.isDestroyed()) {
      return
    }
    win.webContents.send('clipboard:changed', { items: this.items.slice() })
  }

  private load(): void {
    if (!existsSync(this.filePath)) {
      this.items = []
      return
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<HistoryFile>
      const items = Array.isArray(parsed.items) ? parsed.items.filter((item) => typeof item === 'string') : []
      this.items = items.filter((item) => item.trim().length > 0 && item.length <= 20000).slice(0, 50)
    } catch {
      this.items = []
      console.warn('[clipboard] load failed')
    }
  }

  private persist(): void {
    const file: HistoryFile = { version: 1, items: this.items }
    try {
      writeFileSync(this.filePath, JSON.stringify(file), 'utf8')
    } catch {
      console.warn('[clipboard] save failed')
    }
  }
}
