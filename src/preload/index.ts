import { contextBridge, ipcRenderer } from 'electron'
import type { AppSettings, CancelShutdownScope, EngineSnapshot } from '../core/types'
import type { AccountPublic, AddAccountInput, TotpLiveCode } from '../shared/authenticator-types'
import type { NoteFilter, NoteInput, NoteRecord, NoteStatus } from '../shared/notes'
import type { FillPhase } from '../shared/haxun-autofill'
import type { VaultCopyField, VaultEntry, VaultEntryInput, VaultGroup, VaultGroupInput, VaultStatus } from '../shared/vault-types'

export type PublicSettings = Omit<AppSettings, 'passwordHash'> & {
  hasPassword: boolean
}

const authenticatorApi = {
  listAccounts: (): Promise<AccountPublic[]> => ipcRenderer.invoke('accounts:list'),
  liveCodes: (): Promise<TotpLiveCode[]> => ipcRenderer.invoke('accounts:codes'),
  meta: (): Promise<{ encryptionAvailable: boolean; storagePath: string; count: number; loadError: string | null }> =>
    ipcRenderer.invoke('accounts:meta'),
  addAccount: (input: AddAccountInput): Promise<AccountPublic> => ipcRenderer.invoke('accounts:add', input),
  removeAccounts: (ids: string[]): Promise<{ removed: number; cancelled?: boolean }> =>
    ipcRenderer.invoke('accounts:remove', ids),
  revealSecret: (id: string): Promise<{ secret?: string; cancelled?: boolean }> =>
    ipcRenderer.invoke('accounts:reveal-secret', id),
  copyCode: (id: string): Promise<{ ok: boolean; code: string }> => ipcRenderer.invoke('accounts:copy-code', id),
  setDefault: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('accounts:set-default', id),
  copySecret: (id: string): Promise<{ ok?: boolean; cancelled?: boolean }> =>
    ipcRenderer.invoke('accounts:copy-secret', id),
  otpauthUri: (id: string): Promise<string> => ipcRenderer.invoke('accounts:otpauth', id),
  qrDataUrl: (id: string): Promise<{ uri: string; dataUrl: string }> =>
    ipcRenderer.invoke('accounts:qr-data-url', id),
  exportAccounts: (
    ids: string[] | null
  ): Promise<{ ok?: boolean; cancelled?: boolean; path?: string; count?: number }> =>
    ipcRenderer.invoke('accounts:export', ids),
  scanAllScreens: (): Promise<{
    ok: boolean
    hits?: Array<{ uri: string; displayId: string; displayLabel: string }>
  }> => ipcRenderer.invoke('scan:all-screens'),
  startRegionScan: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('scan:start-region'),
  submitRegionScan: (
    region: { x: number; y: number; width: number; height: number } | null
  ): Promise<{ ok: boolean; uri?: string; message?: string }> =>
    ipcRenderer.invoke('scan:region-result', region),
  pickImageScan: (): Promise<{ ok: boolean; uri?: string; message?: string }> =>
    ipcRenderer.invoke('scan:image-file'),
  showItemInFolder: (filePath: string): Promise<void> => ipcRenderer.invoke('shell:show-item', filePath),
  onOpenAddScan: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('ui:open-add-scan', listener)
    return () => ipcRenderer.removeListener('ui:open-add-scan', listener)
  },
  onChanged: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('authenticator:changed', listener)
    return () => ipcRenderer.removeListener('authenticator:changed', listener)
  },
  onRegionScanDone: (
    handler: (payload: { ok: boolean; uri?: string; message?: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { ok: boolean; uri?: string; message?: string }
    ): void => handler(payload)
    ipcRenderer.on('ui:scan-region-done', listener)
    return () => ipcRenderer.removeListener('ui:scan-region-done', listener)
  }
}

const vaultApi = {
  status: (): Promise<VaultStatus> => ipcRenderer.invoke('vault:status'),
  unlock: (
    password: string
  ): Promise<{ ok: boolean; message?: string; needsSetup?: boolean; status?: VaultStatus }> =>
    ipcRenderer.invoke('vault:unlock', password),
  lock: (): Promise<VaultStatus> => ipcRenderer.invoke('vault:lock'),
  saveEntry: (input: VaultEntryInput): Promise<{ entry: VaultEntry; status: VaultStatus }> =>
    ipcRenderer.invoke('vault:save', input),
  saveGroup: (input: VaultGroupInput): Promise<{ group: VaultGroup; status: VaultStatus }> =>
    ipcRenderer.invoke('vault:save-group', input),
  groups: (): Promise<{ unlocked: boolean; groups: Array<{ id: string; name: string }> }> =>
    ipcRenderer.invoke('vault:groups'),
  createGroup: (
    name: string
  ): Promise<{ unlocked: boolean; groups: Array<{ id: string; name: string }>; group: { id: string; name: string } }> =>
    ipcRenderer.invoke('vault:create-group', name),
  removeGroup: (
    id: string
  ): Promise<{ ok: boolean; cancelled?: boolean; message?: string; detached?: number; status?: VaultStatus }> =>
    ipcRenderer.invoke('vault:remove-group', id),
  removeEntry: (
    id: string
  ): Promise<{ ok: boolean; cancelled?: boolean; message?: string; status?: VaultStatus }> =>
    ipcRenderer.invoke('vault:remove', id),
  copyField: (id: string, field: VaultCopyField): Promise<{ ok: boolean; clipboardClears?: boolean }> =>
    ipcRenderer.invoke('vault:copy', { id, field }),
  openUrl: (id: string): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke('vault:open-url', id),
  generatePassword: (length: number, includeSymbols: boolean): Promise<{ password: string }> =>
    ipcRenderer.invoke('vault:generate-password', { length, includeSymbols }),
  exportBackup: (): Promise<{
    ok: boolean
    cancelled?: boolean
    message?: string
    path?: string
    count?: number
    status?: VaultStatus
  }> => ipcRenderer.invoke('vault:export'),
  importBackup: (): Promise<{
    ok: boolean
    cancelled?: boolean
    message?: string
    added?: number
    updated?: number
    groupsAdded?: number
    groupsUpdated?: number
    status?: VaultStatus
  }> => ipcRenderer.invoke('vault:import'),
  setIdleMinutes: (minutes: number): Promise<{ idleLockMinutes: number; status: VaultStatus }> =>
    ipcRenderer.invoke('vault:idle', minutes),
  setRequireUnlockPassword: (
    required: boolean
  ): Promise<{ ok: boolean; message?: string; prefs?: { requireUnlockPassword: boolean }; status?: VaultStatus }> =>
    ipcRenderer.invoke('vault:setRequireUnlockPassword', required),
  acknowledgeWarning: (): Promise<VaultStatus> => ipcRenderer.invoke('vault:ack-warning'),
  abandon: (): Promise<{ ok: boolean; cancelled?: boolean; status?: VaultStatus }> =>
    ipcRenderer.invoke('vault:abandon'),
  showItemInFolder: (filePath: string): Promise<void> => ipcRenderer.invoke('vault:show-item', filePath),
  onState: (handler: (status: VaultStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: VaultStatus): void => handler(status)
    ipcRenderer.on('vault:state', listener)
    return () => ipcRenderer.removeListener('vault:state', listener)
  }
}

type PublicClip = { kind: 'text'; preview: string } | { kind: 'image'; thumb: string }

const clipboardHistoryApi = {
  list: (): Promise<{ items: PublicClip[] }> => ipcRenderer.invoke('clipboard:list'),
  copy: (index: number): Promise<{ ok: boolean; message?: string; items?: PublicClip[] }> =>
    ipcRenderer.invoke('clipboard:copy', index),
  clear: (): Promise<{ ok: boolean; cancelled?: boolean; items: PublicClip[] }> => ipcRenderer.invoke('clipboard:clear'),
  onChanged: (handler: (payload: { items: PublicClip[] }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { items: PublicClip[] }): void => handler(payload)
    ipcRenderer.on('clipboard:changed', listener)
    return () => ipcRenderer.removeListener('clipboard:changed', listener)
  }
}

const notesApi = {
  list: (filter: NoteFilter): Promise<{ notes: NoteRecord[]; loadError: string | null }> =>
    ipcRenderer.invoke('notes:list', filter),
  get: (id: string): Promise<NoteRecord | null> => ipcRenderer.invoke('notes:get', id),
  openLink: (href: string): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke('notes:open-link', href),
  save: (
    input: NoteInput
  ): Promise<{ note: NoteRecord; notes: NoteRecord[]; loadError: string | null }> =>
    ipcRenderer.invoke('notes:save', input),
  setPinned: (id: string, pinned: boolean): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('notes:pin', { id, pinned }),
  setStatus: (id: string, status: NoteStatus): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('notes:status', { id, status }),
  remove: (
    id: string
  ): Promise<{ ok: boolean; cancelled?: boolean; message?: string; notes: NoteRecord[]; loadError: string | null }> =>
    ipcRenderer.invoke('notes:remove', id),
  onChanged: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('notes:changed', listener)
    return () => ipcRenderer.removeListener('notes:changed', listener)
  }
}

const api = {
  openAuthenticator: (): Promise<void> => ipcRenderer.invoke('authenticator:open'),
  openVault: (): Promise<void> => ipcRenderer.invoke('vault:open'),
  openNotes: (): Promise<void> => ipcRenderer.invoke('notes:open'),
  openClipboard: (): Promise<void> => ipcRenderer.invoke('clipboard:open'),
  openDevbox: (): Promise<void> => ipcRenderer.invoke('devbox:open'),
  haxunState: (): Promise<{
    enabled: boolean
    saved: boolean
    account: string
    phase: FillPhase
    totpAccountId: string
    hotkey: string
    hotkeyLabel: string
    scanning: boolean
    vaultLocked: boolean
    scanRemainingMs: number
  }> => ipcRenderer.invoke('haxun:state'),
  haxunRefresh: (): Promise<{
    enabled: boolean
    saved: boolean
    account: string
    phase: FillPhase
    totpAccountId: string
    hotkey: string
    hotkeyLabel: string
    scanning: boolean
    vaultLocked: boolean
    scanRemainingMs: number
  }> => ipcRenderer.invoke('haxun:refresh'),
  haxunSave: (input: {
    account: string
    password: string
    confirm: string
  }): Promise<{
    enabled: boolean
    saved: boolean
    account: string
    phase: FillPhase
    totpAccountId: string
    hotkey: string
    hotkeyLabel: string
    scanning: boolean
    vaultLocked: boolean
    scanRemainingMs: number
  }> => ipcRenderer.invoke('haxun:save', input),
  haxunForget: (): Promise<{
    enabled: boolean
    saved: boolean
    account: string
    phase: FillPhase
    totpAccountId: string
    hotkey: string
    hotkeyLabel: string
    scanning: boolean
    vaultLocked: boolean
    scanRemainingMs: number
  }> => ipcRenderer.invoke('haxun:forget'),
  haxunEnabled: (
    enabled: boolean
  ): Promise<{
    enabled: boolean
    saved: boolean
    account: string
    phase: FillPhase
    totpAccountId: string
    hotkey: string
    hotkeyLabel: string
    scanning: boolean
    vaultLocked: boolean
    scanRemainingMs: number
  }> => ipcRenderer.invoke('haxun:enabled', enabled),
  haxunSetTotpAccount: (
    accountId: string
  ): Promise<{
    enabled: boolean
    saved: boolean
    account: string
    phase: FillPhase
    totpAccountId: string
    hotkey: string
    hotkeyLabel: string
    scanning: boolean
    vaultLocked: boolean
    scanRemainingMs: number
  }> => ipcRenderer.invoke('haxun:setTotpAccount', accountId),
  haxunSetHotkey: (
    hotkey: string
  ): Promise<{
    enabled: boolean
    saved: boolean
    account: string
    phase: FillPhase
    totpAccountId: string
    hotkey: string
    hotkeyLabel: string
    scanning: boolean
    vaultLocked: boolean
    scanRemainingMs: number
  }> => ipcRenderer.invoke('haxun:setHotkey', hotkey),
  haxunTriggerScan: (): Promise<{
    enabled: boolean
    saved: boolean
    account: string
    phase: FillPhase
    totpAccountId: string
    hotkey: string
    hotkeyLabel: string
    scanning: boolean
    vaultLocked: boolean
    scanRemainingMs: number
  }> => ipcRenderer.invoke('haxun:triggerScan'),
  onShowHaxun: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('settings:show-haxun', listener)
    return () => ipcRenderer.removeListener('settings:show-haxun', listener)
  },
  onShowBackup: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('settings:show-backup', listener)
    return () => ipcRenderer.removeListener('settings:show-backup', listener)
  },
  onShowFood: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('settings:show-food', listener)
    return () => ipcRenderer.removeListener('settings:show-food', listener)
  },
  onShowKinship: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('settings:show-kinship', listener)
    return () => ipcRenderer.removeListener('settings:show-kinship', listener)
  },
  onShowMortgage: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('settings:show-mortgage', listener)
    return () => ipcRenderer.removeListener('settings:show-mortgage', listener)
  },
  onShowDecide: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('settings:show-decide', listener)
    return () => ipcRenderer.removeListener('settings:show-decide', listener)
  },
  onShowCalendar: (handler: () => void): (() => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('settings:show-calendar', listener)
    return () => ipcRenderer.removeListener('settings:show-calendar', listener)
  },
  homeHotkeysGet: (): Promise<{
    hotkeys: Record<string, string>
    labels: Record<string, string>
    conflicts: Array<{ accelerator: string; owners: string[] }>
  }> => ipcRenderer.invoke('homeHotkeys:get'),
  homeHotkeysSave: (
    hotkeys: Record<string, string>
  ): Promise<{
    hotkeys: Record<string, string>
    labels: Record<string, string>
    conflicts: Array<{ accelerator: string; owners: string[] }>
  }> => ipcRenderer.invoke('homeHotkeys:save', hotkeys),
  openRestSettings: (): Promise<void> => ipcRenderer.invoke('settings:open-rest'),
  openToolView: (
    view: 'rest' | 'backup' | 'haxun' | 'calendar' | 'food' | 'kinship' | 'mortgage' | 'decide'
  ): Promise<void> => ipcRenderer.invoke('settings:open-tool', view),
  fitHomeWindow: (contentHeight: number): Promise<{ height: number }> =>
    ipcRenderer.invoke('settings:fit-home', contentHeight),
  pocketSummary: (): Promise<{
    restLabel: string
    vaultUnlocked: boolean
    restEnabled: boolean
    phase: string | null
    workRemainingMs: number | null
    restRemainingMs: number | null
  }> => ipcRenderer.invoke('pocket:summary'),
  pocketExtendWork: (minutes: number): Promise<{ ok: boolean; message?: string }> =>
    ipcRenderer.invoke('pocket:extendWork', minutes),
  homeWidgetsGet: (): Promise<{
    countdowns: Array<{
      id: string
      kind: 'offwork' | 'anniversary' | 'countdown'
      title: string
      dailyTime?: string
      anniversaryDate?: string
      targetIso?: string
    }>
  }> => ipcRenderer.invoke('homeWidgets:get'),
  homeWidgetsSaveCountdowns: (
    items: Array<{
      id?: string
      kind?: 'offwork' | 'anniversary' | 'countdown' | string
      title: string
      dailyTime?: string
      anniversaryDate?: string
      targetIso?: string
    }>
  ): Promise<{
    countdowns: Array<{
      id: string
      kind: 'offwork' | 'anniversary' | 'countdown'
      title: string
      dailyTime?: string
      anniversaryDate?: string
      targetIso?: string
    }>
  }> => ipcRenderer.invoke('homeWidgets:saveCountdowns', items),
  homeWidgetsSaveCountdown: (input: {
    title: string
    targetIso: string
  }): Promise<{
    countdowns: Array<{
      id: string
      kind: 'offwork' | 'anniversary' | 'countdown'
      title: string
      dailyTime?: string
      anniversaryDate?: string
      targetIso?: string
    }>
  }> => ipcRenderer.invoke('homeWidgets:saveCountdown', input),
  homeFeedGetPrefs: (): Promise<{
    weatherCity: string
    hotSources: Array<{ id: string; enabled: boolean }>
    activeHotSource: string
  }> => ipcRenderer.invoke('homeFeed:getPrefs'),
  homeFeedWeather: (): Promise<{
    ok: boolean
    data?: {
      city: string
      query: string
      temp: number
      text: string
      high: number
      low: number
      days: Array<{ date: string; weekday: string; text: string; high: number; low: number }>
      updatedAt: number
    }
    message?: string
    meta: {
      source: string
      provider: string
      fetchedAt: number
      fromCache: boolean
      stale: boolean
      error?: string
    }
  }> => ipcRenderer.invoke('homeFeed:weather'),
  homeFeedSetWeatherCity: (
    city: string
  ): Promise<{
    prefs: {
      weatherCity: string
      hotSources: Array<{ id: string; enabled: boolean }>
      activeHotSource: string
    }
    weather: {
      ok: boolean
      data?: {
        city: string
        query: string
        temp: number
        text: string
        high: number
        low: number
        days: Array<{ date: string; weekday: string; text: string; high: number; low: number }>
        updatedAt: number
      }
      message?: string
      meta: {
        source: string
        provider: string
        fetchedAt: number
        fromCache: boolean
        stale: boolean
        error?: string
      }
    }
  }> => ipcRenderer.invoke('homeFeed:setWeatherCity', city),
  homeFeedSaveHotPrefs: (input: {
    hotSources?: Array<{ id: string; enabled: boolean }>
    activeHotSource?: string
  }): Promise<{
    weatherCity: string
    hotSources: Array<{ id: string; enabled: boolean }>
    activeHotSource: string
  }> => ipcRenderer.invoke('homeFeed:saveHotPrefs', input),
  homeFeedHotList: (
    source?: string
  ): Promise<{
    ok: boolean
    source: string
    items: Array<{ rank: number; title: string; url: string; heat?: string }>
    message?: string
    meta: {
      source: string
      provider: string
      fetchedAt: number
      fromCache: boolean
      stale: boolean
      error?: string
    }
  }> => ipcRenderer.invoke('homeFeed:hotList', source),
  homeFeedOpenLink: (href: string): Promise<{ ok: boolean; message?: string }> =>
    ipcRenderer.invoke('homeFeed:openLink', href),
  homeToolsGet: (): Promise<{
    tools: Array<{ id: string; pinned: boolean; hidden: boolean }>
  } | null> => ipcRenderer.invoke('homeTools:get'),
  homeToolsSave: (
    tools: Array<{ id: string; pinned: boolean; hidden: boolean }>
  ): Promise<{ tools: Array<{ id: string; pinned: boolean; hidden: boolean }> }> =>
    ipcRenderer.invoke('homeTools:save', tools),
  decideOptionsGet: (): Promise<{ options: string[] }> => ipcRenderer.invoke('decide:get'),
  decideOptionsSave: (options: string[]): Promise<{ options: string[] }> =>
    ipcRenderer.invoke('decide:save', options),
  almanacGetDay: (
    dateKey: string,
    options?: { force?: boolean }
  ): Promise<{
    ok: boolean
    dateKey: string
    remote: {
      dateKey: string
      yi: string[]
      ji: string[]
      chong?: string
      sha?: string
      pengzu?: string
      shenwei?: string
      source: string
      provider: string
      fetchedAt: number
    } | null
    fromCache: boolean
    message?: string
  }> => ipcRenderer.invoke('almanac:getDay', dateKey, options),
  timelessqHolidays: (
    year: number
  ): Promise<{
    ok: boolean
    marks: Record<string, { name: string; kind: 'rest' | 'work' }>
    fromCache: boolean
    message?: string
  }> => ipcRenderer.invoke('timelessq:holidays', year),
  timelessqHistory: (
    dateKey: string
  ): Promise<{
    ok: boolean
    items: Array<{ date: string; year: number; type: string; title: string }>
    fromCache: boolean
    message?: string
  }> => ipcRenderer.invoke('timelessq:history', dateKey),
  timelessqNutrition: (input: {
    keyword: string
    page?: number
  }): Promise<{
    ok: boolean
    page: {
      count: number
      totalPages: number
      pageSize: number
      currentPage: number
      items: Array<{
        id: string
        name: string
        energyKcal: number | null
        proteinG: number | null
        fatG: number | null
        carbohydrateG: number | null
        fiberG: number | null
        summary: string
      }>
    }
    fromCache: boolean
    message?: string
  }> => ipcRenderer.invoke('timelessq:nutrition', input),
  timelessqRecipe: (input: {
    keyword: string
    page?: number
  }): Promise<{
    ok: boolean
    page: {
      count: number
      totalPages: number
      pageSize: number
      currentPage: number
      items: Array<{
        id: string
        name: string
        description: string
        taste: string
        method: string
        duration: number | null
        difficulty: number | null
        ingredients: string[]
        steps: string[]
      }>
    }
    fromCache: boolean
    message?: string
  }> => ipcRenderer.invoke('timelessq:recipe', input),
  cloudGet: (): Promise<{ serverUrl: string; hasToken: boolean; hasBackupPassword: boolean }> =>
    ipcRenderer.invoke('cloud:get'),
  cloudSave: (input: {
    serverUrl: string
    accessToken: string
    backupPassword: string
  }): Promise<{ serverUrl: string; hasToken: boolean; hasBackupPassword: boolean }> =>
    ipcRenderer.invoke('cloud:save', input),
  cloudBackup: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('cloud:backup'),
  cloudRestore: (): Promise<{ ok: boolean; cancelled?: boolean }> => ipcRenderer.invoke('cloud:restore'),
  getSettings: (): Promise<PublicSettings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Partial<AppSettings> & { password?: string; passwordConfirm?: string }): Promise<PublicSettings> =>
    ipcRenderer.invoke('settings:save', patch),
  setupPassword: (password: string, passwordConfirm: string): Promise<{ ok: boolean; message?: string }> =>
    ipcRenderer.invoke('setup:password', { password, passwordConfirm }),
  completeOnboarding: (patch?: Partial<AppSettings>): Promise<PublicSettings> =>
    ipcRenderer.invoke('onboarding:complete', patch),
  continueWork: (): Promise<void> => ipcRenderer.invoke('rest:continue'),
  emergencySkip: (password: string): Promise<{ ok: boolean; message?: string }> =>
    ipcRenderer.invoke('rest:emergency', password),
  extendWorkWithPassword: (
    minutes: number,
    password: string
  ): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke('rest:extend', { minutes, password }),
  dismissPreRestToast: (): Promise<void> => ipcRenderer.invoke('prerest:dismiss'),
  setPreRestLayout: (layout: 'main' | 'extend'): Promise<void> =>
    ipcRenderer.invoke('prerest:layout', layout),
  setShutdownLayout: (layout: 'main' | 'form'): Promise<void> =>
    ipcRenderer.invoke('shutdown:layout', layout),
  cancelShutdown: (
    password: string,
    scope: CancelShutdownScope
  ): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke('shutdown:cancel', { password, scope }),
  deferShutdown: (
    password: string,
    minutes: number
  ): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke('shutdown:defer', { password, minutes }),
  dismissShutdownToast: (): Promise<void> => ipcRenderer.invoke('shutdown:dismiss-toast'),
  onOverlayState: (handler: (snapshot: EngineSnapshot) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: EngineSnapshot): void => handler(snapshot)
    ipcRenderer.on('overlay:state', listener)
    return () => ipcRenderer.removeListener('overlay:state', listener)
  },
  onShutdownState: (
    handler: (payload: { shutdownAtLabel: string; remainingMs: number; deferred?: boolean }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { shutdownAtLabel: string; remainingMs: number; deferred?: boolean }
    ): void => handler(payload)
    ipcRenderer.on('shutdown:state', listener)
    return () => ipcRenderer.removeListener('shutdown:state', listener)
  },
  onPreRestState: (handler: (payload: { remainingMs: number }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { remainingMs: number }): void =>
      handler(payload)
    ipcRenderer.on('prerest:state', listener)
    return () => ipcRenderer.removeListener('prerest:state', listener)
  }
}

const devboxApi = {
  get: (): Promise<{ drafts: import('../shared/devbox/session').DevboxDrafts; prefs: import('../shared/devbox/session').DevboxPrefs }> =>
    ipcRenderer.invoke('devbox:get'),
  patch: (patch: Partial<import('../shared/devbox/session').DevboxDrafts>) => ipcRenderer.invoke('devbox:patch', patch),
  clearField: (field: keyof import('../shared/devbox/session').DevboxDrafts) => ipcRenderer.invoke('devbox:clear-field', field),
  undo: () => ipcRenderer.invoke('devbox:undo'),
  clearAll: () => ipcRenderer.invoke('devbox:clear-all'),
  savePrefs: (prefs: import('../shared/devbox/session').DevboxPrefs) => ipcRenderer.invoke('devbox:prefs', prefs),
  openFile: (encoding: 'utf8' | 'latin1') => ipcRenderer.invoke('devbox:open-file', encoding),
  md5: (text: string): Promise<string> => ipcRenderer.invoke('devbox:md5', text),
  bcryptHash: (password: string): Promise<string> => ipcRenderer.invoke('devbox:bcrypt-hash', password),
  bcryptVerify: (password: string, hash: string): Promise<boolean> => ipcRenderer.invoke('devbox:bcrypt-verify', password, hash),
  cipher: (algorithm: 'aes' | 'des', direction: 'encrypt' | 'decrypt', text: string, key: string) =>
    ipcRenderer.invoke('devbox:cipher', { algorithm, direction, text, key }),
  onState: (handler: (payload: { drafts: import('../shared/devbox/session').DevboxDrafts; prefs: import('../shared/devbox/session').DevboxPrefs }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { drafts: import('../shared/devbox/session').DevboxDrafts; prefs: import('../shared/devbox/session').DevboxPrefs }): void =>
      handler(payload)
    ipcRenderer.on('devbox:state', listener)
    return () => ipcRenderer.removeListener('devbox:state', listener)
  }
}

contextBridge.exposeInMainWorld('pocket', api)
contextBridge.exposeInMainWorld('devbox', devboxApi)
contextBridge.exposeInMainWorld('authenticator', authenticatorApi)
contextBridge.exposeInMainWorld('vault', vaultApi)
contextBridge.exposeInMainWorld('notes', notesApi)
contextBridge.exposeInMainWorld('clipboardHistory', clipboardHistoryApi)

export type PocketApi = typeof api
export type AuthenticatorApi = typeof authenticatorApi
export type VaultApi = typeof vaultApi
export type NotesApi = typeof notesApi
export type ClipboardHistoryApi = typeof clipboardHistoryApi

declare global {
  interface Window {
    pocket: PocketApi
    authenticator: AuthenticatorApi
    vault: VaultApi
    notes: NotesApi
    clipboardHistory: ClipboardHistoryApi
  }
}
