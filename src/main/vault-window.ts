import { app, BrowserWindow, clipboard, dialog, ipcMain, powerMonitor, shell } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { APP_DISPLAY_NAME } from '../shared/app-name'
import { parseVaultBackup, type VaultCipher } from '../shared/vault-crypto'
import { shouldAutoLock, shouldClearOwnedClipboard, toBrowserUrl } from '../shared/vault-entries'
import { generateVaultPassword } from '../shared/vault-password'
import type { VaultCopyField, VaultEntryInput, VaultGroupInput, VaultStatus } from '../shared/vault-types'
import { hasPasswordConfigured, loadSettings } from './settings-store'
import { verifyPassword } from '../core/password'
import { bindSessionHooks } from './platform'
import { VaultStore } from './vault/vault-store'
import { VaultPrefsStore } from './vault-prefs-store'
import {
  findHaxunVaultEntry,
  HAXUN_VAULT_NOTE,
  HAXUN_VAULT_SITE_NAME,
  type HaxunVaultRead
} from '../shared/haxun-vault'

function pageUrl(name: string): string {
  if (process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/${name}/index.html`
  }
  return join(__dirname, `../renderer/${name}/index.html`)
}

function localDateStamp(now = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * 与认证器同进程的密码工具箱。
 * 解锁口令就是休息提醒的紧急密码，不另设主密码。
 * Windows 锁屏/睡眠以及系统空闲（默认 5 分钟）后清掉内存中的明文。
 */
export class VaultController {
  private store: VaultStore | null = null
  private prefs: VaultPrefsStore | null = null
  private mainWindow: BrowserWindow | null = null
  private ipcRegistered = false
  private idleTimer: NodeJS.Timeout | null = null
  private unbindSession: (() => void) | null = null
  /** 仅记住本工具箱最近一次写入剪贴板的密码，30 秒后若仍是它才清空。 */
  private ownedClipboard: string | null = null
  private clipboardTimer: NodeJS.Timeout | null = null
  /** 当前解锁会话口令，仅用于关闭密码验证时写入本机安全存储。 */
  private sessionPlain: string | null = null

  constructor(private readonly preloadPath: string) {}

  isUnlocked(): boolean {
    return this.store?.isUnlocked() ?? false
  }

  /**
   * 哈讯登录的耐久副本。先走现有的自动解锁，关了打开验证才能在重启后直接读到。
   * 密码库仍锁着时不改免密规则，只告诉调用方还锁着。
   */
  readHaxunLogin(entryId: string): HaxunVaultRead {
    this.init()
    this.tryAutoUnlock()
    const store = this.store
    if (!store?.isUnlocked()) {
      return { ok: false, locked: true }
    }
    const found = findHaxunVaultEntry(store.status(false).entries, entryId)
    if (!found?.account || !found.password) {
      return { ok: false, locked: false }
    }
    return {
      ok: true,
      record: { id: found.id, account: found.account, password: found.password }
    }
  }

  saveHaxunLogin(entryId: string, account: string, password: string | null): { id: string; account: string } {
    this.init()
    this.tryAutoUnlock()
    const store = this.store
    if (!store?.isUnlocked()) {
      throw new Error('请先解锁密码工具箱，才能把哈讯登录存进密码库')
    }
    const existing = findHaxunVaultEntry(store.status(false).entries, entryId)
    const secret = password ?? existing?.password ?? ''
    if (!secret) {
      throw new Error('请输入账号密码')
    }
    const saved = store.saveEntry({
      id: existing?.id,
      siteName: HAXUN_VAULT_SITE_NAME,
      url: existing?.url ?? '',
      account,
      password: secret,
      note: HAXUN_VAULT_NOTE,
      port: existing?.port ?? '',
      groupId: existing?.groupId ?? ''
    })
    this.publish()
    return { id: saved.id, account: saved.account }
  }

  forgetHaxunLogin(entryId: string): void {
    this.init()
    this.tryAutoUnlock()
    const store = this.store
    if (!store?.isUnlocked()) {
      throw new Error('请先解锁密码工具箱，再删除哈讯登录')
    }
    const existing = findHaxunVaultEntry(store.status(false).entries, entryId)
    if (!existing) {
      return
    }
    store.remove(existing.id)
    this.publish()
  }

  startupCheck(): { entryCount: number; unreadable: boolean } {
    const status = this.store?.status(false)
    return {
      entryCount: status?.entryCount ?? 0,
      unreadable: Boolean(status?.loadError)
    }
  }

  /** 刚由密码箱写入剪贴板的密码，历史记录不要保存。 */
  ownsClipboardText(text: string): boolean {
    return this.ownedClipboard !== null && this.ownedClipboard === text
  }

  portableCipher(): VaultCipher | null {
    return this.store?.portableCipher() ?? null
  }

  installPortableCipher(cipher: VaultCipher | null): void {
    this.requireStore().installPortableCipher(cipher)
    this.publish()
  }

  groupChoices(): { unlocked: boolean; groups: Array<{ id: string; name: string }> } {
    // 关闭「打开验证」时，备忘录等入口读分组也要自动解，不能逼用户再弹密码
    this.tryAutoUnlock()
    if (!this.store?.isUnlocked()) {
      return { unlocked: false, groups: [] }
    }
    return {
      unlocked: true,
      groups: this.store.status(true).groups.map((group) => ({ id: group.id, name: group.name }))
    }
  }

  init(): void {
    if (!this.store) {
      this.store = new VaultStore()
    }
    if (!this.prefs) {
      this.prefs = new VaultPrefsStore()
    }
    this.registerIpc()
    if (!this.unbindSession) {
      this.unbindSession = bindSessionHooks({
        onLock: () => this.lockFromSession(),
        onUnlock: () => {
          // 系统解锁后不自动打开保险库；若关闭了密码验证则在 open 时再自动解
        },
        onSuspend: () => this.lockFromSession(),
        onResume: () => {
          // 从睡眠恢复后保持锁定
        }
      })
    }
    if (!this.idleTimer) {
      this.idleTimer = setInterval(() => this.tickIdle(), 15_000)
    }
  }

  open(): void {
    this.init()
    this.tryAutoUnlock()
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.show()
      this.mainWindow.focus()
      this.publish()
      return
    }
    this.mainWindow = new BrowserWindow({
      width: 920,
      height: 680,
      minWidth: 560,
      minHeight: 480,
      show: false,
      title: `${APP_DISPLAY_NAME} — 密码工具箱`,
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
    void this.mainWindow.loadURL(pageUrl('vault'))
  }

  /**
   * 改紧急密码前重封已解锁的保险库。
   * 返回回滚函数：设置落盘失败时把密文退回并重新锁定。
   */
  rekeyWithRollback(newPassword: string): () => void {
    const store = this.requireStore()
    const backup = store.captureFile()
    store.rekeyWithNewPassword(newPassword)
    return () => {
      store.restoreFile(backup)
      this.publish()
    }
  }

  dispose(): void {
    this.clearOwnedClipboard()
    this.store?.lock()
    if (this.idleTimer) {
      clearInterval(this.idleTimer)
      this.idleTimer = null
    }
    this.unbindSession?.()
    this.unbindSession = null
  }

  private armPasswordClipboard(secret: string): void {
    if (this.clipboardTimer) {
      clearTimeout(this.clipboardTimer)
    }
    this.ownedClipboard = secret
    this.clipboardTimer = setTimeout(() => {
      this.clearOwnedClipboard()
    }, 30_000)
  }

  private clearOwnedClipboard(): void {
    if (this.clipboardTimer) {
      clearTimeout(this.clipboardTimer)
      this.clipboardTimer = null
    }
    const owned = this.ownedClipboard
    this.ownedClipboard = null
    if (!owned) {
      return
    }
    try {
      if (shouldClearOwnedClipboard(clipboard.readText(), owned)) {
        clipboard.clear()
      }
    } catch (error) {
      console.warn('[vault] clipboard clear skipped', error instanceof Error ? error.name : 'unknown')
    }
  }

  private requireStore(): VaultStore {
    if (!this.store) {
      throw new Error('密码工具箱尚未初始化')
    }
    return this.store
  }

  private currentStatus(): VaultStatus & { requireUnlockPassword: boolean } {
    const settings = loadSettings()
    return {
      ...this.requireStore().status(hasPasswordConfigured(settings)),
      requireUnlockPassword: this.prefs?.get().requireUnlockPassword ?? true
    }
  }

  private tryAutoUnlock(): void {
    const prefs = this.prefs
    const store = this.store
    if (!prefs || !store || store.isUnlocked()) {
      return
    }
    if (prefs.get().requireUnlockPassword) {
      return
    }
    const remembered = prefs.readRememberedPassword()
    if (!remembered) {
      return
    }
    const settings = loadSettings()
    if (!hasPasswordConfigured(settings) || !verifyPassword(remembered, settings.passwordHash)) {
      prefs.clearRememberedPassword()
      return
    }
    try {
      store.unlock(remembered)
      this.sessionPlain = remembered
    } catch {
      prefs.clearRememberedPassword()
    }
  }

  private publish(): void {
    const win = this.mainWindow
    if (!win || win.isDestroyed()) {
      return
    }
    win.webContents.send('vault:state', this.currentStatus())
  }

  private lockFromSession(): void {
    const store = this.store
    if (!store?.isUnlocked()) {
      return
    }
    store.lock()
    this.sessionPlain = null
    this.publish()
  }

  private tickIdle(): void {
    const store = this.store
    if (!store?.isUnlocked()) {
      return
    }
    const idleSeconds = powerMonitor.getSystemIdleTime()
    if (shouldAutoLock(idleSeconds, store.getIdleLockMinutes())) {
      store.lock()
      this.publish()
    }
  }

  private registerIpc(): void {
    if (this.ipcRegistered) {
      return
    }
    this.ipcRegistered = true
    const host = (): BrowserWindow | undefined =>
      this.mainWindow && !this.mainWindow.isDestroyed() ? this.mainWindow : undefined

    const ask = async (options: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> => {
      const parent = host()
      return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options)
    }

    ipcMain.handle('vault:status', () => {
      // 首页「密码」是页内打开，不走 open()。0.1.80 只给备忘录分组自动解，这里漏了，关了打开验证仍会弹出解锁卡。
      this.tryAutoUnlock()
      return this.currentStatus()
    })

    ipcMain.handle('vault:unlock', (_event, password: string) => {
      const settings = loadSettings()
      if (!hasPasswordConfigured(settings)) {
        return { ok: false, needsSetup: true, message: '请先设置紧急密码', status: this.currentStatus() }
      }
      const plain = password?.trim() ?? ''
      if (!verifyPassword(plain, settings.passwordHash)) {
        return { ok: false, message: '密码错误', status: this.currentStatus() }
      }
      try {
        this.requireStore().unlock(plain)
        this.sessionPlain = plain
      } catch (error) {
        const message = error instanceof Error ? error.message : '无法打开保险库'
        return { ok: false, message, status: this.currentStatus() }
      }
      if (this.prefs && !this.prefs.get().requireUnlockPassword) {
        this.prefs.rememberPassword(plain)
      }
      const status = this.currentStatus()
      this.publish()
      return { ok: true, status }
    })

    ipcMain.handle('vault:prefs', () => this.prefs?.get() ?? { requireUnlockPassword: true })
    ipcMain.handle('vault:setRequireUnlockPassword', (_event, required: boolean) => {
      if (!this.prefs) {
        this.prefs = new VaultPrefsStore()
      }
      if (required) {
        const prefs = this.prefs.setRequireUnlockPassword(true)
        this.publish()
        return { ok: true, prefs, status: this.currentStatus() }
      }
      if (!this.requireStore().isUnlocked() || !this.sessionPlain) {
        return {
          ok: false,
          message: '请先解锁，再关闭密码验证',
          prefs: this.prefs.get(),
          status: this.currentStatus()
        }
      }
      if (!this.prefs.rememberPassword(this.sessionPlain)) {
        return {
          ok: false,
          message: '本机安全存储不可用，无法关闭密码验证',
          prefs: this.prefs.get(),
          status: this.currentStatus()
        }
      }
      const prefs = this.prefs.setRequireUnlockPassword(false)
      this.publish()
      return { ok: true, prefs, status: this.currentStatus() }
    })

    ipcMain.handle('vault:lock', () => {
      this.requireStore().lock()
      this.sessionPlain = null
      const status = this.currentStatus()
      this.publish()
      return status
    })

    ipcMain.handle('vault:save', (_event, input: VaultEntryInput) => {
      // 页内列表空闲锁定后仍可编辑。关了打开验证时，保存和打开列表走同一套自动解锁。
      this.tryAutoUnlock()
      const entry = this.requireStore().saveEntry(input)
      const status = this.currentStatus()
      this.publish()
      return { entry, status }
    })

    ipcMain.handle('vault:groups', () => this.groupChoices())

    ipcMain.handle('vault:create-group', (_event, name: string) => {
      this.tryAutoUnlock()
      if (!this.requireStore().isUnlocked()) {
        throw new Error('请先解锁密码工具箱后再新建分组')
      }
      const group = this.requireStore().saveGroup({ name })
      return {
        group: { id: group.id, name: group.name },
        ...this.groupChoices()
      }
    })

    ipcMain.handle('vault:save-group', (_event, input: VaultGroupInput) => {
      this.tryAutoUnlock()
      const group = this.requireStore().saveGroup(input)
      const status = this.currentStatus()
      this.publish()
      return { group, status }
    })

    ipcMain.handle('vault:remove-group', async (_event, id: string) => {
      this.tryAutoUnlock()
      const store = this.requireStore()
      const statusNow = store.status(hasPasswordConfigured(loadSettings()))
      const group = statusNow.groups.find((item) => item.id === id)
      if (!group) {
        return { ok: false, message: '分组不存在', status: statusNow }
      }
      const result = await ask({
        type: 'warning',
        buttons: ['取消', '删除分组'],
        defaultId: 0,
        cancelId: 0,
        title: '确认删除分组',
        message: `确定删除分组「${group.name}」？`,
        detail: '分组里的密码会改为未分组，不会被删除。'
      })
      if (result.response !== 1) {
        return { ok: false, cancelled: true, status: this.currentStatus() }
      }
      const detached = store.removeGroup(id)
      const status = this.currentStatus()
      this.publish()
      return { ok: true, detached, status }
    })

    ipcMain.handle('vault:remove', async (_event, id: string) => {
      this.tryAutoUnlock()
      const store = this.requireStore()
      const statusNow = store.status(hasPasswordConfigured(loadSettings()))
      const entry = statusNow.entries.find((item) => item.id === id)
      if (!entry) {
        return { ok: false, cancelled: false, message: '条目不存在', status: statusNow }
      }
      const result = await ask({
        type: 'warning',
        buttons: ['取消', '删除'],
        defaultId: 0,
        cancelId: 0,
        title: '确认删除',
        message: `确定删除「${entry.siteName}」？`,
        detail: '删除后无法恢复。若还需要这份密码，请先导出加密备份。'
      })
      if (result.response !== 1) {
        return { ok: false, cancelled: true, status: this.currentStatus() }
      }
      store.remove(id)
      const status = this.currentStatus()
      this.publish()
      return { ok: true, status }
    })

    ipcMain.handle('vault:copy', (_event, payload: { id: string; field: VaultCopyField }) => {
      // 页内列表在空闲锁定后仍停在已打开的界面。关了打开验证且本机记着紧急密码时，复制要和 vault:status 一样自动解。
      this.tryAutoUnlock()
      const text = this.requireStore().copyText(payload.id, payload.field)
      if (payload.field === 'password') {
        this.armPasswordClipboard(text)
      }
      clipboard.writeText(text)
      if (payload.field === 'password') {
        return { ok: true, clipboardClears: true }
      }
      return { ok: true, clipboardClears: false }
    })

    ipcMain.handle('vault:open-url', async (_event, id: string) => {
      // 锁定后条目列表为空，打开网址会误报没有网址。读条目前与复制走同一套自动解锁。
      this.tryAutoUnlock()
      const entry = this.requireStore()
        .status(hasPasswordConfigured(loadSettings()))
        .entries.find((item) => item.id === id)
      if (!entry?.url) {
        return { ok: false, message: '没有可打开的网址' }
      }
      const target = toBrowserUrl(entry.url)
      if (!target) {
        return { ok: false, message: '只能用浏览器打开 http 或 https 网址' }
      }
      await shell.openExternal(target)
      return { ok: true }
    })

    ipcMain.handle(
      'vault:generate-password',
      (_event, payload: { length?: number; includeSymbols?: boolean }) => {
        return {
          password: generateVaultPassword(payload?.length, payload?.includeSymbols !== false)
        }
      }
    )

    ipcMain.handle('vault:export', async () => {
      // 导出读的是已解锁内存。关了打开验证时空闲锁定后仍应能导出，不必再输紧急密码。
      this.tryAutoUnlock()
      const store = this.requireStore()
      const count = store.status(hasPasswordConfigured(loadSettings())).entryCount
      if (count <= 0) {
        return { ok: false, message: '没有可导出的条目', status: this.currentStatus() }
      }
      const confirm = await ask({
        type: 'warning',
        buttons: ['取消', '继续导出'],
        defaultId: 0,
        cancelId: 0,
        title: '导出确认',
        message: `即将导出 ${count} 条加密备份`,
        detail:
          '文件用当前紧急密码加密，不含明文密码。没有这套密码就无法导入。请只保存在你信任的位置，不会上传到任何地方。'
      })
      if (confirm.response !== 1) {
        return { ok: false, cancelled: true, status: this.currentStatus() }
      }
      const cipher = store.exportCipher()
      const defaultName = `私人口袋-密码库-${localDateStamp()}.json`
      const saveOptions: Electron.SaveDialogOptions = {
        title: '保存加密备份',
        defaultPath: join(app.getPath('desktop'), defaultName),
        filters: [{ name: '密码工具箱备份', extensions: ['json'] }]
      }
      const parent = host()
      const save = parent ? await dialog.showSaveDialog(parent, saveOptions) : await dialog.showSaveDialog(saveOptions)
      if (save.canceled || !save.filePath) {
        return { ok: false, cancelled: true, status: this.currentStatus() }
      }
      writeFileSync(
        save.filePath,
        JSON.stringify(
          {
            ...cipher,
            exportedAt: new Date().toISOString()
          },
          null,
          2
        ),
        'utf8'
      )
      const status = this.currentStatus()
      this.publish()
      return { ok: true, path: save.filePath, count, status }
    })

    ipcMain.handle('vault:import', async () => {
      const openOptions: Electron.OpenDialogOptions = {
        title: '选择加密备份',
        filters: [{ name: '密码工具箱备份', extensions: ['json'] }],
        properties: ['openFile']
      }
      const parent = host()
      const picked = parent
        ? await dialog.showOpenDialog(parent, openOptions)
        : await dialog.showOpenDialog(openOptions)
      if (picked.canceled || !picked.filePaths[0]) {
        return { ok: false, cancelled: true, status: this.currentStatus() }
      }
      const filePath = picked.filePaths[0]
      const raw = readFileSync(filePath, 'utf8')
      const cipher = parseVaultBackup(raw)
      const confirm = await ask({
        type: 'warning',
        buttons: ['取消', '继续导入'],
        defaultId: 0,
        cancelId: 0,
        title: '导入确认',
        message: `用当前紧急密码解密并合并「${basename(filePath)}」？`,
        detail: '相同条目和同 id 分组会按备份覆盖。分组会一并合并。密码不对时不会改动本机保险库。'
      })
      if (confirm.response !== 1) {
        return { ok: false, cancelled: true, status: this.currentStatus() }
      }
      this.tryAutoUnlock()
      const merged = this.requireStore().importCipher(cipher)
      const status = this.currentStatus()
      this.publish()
      return {
        ok: true,
        added: merged.added,
        updated: merged.updated,
        groupsAdded: merged.groupsAdded,
        groupsUpdated: merged.groupsUpdated,
        status
      }
    })

    ipcMain.handle('vault:idle', (_event, minutes: number) => {
      const idleLockMinutes = this.requireStore().setIdleLockMinutes(minutes)
      const status = this.currentStatus()
      this.publish()
      return { idleLockMinutes, status }
    })

    ipcMain.handle('vault:ack-warning', () => {
      this.requireStore().acknowledgeWarning()
      const status = this.currentStatus()
      this.publish()
      return status
    })

    ipcMain.handle('vault:abandon', async () => {
      const confirm = await ask({
        type: 'warning',
        buttons: ['取消', '永久删除'],
        defaultId: 0,
        cancelId: 0,
        title: '放弃保险库',
        message: '将永久删除本机全部已存密码',
        detail:
          '删除后无法恢复。忘记紧急密码时这是唯一出路。清空后可以到设置里重设紧急密码，休息提醒不受影响。'
      })
      if (confirm.response !== 1) {
        return { ok: false, cancelled: true, status: this.currentStatus() }
      }
      this.requireStore().abandon()
      const status = this.currentStatus()
      this.publish()
      return { ok: true, status }
    })

    ipcMain.handle('vault:show-item', (_event, filePath: string) => {
      if (typeof filePath === 'string' && filePath) {
        shell.showItemInFolder(filePath)
      }
    })
  }
}
