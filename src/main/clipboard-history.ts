import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_DISPLAY_NAME } from '../shared/app-name'
import {
  rememberClipboardItem,
  type ClipboardHistoryItem
} from '../shared/clipboard-history'

type HistoryFile = {
  version: 2
  items: ClipboardHistoryItem[]
}

type PublicClip =
  | { kind: 'text'; preview: string }
  | { kind: 'image'; thumb: string }

const IMAGE_MAX_BYTES = 4_000_000

/**
 * 本机剪贴板历史：文字和图片，最多 50 条。
 * 密码工具箱刚写入的密码不记入。日志里不出现剪贴板内容。
 */
export class ClipboardHistoryController {
  private items: ClipboardHistoryItem[] = []
  private mainWindow: BrowserWindow | null = null
  private ipcRegistered = false
  private pollTimer: NodeJS.Timeout | null = null
  private lastText = ''
  private lastImageKey = ''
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
      backgroundColor: '#eef2f6',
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
    let changed = false
    try {
      const image = clipboard.readImage()
      if (!image.isEmpty()) {
        const size = image.getSize()
        const scaled = size.width > 1280 ? image.resize({ width: 1280 }) : image
        const png = scaled.toPNG()
        if (png.length > 0 && png.length <= IMAGE_MAX_BYTES) {
          const key = createHash('sha256').update(png).digest('hex')
          if (key !== this.lastImageKey) {
            this.lastImageKey = key
            this.items = rememberClipboardItem(this.items, {
              kind: 'image',
              id: key,
              pngBase64: png.toString('base64')
            })
            changed = true
          }
        }
      }
      const text = clipboard.readText()
      if (text && !this.shouldIgnore(text) && text !== this.lastText) {
        this.lastText = text
        const next = rememberClipboardItem(this.items, { kind: 'text', text })
        if (next !== this.items) {
          this.items = next
          changed = true
        }
      } else if (text) {
        this.lastText = text
      }
    } catch {
      return
    }
    if (!changed) {
      return
    }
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

    ipcMain.handle('clipboard:list', () => ({ items: this.publicItems() }))

    ipcMain.handle('clipboard:copy', (_event, index: number) => {
      const item = this.items[index]
      if (!item) {
        return { ok: false, message: '这条记录不存在' }
      }
      if (item.kind === 'text') {
        this.lastText = item.text
        clipboard.writeText(item.text)
        this.items = rememberClipboardItem(this.items, item)
      } else {
        const image = nativeImage.createFromBuffer(Buffer.from(item.pngBase64, 'base64'))
        if (image.isEmpty()) {
          return { ok: false, message: '图片已损坏' }
        }
        this.lastImageKey = item.id
        clipboard.writeImage(image)
        this.items = rememberClipboardItem(this.items, item)
      }
      this.persist()
      this.publish()
      return { ok: true, items: this.publicItems() }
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
        detail: '文字和图片都会删掉。只删除私人口袋里的列表。'
      }
      const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
      if (result.response !== 1) {
        return { ok: false, cancelled: true, items: this.publicItems() }
      }
      this.items = []
      this.persist()
      this.publish()
      return { ok: true, items: [] }
    })
  }

  private publicItems(): PublicClip[] {
    return this.items.map((item) => {
      if (item.kind === 'text') {
        const flat = item.text.replace(/\s+/g, ' ').trim()
        return {
          kind: 'text',
          preview: flat.length > 180 ? `${flat.slice(0, 180)}…` : flat
        }
      }
      const image = nativeImage.createFromBuffer(Buffer.from(item.pngBase64, 'base64'))
      const thumb = image.isEmpty() ? '' : image.resize({ width: 160 }).toDataURL()
      return { kind: 'image', thumb }
    })
  }

  private publish(): void {
    const win = this.mainWindow
    if (!win || win.isDestroyed()) {
      return
    }
    win.webContents.send('clipboard:changed', { items: this.publicItems() })
  }

  private load(): void {
    if (!existsSync(this.filePath)) {
      this.items = []
      return
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as {
        version?: number
        items?: unknown[]
      }
      const raw = Array.isArray(parsed.items) ? parsed.items : []
      const items: ClipboardHistoryItem[] = []
      for (const entry of raw) {
        if (typeof entry === 'string' && entry.trim()) {
          items.push({ kind: 'text', text: entry })
          continue
        }
        if (!entry || typeof entry !== 'object') {
          continue
        }
        const record = entry as Partial<ClipboardHistoryItem>
        if (record.kind === 'text' && typeof record.text === 'string' && record.text.trim()) {
          items.push({ kind: 'text', text: record.text })
        } else if (
          record.kind === 'image' &&
          typeof record.id === 'string' &&
          typeof record.pngBase64 === 'string' &&
          record.pngBase64.length > 0
        ) {
          items.push({ kind: 'image', id: record.id, pngBase64: record.pngBase64 })
        }
      }
      this.items = items.slice(0, 50)
    } catch {
      this.items = []
      console.warn('[clipboard] load failed')
    }
  }

  private persist(): void {
    const file: HistoryFile = { version: 2, items: this.items }
    try {
      writeFileSync(this.filePath, JSON.stringify(file), 'utf8')
    } catch {
      console.warn('[clipboard] save failed')
    }
  }
}
