import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { hashPassword, verifyPassword } from '../core/password'
import { restHomeLabel } from '../core/types'
import type { AppSettings, CancelShutdownScope } from '../core/types'
import { EngineHost } from './engine-host'
import { OnboardingWindowController } from './onboarding-window'
import { OverlayManager } from './overlay-manager'
import { isAutoStartEnabled, setAutoStartEnabled } from './platform'
import { PreRestToastController } from './pre-rest-toast'
import { SettingsWindowController, SetupWindowController } from './settings-window'
import { ShutdownScheduler } from './shutdown-scheduler'
import { ShutdownToastController } from './shutdown-toast'
import { AuthenticatorController } from './authenticator-window'
import { VaultController } from './vault-window'
import { NotesController } from './notes-window'
import { ClipboardHistoryController } from './clipboard-history'
import { DevboxController } from './devbox-window'
import { aboutMessage, AppTrayController } from './tray'
import { hasPasswordConfigured, loadSettings, saveSettings, updateSettings } from './settings-store'
import { CloudConfigStore } from './cloud/cloud-config-store'
import {
  backupEndpoint,
  openCloudBundle,
  parseCloudCipher,
  sealCloudBundle,
  type PocketCloudBundle
} from '../shared/cloud-backup'
import { migrateFromLegacyInstall, prepareLegacyProfile } from './legacy-migrate'
import { HaxunAutofillController } from './haxun/controller'
import { HomeWidgetsStore } from './home-widgets-store'
import { HomeFeedStore } from './home-feed-store'
import { HomeFeedCache } from './home-feed-cache'
import { HomeToolsStore } from './home-tools-store'
import { HomeHotkeysController } from './home-hotkeys-controller'
import { AlmanacDayCache } from './almanac-cache'
import { TimelessqCache } from './timelessq-cache'
import { registerHomeFeedIpc } from './features/home-feed-ipc'
import { registerBackupIpc } from './features/backup-ipc'
import { registerHomeWidgetsIpc } from './features/home-widgets-ipc'
import { registerAlmanacIpc } from './features/almanac-ipc'
import { registerTimelessqIpc } from './features/timelessq-ipc'
import { registerDecideIpc } from './features/decide-ipc'
import { DecideOptionsStore } from './decide-options-store'
import type { HomeToolId } from '../shared/home-tools'

let engineHost: EngineHost | null = null
let shutdownScheduler: ShutdownScheduler | null = null
let overlays: OverlayManager | null = null
let settingsWindow: SettingsWindowController | null = null
let setupWindow: SetupWindowController | null = null
let onboardingWindow: OnboardingWindowController | null = null
let shutdownToast: ShutdownToastController | null = null
let preRestToast: PreRestToastController | null = null
let authenticator: AuthenticatorController | null = null
let vault: VaultController | null = null
let notes: NotesController | null = null
let clipboardHistory: ClipboardHistoryController | null = null
let devbox: DevboxController | null = null
let cloudConfig: CloudConfigStore | null = null
let homeWidgets: HomeWidgetsStore | null = null
let homeFeed: HomeFeedStore | null = null
let homeFeedCache: HomeFeedCache | null = null
let homeTools: HomeToolsStore | null = null
let homeHotkeys: HomeHotkeysController | null = null
let almanacCache: AlmanacDayCache | null = null
let timelessqCache: TimelessqCache | null = null
let decideOptions: DecideOptionsStore | null = null
let tray: AppTrayController | null = null
let haxunAutofill: HaxunAutofillController | null = null
let quitting = false

const preloadPath = join(__dirname, '../preload/index.js')

function toPublicSettings(settings: AppSettings) {
  const { passwordHash: _passwordHash, ...rest } = settings
  return {
    ...rest,
    hasPassword: Boolean(settings.passwordHash)
  }
}

function registerIpc(): void {
  registerBackupIpc({
    getCloudConfig: () => cloudConfig,
    uploadCloudBackup,
    restoreCloudBackup
  })
  registerHomeWidgetsIpc({
    getHomeWidgets: () => homeWidgets
  })
  registerHomeFeedIpc({
    getHomeFeed: () => homeFeed,
    getHomeFeedCache: () => homeFeedCache,
    getHomeTools: () => homeTools
  })
  registerAlmanacIpc({
    getAlmanacCache: () => almanacCache
  })
  registerTimelessqIpc({
    getTimelessqCache: () => timelessqCache
  })
  registerDecideIpc({
    getDecideOptions: () => decideOptions
  })

  ipcMain.handle('pocket:summary', () => {
    const settings = loadSettings()
    const snapshot = engineHost?.getSnapshot() ?? null
    return {
      restLabel: settings.restEnabled === false ? '休息提醒已关闭' : restHomeLabel(snapshot),
      vaultUnlocked: vault?.isUnlocked() ?? false,
      restEnabled: settings.restEnabled !== false,
      phase: snapshot?.phase ?? null,
      workRemainingMs: snapshot?.workRemainingMs ?? null,
      restRemainingMs: snapshot?.restRemainingMs ?? null
    }
  })

  ipcMain.handle('pocket:extendWork', (_event, minutes: number) => {
    const value = Number(minutes)
    if (![10, 15, 30].includes(value)) {
      return { ok: false as const, message: '仅支持延长 10 / 15 / 30 分钟' }
    }
    const ok = engineHost?.extendWork(value) ?? false
    return ok
      ? { ok: true as const }
      : { ok: false as const, message: '仅在工作计时阶段可以延长本段' }
  })

  ipcMain.handle('settings:get', () => {
    const settings = loadSettings()
    const liveAutoStart = isAutoStartEnabled()
    if (settings.autoStart && !liveAutoStart) {
      // 偏好是开但系统层丢了：重新写入，不要直接把 JSON 清成关（旧逻辑会因 reg 编码误判越修越关）
      const repaired = setAutoStartEnabled(true)
      settings.autoStart = Boolean(repaired.ok && repaired.enabled)
      if (!settings.autoStart) {
        updateSettings({ autoStart: false })
      }
    } else if (!settings.autoStart && liveAutoStart) {
      updateSettings({ autoStart: true })
      settings.autoStart = true
    }
    return toPublicSettings(settings)
  })

  ipcMain.handle(
    'settings:save',
    async (
      _event,
      patch: Partial<AppSettings> & { password?: string; passwordConfirm?: string }
    ) => {
      const current = loadSettings()
      const next: AppSettings = { ...current }

      if (patch.triggerMode === 'fixed' || patch.triggerMode === 'cumulative') {
        next.triggerMode = patch.triggerMode
      }
      if (typeof patch.workMinutes === 'number') {
        next.workMinutes = patch.workMinutes
      }
      if (typeof patch.restMinutes === 'number') {
        next.restMinutes = patch.restMinutes
      }
      if (typeof patch.preRestWarnMinutes === 'number') {
        next.preRestWarnMinutes = patch.preRestWarnMinutes
      }
      if (typeof patch.restEnabled === 'boolean') {
        next.restEnabled = patch.restEnabled
      }
      if (typeof patch.autoStart === 'boolean') {
        const autoStartResult = setAutoStartEnabled(patch.autoStart)
        if (patch.autoStart && !autoStartResult.ok) {
          throw new Error(autoStartResult.message || '开机自启设置失败')
        }
        // 若系统层未真正打开，不要把 JSON 里的开关标成已开
        next.autoStart = patch.autoStart ? autoStartResult.enabled : false
        if (patch.autoStart && !autoStartResult.enabled) {
          throw new Error(
            autoStartResult.message ||
              '开机自启未生效，请到「Windows 设置 → 应用 → 启动」中允许本应用'
          )
        }
      }
      if (typeof patch.dailyShutdownEnabled === 'boolean') {
        next.dailyShutdownEnabled = patch.dailyShutdownEnabled
      }
      if (typeof patch.shutdownTime === 'string') {
        next.shutdownTime = patch.shutdownTime
      }
      if (typeof patch.shutdownWarnMinutes === 'number') {
        next.shutdownWarnMinutes = patch.shutdownWarnMinutes
      }

      const password = patch.password?.trim() ?? ''
      const passwordConfirm = patch.passwordConfirm?.trim() ?? ''
      let rollbackVault: (() => void) | null = null
      if (password || passwordConfirm) {
        if (!password) {
          throw new Error('新密码不能为空')
        }
        if (password !== passwordConfirm) {
          throw new Error('两次输入的密码不一致')
        }
        // 先用新口令重封保险库，再写哈希。设置落盘失败则把密文退回。
        if (!vault) {
          throw new Error('密码工具箱尚未初始化')
        }
        rollbackVault = vault.rekeyWithRollback(password)
        next.passwordHash = hashPassword(password)
      }

      let saved: AppSettings
      try {
        saved = saveSettings(next)
      } catch (error) {
        rollbackVault?.()
        throw error
      }
      engineHost?.applySettings(saved)
      shutdownScheduler?.applySettings(saved)
      return toPublicSettings(saved)
    }
  )

  ipcMain.handle('setup:password', (_event, payload: { password: string; passwordConfirm: string }) => {
    const password = payload.password?.trim() ?? ''
    const passwordConfirm = payload.passwordConfirm?.trim() ?? ''
    if (!password) {
      return { ok: false, message: '密码不能为空' }
    }
    if (password !== passwordConfirm) {
      return { ok: false, message: '两次输入的密码不一致' }
    }
    const saved = updateSettings({ passwordHash: hashPassword(password) })
    if (saved.autoStart) {
      const autoStartResult = setAutoStartEnabled(true)
      if (!autoStartResult.ok || !autoStartResult.enabled) {
        updateSettings({ autoStart: false })
      }
    }
    setupWindow?.markComplete()
    // 首次设密后走三步引导；完成后由 onboarding:complete 启动计时
    onboardingWindow = new OnboardingWindowController(preloadPath)
    void onboardingWindow.openAndWait()
    return { ok: true }
  })

  ipcMain.handle('onboarding:complete', (_event, patch?: Partial<AppSettings>) => {
    const current = loadSettings()
    const next: AppSettings = { ...current }
    if (patch?.triggerMode === 'fixed' || patch?.triggerMode === 'cumulative') {
      next.triggerMode = patch.triggerMode
    }
    if (typeof patch?.workMinutes === 'number') {
      next.workMinutes = patch.workMinutes
    }
    if (typeof patch?.restMinutes === 'number') {
      next.restMinutes = patch.restMinutes
    }
    if (typeof patch?.restEnabled === 'boolean') {
      next.restEnabled = patch.restEnabled
    }
    if (typeof patch?.dailyShutdownEnabled === 'boolean') {
      next.dailyShutdownEnabled = patch.dailyShutdownEnabled
    }
    const saved = saveSettings(next)
    onboardingWindow?.markComplete()
    startRuntime(saved)
    return toPublicSettings(saved)
  })

  ipcMain.handle('rest:continue', () => {
    engineHost?.continueWork()
  })

  ipcMain.handle('rest:emergency', (_event, password: string) => {
    const settings = loadSettings()
    if (!verifyPassword(password ?? '', settings.passwordHash)) {
      return { ok: false, message: '密码错误' }
    }
    engineHost?.emergencySkip()
    return { ok: true }
  })

  ipcMain.handle('rest:extend', (_event, payload: { minutes: number; password?: string }) => {
    const minutes = Number(payload.minutes)
    if (![15, 30].includes(minutes)) {
      return { ok: false, message: '仅支持延长 15 或 30 分钟' }
    }
    // 休息前提醒窗延长需密码；托盘延长不走此接口
    const settings = loadSettings()
    if (!verifyPassword(payload.password ?? '', settings.passwordHash)) {
      return { ok: false, message: '密码错误' }
    }
    const ok = engineHost?.extendWork(minutes) ?? false
    if (ok) {
      engineHost?.dismissPreRestToast()
    }
    return ok ? { ok: true } : { ok: false, message: '当前无法延长' }
  })

  ipcMain.handle('prerest:dismiss', () => {
    engineHost?.dismissPreRestToast()
  })

  ipcMain.handle('prerest:layout', (_event, layout: 'main' | 'extend') => {
    preRestToast?.setLayout(layout === 'extend' ? 'extend' : 'main')
  })

  ipcMain.handle('shutdown:layout', (_event, layout: 'main' | 'form') => {
    shutdownToast?.setLayout(layout === 'form' ? 'form' : 'main')
  })

  ipcMain.handle(
    'shutdown:cancel',
    (_event, payload: { password: string; scope: CancelShutdownScope }) => {
      const settings = loadSettings()
      if (!verifyPassword(payload.password ?? '', settings.passwordHash)) {
        return { ok: false, message: '密码错误' }
      }
      const scope = payload.scope === 'today' ? 'today' : 'once'
      const saved = shutdownScheduler?.cancel(scope) ?? settings
      shutdownScheduler?.applySettings(saved)
      return { ok: true }
    }
  )

  ipcMain.handle('shutdown:defer', (_event, payload: { password: string; minutes: number }) => {
    const settings = loadSettings()
    if (!verifyPassword(payload.password ?? '', settings.passwordHash)) {
      return { ok: false, message: '密码错误' }
    }
    const minutes = Number(payload.minutes)
    if (![15, 30].includes(minutes)) {
      return { ok: false, message: '仅支持推迟 15 或 30 分钟' }
    }
    const saved = shutdownScheduler?.defer(minutes) ?? settings
    shutdownScheduler?.applySettings(saved)
    return { ok: true }
  })

  ipcMain.handle('shutdown:dismiss-toast', () => {
    if (shutdownScheduler) {
      shutdownScheduler.dismissToast()
      return
    }
    shutdownToast?.hide()
  })
}

function currentCloudBundle(): PocketCloudBundle {
  return {
    app: 'mypocket',
    format: 1,
    settings: loadSettings(),
    notes: notes?.exportNotes() ?? [],
    authenticator: authenticator?.snapshotAccounts() ?? [],
    vault: vault?.portableCipher() ?? null,
    present: {
      settings: true,
      notes: true,
      authenticator: true,
      vault: true
    }
  }
}

async function uploadCloudBackup(): Promise<void> {
  const config = cloudConfig?.requireForTransfer()
  if (!config) {
    throw new Error('云端设置尚未初始化')
  }
  const endpoint = backupEndpoint(config.serverUrl)
  const cipher = sealCloudBundle(currentCloudBundle(), config.backupPassword)
  const response = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(cipher)
  })
  if (!response.ok) {
    throw new Error(`云端备份失败（${response.status}）`)
  }
}

async function restoreCloudBackup(): Promise<void> {
  const config = cloudConfig?.requireForTransfer()
  if (!config) {
    throw new Error('云端设置尚未初始化')
  }
  const endpoint = backupEndpoint(config.serverUrl)
  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${config.accessToken}`
    }
  })
  if (response.status === 404) {
    throw new Error('云端还没有备份')
  }
  if (!response.ok) {
    throw new Error(`下载云端备份失败（${response.status}）`)
  }
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new Error('云端响应无法解析')
  }
  let bundle: PocketCloudBundle
  try {
    bundle = openCloudBundle(parseCloudCipher(body), config.backupPassword)
  } catch {
    throw new Error('备份密码无法解密这份云端备份。忘记备份密码则无法恢复。')
  }
  if (bundle.present.authenticator && bundle.authenticator) {
    authenticator?.replaceAccounts(bundle.authenticator)
  }
  if (bundle.present.vault) {
    vault?.installPortableCipher(bundle.vault ?? null)
  }
  if (bundle.present.notes && bundle.notes) {
    notes?.replaceNotes(bundle.notes)
  }
  if (bundle.present.settings && bundle.settings) {
    const saved = saveSettings(bundle.settings)
    setAutoStartEnabled(Boolean(saved.autoStart))
    engineHost?.applySettings(saved)
    shutdownScheduler?.applySettings(saved)
  }
}

function confirmExtend(minutes: number): void {
  const result = dialog.showMessageBoxSync({
    type: 'question',
    buttons: ['取消', `延长 ${minutes} 分钟`],
    defaultId: 1,
    cancelId: 0,
    title: '本段再延长',
    message: `将当前工作段再延长 ${minutes} 分钟后再强制休息？`
  })
  if (result === 1) {
    const ok = engineHost?.extendWork(minutes)
    if (!ok) {
      dialog.showMessageBox({
        type: 'warning',
        title: '无法延长',
        message: '仅在工作计时阶段可以延长本段。'
      })
    }
  }
}

function startRuntime(settings: AppSettings): void {
  if (!overlays) {
    overlays = new OverlayManager(preloadPath)
  }
  if (!shutdownToast) {
    shutdownToast = new ShutdownToastController(preloadPath)
  }
  if (!preRestToast) {
    preRestToast = new PreRestToastController(preloadPath)
  }
  if (!settingsWindow) {
    settingsWindow = new SettingsWindowController(preloadPath)
  }

  engineHost?.stop()
  engineHost = new EngineHost(settings, overlays, preRestToast, (snapshot) => {
    const latest = loadSettings()
    tray?.updateStatus({
      snapshot,
      triggerMode: latest.triggerMode
    })
  })
  engineHost.start()

  shutdownScheduler?.stop()
  shutdownScheduler = new ShutdownScheduler(settings, shutdownToast, overlays)
  shutdownScheduler.start()

  if (!tray) {
    tray = new AppTrayController({
      openSettings: () => settingsWindow?.open(),
      openAuthenticator: () => authenticator?.open(),
      openVault: () => vault?.open(),
      openNotes: () => notes?.open(),
      openClipboard: () => clipboardHistory?.open(),
      openDevbox: () => devbox?.open(),
      openHaxun: () => settingsWindow?.showHaxun(),
      fillHaxun: () => {
        try {
          haxunAutofill?.triggerScan()
        } catch (error) {
          dialog.showMessageBox({
            type: 'warning',
            title: '安全助手',
            message: error instanceof Error ? error.message : '无法开始填写'
          })
        }
      },
      haxunHotkeyLabel: () => haxunAutofill?.hotkeyLabel() ?? 'Ctrl+Shift+I',
      listTotpAccounts: () => authenticator?.listCopyTargets() ?? [],
      copyTotp: (accountId) => authenticator?.copyCodeToClipboard(accountId) ?? { ok: false, message: '认证器还没准备好' },
      startRestNow: () => engineHost?.startRestNow(),
      extendWork: (minutes) => confirmExtend(minutes),
      showAbout: () => {
        dialog.showMessageBox({
          type: 'info',
          title: '关于',
          message: aboutMessage(),
          detail:
            '限制说明：无法覆盖 UAC/安全桌面，部分独占全屏游戏也可能压过遮罩。紧急密码仅本地校验，防一时手痒，非防破解。认证器密钥仅本机加密存储，勿导出到不可信位置。密码工具箱用同一套紧急密码解锁，忘记密码无法恢复条目。备忘录只存在本机，不会上传。'
        })
      },
      quit: () => {
        quitting = true
        app.quit()
      }
    })
  }

  tray.updateStatus({
    snapshot: engineHost.getSnapshot(),
    triggerMode: settings.triggerMode
  })

  // 每次启动按当前设置重写 Run，顺带清掉历史错误的 Temp 自启项
  if (settings.autoStart) {
    const autoStartResult = setAutoStartEnabled(true)
    if (!autoStartResult.ok || !autoStartResult.enabled) {
      updateSettings({ autoStart: false })
      console.warn('[autostart] disabled after failed apply:', autoStartResult.message)
    }
  } else {
    setAutoStartEnabled(false)
  }
  haxunAutofill?.startIfEnabled()
}

async function bootstrap(): Promise<void> {
  // 名字决定 userData 目录。必须在 ready 之前定下来，再把旧目录迁过来。
  app.setName('mypocket')
  app.setAppUserModelId('com.chaopin.mypocket')
  prepareLegacyProfile(app.getPath('appData'), app.getPath('userData'))

  const gotLock = app.requestSingleInstanceLock()
  if (!gotLock) {
    app.quit()
    return
  }
  app.on('second-instance', () => {
    settingsWindow?.open()
  })

  await app.whenReady()
  migrateFromLegacyInstall()
  cloudConfig = new CloudConfigStore()
  homeWidgets = new HomeWidgetsStore()
  homeFeed = new HomeFeedStore()
  homeFeedCache = new HomeFeedCache()
  homeTools = new HomeToolsStore()
  homeHotkeys = new HomeHotkeysController()
  almanacCache = new AlmanacDayCache()
  timelessqCache = new TimelessqCache()
  decideOptions = new DecideOptionsStore()
  ipcMain.handle('homeHotkeys:get', () => homeHotkeys?.get() ?? { hotkeys: {}, labels: {}, conflicts: [] })
  ipcMain.handle('homeHotkeys:save', (_event, hotkeys: Partial<Record<HomeToolId, string>>) => {
    if (!homeHotkeys) {
      throw new Error('工具快捷键尚未初始化')
    }
    return homeHotkeys.save(hotkeys)
  })
  registerIpc()

  // 认证器 IPC 尽早挂上，首次设密引导阶段也可从托盘外调用（托盘在 startRuntime 后才有）
  authenticator = new AuthenticatorController(preloadPath)
  try {
    authenticator.init()
  } catch {
    console.warn('[authenticator] init failed')
  }
  ipcMain.handle('authenticator:open', () => {
    authenticator?.open()
  })

  vault = new VaultController(preloadPath)
  try {
    vault.init()
  } catch {
    console.warn('[vault] init failed')
  }
  ipcMain.handle('vault:open', () => {
    vault?.open()
  })

  notes = new NotesController(preloadPath)
  try {
    notes.init()
  } catch {
    console.warn('[notes] init failed')
  }
  ipcMain.handle('notes:open', () => {
    notes?.open()
  })

  clipboardHistory = new ClipboardHistoryController(
    preloadPath,
    (text) => (vault?.ownsClipboardText(text) ?? false) || (authenticator?.ownsClipboardText(text) ?? false)
  )
  clipboardHistory.init()
  ipcMain.handle('clipboard:open', () => {
    clipboardHistory?.open()
  })
  devbox = new DevboxController(preloadPath)
  devbox.init()
  ipcMain.handle('devbox:open', () => {
    devbox?.open()
  })
  haxunAutofill = new HaxunAutofillController({
    vault: {
      read: (entryId) => vault?.readHaxunLogin(entryId) ?? { ok: false, locked: false },
      save: (entryId, account, password) => {
        if (!vault) {
          throw new Error('密码库尚未初始化')
        }
        return vault.saveHaxunLogin(entryId, account, password)
      },
      forget: (entryId) => {
        vault?.forgetHaxunLogin(entryId)
      }
    }
  })
  haxunAutofill.setTotpProvider(() => {
    const preferred = haxunAutofill?.selectedTotpAccountId()
    return authenticator?.peekCodeForAutofill(preferred || undefined) ?? null
  })
  haxunAutofill.init()
  homeHotkeys?.bind({
    openAuthenticator: () => authenticator?.open(),
    openHaxun: () => settingsWindow?.showHaxun(),
    openVault: () => vault?.open(),
    openNotes: () => notes?.open(),
    openClipboard: () => clipboardHistory?.open(),
    openDevbox: () => devbox?.open(),
    openBackup: () => settingsWindow?.showBackup(),
    openRest: () => settingsWindow?.openRest(),
    openFood: () => settingsWindow?.showFood(),
    openKinship: () => settingsWindow?.showKinship(),
    openMortgage: () => settingsWindow?.showMortgage(),
    openDecide: () => settingsWindow?.showDecide(),
    getExtraAccelerators: () => {
      const accel = haxunAutofill?.hotkeyAccelerator() ?? ''
      return accel ? [{ id: 'haxun-fill', label: '助手填写', accelerator: accel }] : []
    }
  })
  ipcMain.handle('settings:open-rest', () => {
    settingsWindow?.openTool('rest')
  })
  ipcMain.handle('settings:open-tool', (_event, view: string) => {
    const allowed = new Set([
      'rest',
      'backup',
      'haxun',
      'calendar',
      'food',
      'kinship',
      'mortgage',
      'decide'
    ])
    if (!allowed.has(view)) {
      return
    }
    settingsWindow?.openTool(
      view as
        | 'rest'
        | 'backup'
        | 'haxun'
        | 'calendar'
        | 'food'
        | 'kinship'
        | 'mortgage'
        | 'decide'
    )
  })

  ipcMain.handle('settings:fit-home', (_event, contentHeight: number) => {
    return settingsWindow?.fitHome(contentHeight) ?? { height: 0 }
  })

  if (process.platform === 'darwin') {
    app.dock?.hide()
  }

  setupWindow = new SetupWindowController(preloadPath)
  const settings = loadSettings()

  if (process.env.MYPOCKET_VERIFY === '1') {
    const cloudView = cloudConfig?.view()
    console.log(
      JSON.stringify({
        hasPassword: Boolean(settings.passwordHash),
        workMinutes: settings.workMinutes,
        dailyShutdown: settings.dailyShutdownEnabled,
        notes: notes?.startupCheck() ?? null,
        authenticator: authenticator?.startupCheck() ?? null,
        vault: vault?.startupCheck() ?? null,
        cloud: cloudView
          ? {
              hasServer: cloudView.serverUrl.length > 0,
              hasToken: cloudView.hasToken,
              hasBackupPassword: cloudView.hasBackupPassword,
              unreadable: Boolean(cloudConfig?.getLoadError())
            }
          : null
      })
    )
    app.exit(0)
    return
  }

  if (!hasPasswordConfigured(settings)) {
    await setupWindow.openAndWait()
    // setup:password 内会开 onboarding 并 startRuntime
    return
  }

  startRuntime(settings)
}

app.on('window-all-closed', () => {
  // 托盘常驻
})

app.on('before-quit', () => {
  quitting = true
  haxunAutofill?.stop()
  homeHotkeys?.dispose()
  devbox?.discard('quit')
  vault?.dispose()
  clipboardHistory?.dispose()
  engineHost?.stop()
  shutdownScheduler?.stop()
  overlays?.destroy()
  shutdownToast?.destroy()
  preRestToast?.destroy()
  tray?.destroy()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    settingsWindow?.open()
  }
})

void bootstrap().catch((error) => {
  console.error(error)
  dialog.showErrorBox('启动失败', String(error))
  app.quit()
})

void quitting
