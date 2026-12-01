// 只启动备忘录窗口的测试宿主：独立数据目录、窗口放在屏幕外、不碰开机自启和真实数据。
// 由 scripts/e2e/notes-e2e.mjs 打包并启动。
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NotesController } from '../../src/main/notes-window'
import { guardNavigation } from '../../src/main/navigation-guard'

const dataDir = process.env.MYPOCKET_E2E_DATA
if (!dataDir) {
  throw new Error('MYPOCKET_E2E_DATA is required')
}
app.setPath('userData', dataDir)
app.commandLine.appendSwitch('remote-debugging-port', process.env.MYPOCKET_E2E_PORT ?? '9333')

const opened: string[] = []
const fakeOpen = async (url: string): Promise<void> => {
  opened.push(url)
  writeFileSync(join(dataDir, 'opened.json'), JSON.stringify(opened))
}
Object.defineProperty(shell, 'openExternal', { value: fakeOpen, configurable: true, writable: true })

app.on('browser-window-created', (_event, win) => {
  win.setPosition(-4000, -4000)
  win.show = () => win.showInactive()
})

ipcMain.handle('vault:groups', () => ({ groups: [], unlocked: false }))

void app.whenReady().then(() => {
  const preload = join(__dirname, '../preload/index.js')
  const notes = new NotesController(preload)
  notes.init()
  notes.open()
  const embedded = new BrowserWindow({
    width: 900,
    height: 700,
    show: false,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: false }
  })
  guardNavigation(embedded)
  void embedded.loadFile(join(__dirname, '../renderer/notes/index.html'), { query: { embed: '1' } })
  embedded.once('ready-to-show', () => embedded.showInactive())
})
