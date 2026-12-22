(function () {
  const listeners = new Map()

  function invoke(ns, method, args) {
    return fetch('/ipc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ns: ns, method: method, args: args || [] })
    }).then(function (response) {
      return response.json()
    }).then(function (payload) {
      if (!payload || payload.ok === false && payload.error) {
        throw new Error(payload.error || '宿主调用失败')
      }
      return payload.result
    })
  }

  function emit(channel, data) {
    const list = listeners.get(channel) || []
    list.forEach(function (handler) { handler(data) })
  }

  function on(channel, handler) {
    const list = listeners.get(channel) || []
    list.push(handler)
    listeners.set(channel, list)
    if (channel === 'overlay:state') {
      invoke('pocket', 'overlayState', []).then(function (snapshot) { handler(snapshot) }).catch(function () {})
    }
    return function () {
      listeners.set(channel, (listeners.get(channel) || []).filter(function (item) { return item !== handler }))
    }
  }

  setInterval(function () {
    if ((listeners.get('overlay:state') || []).length) {
      invoke('pocket', 'overlayState', []).then(function (snapshot) { emit('overlay:state', snapshot) }).catch(function () {})
    }
  }, 500)

  try {
    const source = new EventSource('/events')
    source.onmessage = function (event) {
      try {
        const payload = JSON.parse(event.data)
        const channel = payload.channel
        const list = listeners.get(channel) || []
        list.forEach(function (handler) { handler(payload.data) })
      } catch (_error) {
        // 忽略坏事件，页面继续用现有界面
      }
    }
  } catch (_error) {
    // 没有事件通道时，首页仍可主动拉取
  }

  function pocketCall(method) {
    return function () {
      return invoke('pocket', method, Array.prototype.slice.call(arguments))
    }
  }

  window.pocket = {
    openAuthenticator: pocketCall('openAuthenticator'),
    openVault: pocketCall('openVault'),
    openNotes: pocketCall('openNotes'),
    openClipboard: pocketCall('openClipboard'),
    openDevbox: pocketCall('openDevbox'),
    haxunState: pocketCall('haxunState'),
    haxunRefresh: pocketCall('haxunRefresh'),
    haxunSave: pocketCall('haxunSave'),
    haxunForget: pocketCall('haxunForget'),
    haxunEnabled: pocketCall('haxunEnabled'),
    haxunSetTotpAccount: pocketCall('haxunSetTotpAccount'),
    haxunSetHotkey: pocketCall('haxunSetHotkey'),
    haxunTriggerScan: pocketCall('haxunTriggerScan'),
    onShowHaxun: function (handler) { return on('settings:show-haxun', handler) },
    onShowBackup: function (handler) { return on('settings:show-backup', handler) },
    onShowFood: function (handler) { return on('settings:show-food', handler) },
    onShowKinship: function (handler) { return on('settings:show-kinship', handler) },
    onShowMortgage: function (handler) { return on('settings:show-mortgage', handler) },
    onShowDecide: function (handler) { return on('settings:show-decide', handler) },
    onShowCalendar: function (handler) { return on('settings:show-calendar', handler) },
    homeHotkeysGet: pocketCall('homeHotkeysGet'),
    homeHotkeysSave: pocketCall('homeHotkeysSave'),
    openRestSettings: pocketCall('openRestSettings'),
    openToolView: pocketCall('openToolView'),
    fitHomeWindow: pocketCall('fitHomeWindow'),
    pocketSummary: pocketCall('pocketSummary'),
    pocketExtendWork: pocketCall('pocketExtendWork'),
    homeWidgetsGet: pocketCall('homeWidgetsGet'),
    homeWidgetsSaveCountdowns: pocketCall('homeWidgetsSaveCountdowns'),
    homeWidgetsSaveCountdown: pocketCall('homeWidgetsSaveCountdown'),
    homeFeedGetPrefs: pocketCall('homeFeedGetPrefs'),
    homeFeedWeather: pocketCall('homeFeedWeather'),
    homeFeedSetWeatherCity: pocketCall('homeFeedSetWeatherCity'),
    homeFeedSaveHotPrefs: pocketCall('homeFeedSaveHotPrefs'),
    homeFeedHotList: pocketCall('homeFeedHotList'),
    homeFeedOpenLink: pocketCall('homeFeedOpenLink'),
    homeToolsGet: pocketCall('homeToolsGet'),
    homeToolsSave: pocketCall('homeToolsSave'),
    decideOptionsGet: pocketCall('decideOptionsGet'),
    decideOptionsSave: pocketCall('decideOptionsSave'),
    almanacGetDay: pocketCall('almanacGetDay'),
    timelessqHolidays: pocketCall('timelessqHolidays'),
    timelessqHistory: pocketCall('timelessqHistory'),
    timelessqNutrition: pocketCall('timelessqNutrition'),
    timelessqRecipe: pocketCall('timelessqRecipe'),
    cloudGet: pocketCall('cloudGet'),
    cloudSave: pocketCall('cloudSave'),
    cloudBackup: pocketCall('cloudBackup'),
    cloudRestore: pocketCall('cloudRestore'),
    getSettings: pocketCall('getSettings'),
    saveSettings: pocketCall('saveSettings'),
    setupPassword: pocketCall('setupPassword'),
    completeOnboarding: pocketCall('completeOnboarding'),
    continueWork: pocketCall('continueWork'),
    emergencySkip: pocketCall('emergencySkip'),
    extendWorkWithPassword: function (minutes, password) { return invoke('pocket', 'extendWorkWithPassword', [minutes, password]) },
    dismissPreRestToast: pocketCall('dismissPreRestToast'),
    setPreRestLayout: pocketCall('setPreRestLayout'),
    setShutdownLayout: pocketCall('setShutdownLayout'),
    cancelShutdown: function (password, scope) { return invoke('pocket', 'cancelShutdown', [password, scope]) },
    deferShutdown: function (password, minutes) { return invoke('pocket', 'deferShutdown', [password, minutes]) },
    dismissShutdownToast: pocketCall('dismissShutdownToast'),
    onOverlayState: function (handler) { return on('overlay:state', handler) },
    onShutdownState: function (handler) { return on('shutdown:state', handler) },
    onPreRestState: function (handler) { return on('prerest:state', handler) }
  }

  window.notes = {
    list: function (filter) { return invoke('notes', 'list', [filter]) },
    get: function (id) { return invoke('notes', 'get', [id]) },
    openLink: function (href) { return invoke('notes', 'openLink', [href]) },
    save: function (input) { return invoke('notes', 'save', [input]) },
    setPinned: function (id, pinned) { return invoke('notes', 'setPinned', [{ id: id, pinned: pinned }]) },
    setStatus: function (id, status) { return invoke('notes', 'setStatus', [{ id: id, status: status }]) },
    remove: function (id) { return invoke('notes', 'remove', [id]) },
    onChanged: function (handler) { return on('notes:changed', handler) }
  }

  window.clipboardHistory = {
    list: function () { return invoke('clipboardHistory', 'list', []) },
    copy: function (index) { return invoke('clipboardHistory', 'copy', [index]) },
    clear: function () { return invoke('clipboardHistory', 'clear', []) },
    onChanged: function (handler) { return on('clipboard:changed', handler) }
  }

  window.authenticator = {
    listAccounts: function () { return invoke('authenticator', 'listAccounts', []) },
    liveCodes: function () { return invoke('authenticator', 'liveCodes', []) },
    meta: function () { return invoke('authenticator', 'meta', []) },
    addAccount: function (input) { return invoke('authenticator', 'addAccount', [input]) },
    removeAccounts: function (ids) { return invoke('authenticator', 'removeAccounts', [ids]) },
    revealSecret: function (id) { return invoke('authenticator', 'revealSecret', [id]) },
    copyCode: function (id) { return invoke('authenticator', 'copyCode', [id]) },
    setDefault: function (id) { return invoke('authenticator', 'setDefault', [id]) },
    copySecret: function (id) { return invoke('authenticator', 'copySecret', [id]) },
    otpauthUri: function (id) { return invoke('authenticator', 'otpauthUri', [id]) },
    qrDataUrl: function (id) { return invoke('authenticator', 'qrDataUrl', [id]) },
    exportAccounts: function (ids) { return invoke('authenticator', 'exportAccounts', [ids]) },
    scanAllScreens: function () { return invoke('authenticator', 'scanAllScreens', []) },
    startRegionScan: function () { return invoke('authenticator', 'startRegionScan', []) },
    submitRegionScan: function (region) { return invoke('authenticator', 'submitRegionScan', [region]) },
    pickImageScan: function () { return invoke('authenticator', 'pickImageScan', []) },
    showItemInFolder: function (filePath) { return invoke('authenticator', 'showItemInFolder', [filePath]) },
    onOpenAddScan: function (handler) { return on('ui:open-add-scan', handler) },
    onChanged: function (handler) { return on('authenticator:changed', handler) },
    onRegionScanDone: function (handler) { return on('ui:scan-region-done', handler) }
  }

  window.vault = {
    status: function () { return invoke('vault', 'status', []) },
    unlock: function (password) { return invoke('vault', 'unlock', [password]) },
    lock: function () { return invoke('vault', 'lock', []) },
    saveEntry: function (input) { return invoke('vault', 'saveEntry', [input]) },
    saveGroup: function (input) { return invoke('vault', 'saveGroup', [input]) },
    groups: function () { return invoke('vault', 'groups', []) },
    createGroup: function (name) { return invoke('vault', 'createGroup', [name]) },
    removeGroup: function (id) { return invoke('vault', 'removeGroup', [id]) },
    removeEntry: function (id) { return invoke('vault', 'removeEntry', [id]) },
    copyField: function (id, field) { return invoke('vault', 'copyField', [{ id: id, field: field }]) },
    openUrl: function (id) { return invoke('vault', 'openUrl', [id]) },
    generatePassword: function (length, includeSymbols) { return invoke('vault', 'generatePassword', [{ length: length, includeSymbols: includeSymbols }]) },
    exportBackup: function () { return invoke('vault', 'exportBackup', []) },
    importBackup: function () { return invoke('vault', 'importBackup', []) },
    setIdleMinutes: function (minutes) { return invoke('vault', 'setIdleMinutes', [minutes]) },
    setRequireUnlockPassword: function (required) { return invoke('vault', 'setRequireUnlockPassword', [required]) },
    acknowledgeWarning: function () { return invoke('vault', 'acknowledgeWarning', []) },
    abandon: function () { return invoke('vault', 'abandon', []) },
    showItemInFolder: function (filePath) { return invoke('vault', 'showItemInFolder', [filePath]) },
    onState: function (handler) { return on('vault:state', handler) }
  }

  window.devbox = {
    get: function () { return invoke('devbox', 'get', []) },
    patch: function (patch) { return invoke('devbox', 'patch', [patch]) },
    clearField: function (field) { return invoke('devbox', 'clearField', [field]) },
    undo: function () { return invoke('devbox', 'undo', []) },
    clearAll: function () { return invoke('devbox', 'clearAll', []) },
    savePrefs: function (prefs) { return invoke('devbox', 'savePrefs', [prefs]) },
    openFile: function (encoding) { return invoke('devbox', 'openFile', [encoding]) },
    md5: function (text) { return invoke('devbox', 'md5', [text]) },
    bcryptHash: function (password) { return invoke('devbox', 'bcryptHash', [password]) },
    bcryptVerify: function (password, hash) { return invoke('devbox', 'bcryptVerify', [password, hash]) },
    cipher: function (algorithm, direction, text, key) { return invoke('devbox', 'cipher', [algorithm, direction, text, key]) },
    onState: function (handler) { return on('devbox:state', handler) }
  }
})()
