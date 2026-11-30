import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { APP_DISPLAY_NAME } from '../shared/app-name'
import { decodeFileBuffer } from '../shared/devbox/properties'
import { limitMessage } from '../shared/devbox/limits'
import { bcryptHash, bcryptVerify, decryptLocal, encryptLocal, md5Hex } from '../shared/devbox/local-crypto'
import { DEFAULT_PREFS, DevboxSession, devboxMeta, sanitizePrefs, serializePrefs, type DevboxDrafts, type DevboxPrefs } from '../shared/devbox/session'
import { bindSessionHooks } from './platform'

function pageUrl(name: string): string {
  if (process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/${name}/index.html`
  }
  return join(__dirname, `../renderer/${name}/index.html`)
}

/** 开发工具箱窗口。草稿只留在内存，偏好只保存时区、字号和业务包前缀。 */
export class DevboxController {
  private session = new DevboxSession()
  private prefs: DevboxPrefs = { ...DEFAULT_PREFS }
  private mainWindow: BrowserWindow | null = null
  private ipcRegistered = false
  private unbindSession: (() => void) | null = null

  constructor(private readonly preloadPath: string) {}

  init(): void {
    void this.loadPrefs()
    this.registerIpc()
    if (!this.unbindSession) {
      this.unbindSession = bindSessionHooks({
        onLock: () => this.discard('lock'),
        onUnlock: () => undefined,
        onSuspend: () => undefined,
        onResume: () => undefined
      })
    }
  }

  open(): void {
    this.init()
    this.showWindow()
  }

  discard(_reason: 'lock' | 'quit'): void {
    this.session.clearAll()
    this.broadcast()
  }

  private prefsFile(): string {
    return join(app.getPath('userData'), 'devbox', 'prefs.json')
  }

  private async loadPrefs(): Promise<void> {
    try {
      const raw = await readFile(this.prefsFile(), 'utf8')
      this.prefs = sanitizePrefs(JSON.parse(raw) as unknown)
    } catch {
      this.prefs = { ...DEFAULT_PREFS }
    }
  }

  private async savePrefs(input: unknown): Promise<DevboxPrefs> {
    this.prefs = sanitizePrefs(input)
    const file = this.prefsFile()
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, serializePrefs(this.prefs), 'utf8')
    return this.prefs
  }

  private broadcast(): void {
    const payload = { drafts: this.session.snapshot(), prefs: this.prefs }
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('devbox:state', payload)
    }
  }

  private showWindow(): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.show()
      this.mainWindow.focus()
      return
    }
    this.mainWindow = new BrowserWindow({
      width: 980,
      height: 720,
      minWidth: 640,
      minHeight: 480,
      title: `${APP_DISPLAY_NAME} — 开发工具箱`,
      autoHideMenuBar: true,
      backgroundColor: '#eef2f6',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    this.mainWindow.on('closed', () => {
      this.mainWindow = null
    })
    const page = pageUrl('devbox')
    if (page.startsWith('http://') || page.startsWith('https://')) {
      void this.mainWindow.loadURL(page)
    } else {
      void this.mainWindow.loadFile(page)
    }
  }

  private registerIpc(): void {
    if (this.ipcRegistered) return
    this.ipcRegistered = true
    ipcMain.handle('devbox:get', () => ({ drafts: this.session.snapshot(), prefs: this.prefs }))
    ipcMain.handle('devbox:patch', (_event, patch: Partial<DevboxDrafts>) => {
      const drafts = this.session.update(patch)
      this.broadcast()
      return drafts
    })
    ipcMain.handle('devbox:clear-field', (_event, field: keyof DevboxDrafts) => this.session.clearField(field))
    ipcMain.handle('devbox:undo', () => this.session.undoClear())
    ipcMain.handle('devbox:clear-all', () => {
      this.session.clearAll()
      this.broadcast()
      return this.session.snapshot()
    })
    ipcMain.handle('devbox:prefs', async (_event, input: unknown) => this.savePrefs(input))
    ipcMain.handle('devbox:open-file', async (_event, encoding: 'utf8' | 'latin1') => {
      const started = Date.now()
      const picked = await dialog.showOpenDialog({
        title: '打开文本',
        properties: ['openFile'],
        filters: [{ name: '文本', extensions: ['json', 'txt', 'yml', 'yaml', 'properties', 'log'] }]
      })
      if (picked.canceled || !picked.filePaths[0]) return { ok: false, message: '已取消' }
      try {
        const bytes = await readFile(picked.filePaths[0])
        const text = decodeFileBuffer(bytes, encoding === 'latin1' ? 'latin1' : 'utf8')
        const limited = limitMessage(text)
        if (limited) return { ok: false, message: limited }
        return { ok: true, text }
      } catch (error) {
        console.info('[devbox]', devboxMeta('open-file', error instanceof Error ? error.name : 'Error', Date.now() - started))
        return { ok: false, message: '读不到这个文件' }
      }
    })
    ipcMain.handle('devbox:md5', (_event, text: string) => md5Hex(text))
    ipcMain.handle('devbox:bcrypt-hash', (_event, password: string) => bcryptHash(password))
    ipcMain.handle('devbox:bcrypt-verify', (_event, password: string, hash: string) => bcryptVerify(password, hash))
    ipcMain.handle(
      'devbox:cipher',
      (_event, payload: { algorithm: 'aes' | 'des'; direction: 'encrypt' | 'decrypt'; text: string; key: string }) => {
        const started = Date.now()
        const result = payload.direction === 'encrypt'
          ? encryptLocal(payload.algorithm, payload.text ?? '', payload.key ?? '')
          : decryptLocal(payload.algorithm, payload.text ?? '', payload.key ?? '')
        if ('error' in result) {
          console.info('[devbox]', devboxMeta(payload.algorithm, 'CipherError', Date.now() - started))
        }
        return result
      }
    )
    ipcMain.handle('devbox:save-file', async (_event, text: string) => {
      const picked = await dialog.showSaveDialog({ title: '另存结果', defaultPath: '私人口袋-工具箱.txt' })
      if (picked.canceled || !picked.filePath) return { ok: false, message: '已取消' }
      try {
        await writeFile(picked.filePath, text, 'utf8')
        return { ok: true }
      } catch {
        return { ok: false, message: '没有写进去' }
      }
    })
  }
}
