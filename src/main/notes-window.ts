import { BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { APP_DISPLAY_NAME } from '../shared/app-name'
import type { NoteFilter, NoteInput, NoteRecord, NoteStatus } from '../shared/notes'
import { isNoteStatus, withoutDoc } from '../shared/notes'
import { guardNavigation, openExternalLink } from './navigation-guard'
import { NoteStore } from './notes/note-store'
import { notifyIfWindowOpen } from '../shared/window-refresh'

function pageUrl(name: string): string {
  if (process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/${name}/index.html`
  }
  return join(__dirname, `../renderer/${name}/index.html`)
}

/** 本机备忘录窗口。与休息、认证器、密码工具箱同进程，数据只在 userData。 */
export class NotesController {
  private store: NoteStore | null = null
  private mainWindow: BrowserWindow | null = null
  private ipcRegistered = false

  constructor(private readonly preloadPath: string) {}

  init(): void {
    if (!this.store) {
      this.store = new NoteStore()
    }
    this.registerIpc()
  }

  open(): void {
    this.init()
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.show()
      this.mainWindow.focus()
      return
    }
    this.mainWindow = new BrowserWindow({
      width: 920,
      height: 640,
      minWidth: 520,
      minHeight: 420,
      show: false,
      title: `${APP_DISPLAY_NAME} — 备忘录`,
      autoHideMenuBar: true,
      backgroundColor: '#f4f6f8',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    guardNavigation(this.mainWindow)
    this.mainWindow.once('ready-to-show', () => this.mainWindow?.show())
    this.mainWindow.on('closed', () => {
      this.mainWindow = null
    })
    void this.mainWindow.loadURL(pageUrl('notes'))
  }

  exportNotes(): NoteRecord[] {
    return this.requireStore().exportNotes()
  }

  startupCheck(): { count: number; unreadable: boolean } {
    const listed = this.requireStore().list('all')
    return { count: listed.notes.length, unreadable: listed.loadError !== null }
  }

  replaceNotes(notes: NoteRecord[]): void {
    this.requireStore().replaceNotes(notes)
    this.publishChanged()
  }

  private publishChanged(): void {
    const win = this.mainWindow
    notifyIfWindowOpen(Boolean(win && !win.isDestroyed()), () => {
      win?.webContents.send('notes:changed')
    })
  }

  private requireStore(): NoteStore {
    if (!this.store) {
      throw new Error('备忘录尚未初始化')
    }
    return this.store
  }

  private registerIpc(): void {
    if (this.ipcRegistered) {
      return
    }
    this.ipcRegistered = true
    const host = (): BrowserWindow | undefined =>
      this.mainWindow && !this.mainWindow.isDestroyed() ? this.mainWindow : undefined

    ipcMain.handle('notes:list', (_event, filter: NoteFilter) => {
      const selected = filter === 'todo' || filter === 'done' || filter === 'all' ? filter : 'all'
      return this.requireStore().list(selected)
    })

    ipcMain.handle('notes:get', (_event, id: string) => {
      return this.requireStore().get(String(id))
    })

    ipcMain.handle('notes:save', (_event, input: NoteInput) => {
      const note = this.requireStore().save(input)
      return { note: withoutDoc(note), ...this.requireStore().list('all') }
    })

    ipcMain.handle('notes:open-link', (_event, href: unknown) => openExternalLink(href))

    ipcMain.handle('notes:pin', (_event, payload: { id: string; pinned: boolean }) => {
      this.requireStore().setPinned(payload.id, payload.pinned === true)
      return { ok: true }
    })

    ipcMain.handle('notes:status', (_event, payload: { id: string; status: NoteStatus }) => {
      if (!isNoteStatus(payload.status)) {
        throw new Error('状态无效')
      }
      this.requireStore().setStatus(payload.id, payload.status)
      return { ok: true }
    })

    ipcMain.handle('notes:remove', async (_event, id: string) => {
      const note = this.requireStore().find(id)
      if (!note) {
        return { ok: false, message: '备忘录不存在', ...this.requireStore().list('all') }
      }
      const parent = host()
      const options: Electron.MessageBoxOptions = {
        type: 'warning',
        buttons: ['取消', '删除'],
        defaultId: 0,
        cancelId: 0,
        title: '确认删除',
        message: `确定删除「${note.title}」？`,
        detail: '删除后无法恢复。'
      }
      const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
      if (result.response !== 1) {
        return { ok: false, cancelled: true, ...this.requireStore().list('all') }
      }
      this.requireStore().remove(id)
      return { ok: true, ...this.requireStore().list('all') }
    })
  }
}
