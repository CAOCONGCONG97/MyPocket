import {
  HAXUN_DEFAULT_HOTKEY,
  acceleratorFromKeyboardEvent,
  formatHotkeyLabel,
  phaseLabel
} from '../../shared/haxun-autofill'
import {
  buildMonthGrid,
  formatClockDate,
  formatClockTime,
  formatCountdownRemaining,
  toLunar,
  type CountdownConfig
} from '../../shared/home-widgets'
const form = document.getElementById('form') as HTMLFormElement
const modeFixed = document.getElementById('modeFixed') as HTMLInputElement
const modeCumulative = document.getElementById('modeCumulative') as HTMLInputElement
const workMinutes = document.getElementById('workMinutes') as HTMLInputElement
const workLabel = document.getElementById('workLabel') as HTMLElement
const restMinutes = document.getElementById('restMinutes') as HTMLInputElement
const preRestWarnMinutes = document.getElementById('preRestWarnMinutes') as HTMLInputElement
const restEnabled = document.getElementById('restEnabled') as HTMLInputElement
const restFields = document.getElementById('restFields') as HTMLElement
const password = document.getElementById('password') as HTMLInputElement
const passwordConfirm = document.getElementById('passwordConfirm') as HTMLInputElement
const autoStart = document.getElementById('autoStart') as HTMLInputElement
const dailyShutdownEnabled = document.getElementById('dailyShutdownEnabled') as HTMLInputElement
const shutdownFields = document.getElementById('shutdownFields') as HTMLElement
const shutdownHour = document.getElementById('shutdownHour') as HTMLInputElement
const shutdownMinute = document.getElementById('shutdownMinute') as HTMLInputElement
const shutdownWarnMinutes = document.getElementById('shutdownWarnMinutes') as HTMLInputElement
const errorEl = document.getElementById('error') as HTMLElement
const okEl = document.getElementById('ok') as HTMLElement
const homeView = document.getElementById('homeView') as HTMLElement
const settingsView = document.getElementById('settingsView') as HTMLElement
const backupView = document.getElementById('backupView') as HTMLElement
const haxunView = document.getElementById('haxunView') as HTMLElement

type HomePane = 'home' | 'rest' | 'backup' | 'haxun'

function showPane(pane: HomePane): void {
  homeView.hidden = pane !== 'home'
  settingsView.hidden = pane !== 'rest'
  backupView.hidden = pane !== 'backup'
  haxunView.hidden = pane !== 'haxun'
}

function showHome(): void {
  showPane('home')
}

function showRestSettings(): void {
  showPane('rest')
}

function showBackup(): void {
  showPane('backup')
}

function showHaxun(): void {
  showPane('haxun')
  void loadHaxun()
}

function selectedTriggerMode(): 'fixed' | 'cumulative' {
  return modeCumulative.checked ? 'cumulative' : 'fixed'
}

function syncWorkLabel(): void {
  workLabel.textContent =
    selectedTriggerMode() === 'cumulative' ? '累计阈值（分钟）' : '工作间隔（分钟）'
}

function syncShutdownFields(): void {
  shutdownFields.classList.toggle('is-disabled', !dailyShutdownEnabled.checked)
}

function syncRestFields(): void {
  restFields.classList.toggle('is-disabled', !restEnabled.checked)
}

function parseTimeParts(value: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) {
    return { hour: 23, minute: 30 }
  }
  return { hour: Number(match[1]), minute: Number(match[2]) }
}

function formatShutdownTime(): string {
  const hour = Math.min(23, Math.max(0, Math.floor(Number(shutdownHour.value) || 0)))
  const minute = Math.min(59, Math.max(0, Math.floor(Number(shutdownMinute.value) || 0)))
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

async function load(): Promise<void> {
  const settings = await window.pocket.getSettings()
  modeFixed.checked = settings.triggerMode !== 'cumulative'
  modeCumulative.checked = settings.triggerMode === 'cumulative'
  workMinutes.value = String(settings.workMinutes)
  restMinutes.value = String(settings.restMinutes)
  preRestWarnMinutes.value = String(settings.preRestWarnMinutes)
  restEnabled.checked = settings.restEnabled !== false
  autoStart.checked = settings.autoStart
  dailyShutdownEnabled.checked = settings.dailyShutdownEnabled
  const parts = parseTimeParts(settings.shutdownTime)
  shutdownHour.value = String(parts.hour)
  shutdownMinute.value = String(parts.minute)
  shutdownWarnMinutes.value = String(settings.shutdownWarnMinutes)
  syncWorkLabel()
  syncShutdownFields()
  syncRestFields()
}

modeFixed.addEventListener('change', syncWorkLabel)
modeCumulative.addEventListener('change', syncWorkLabel)
dailyShutdownEnabled.addEventListener('change', syncShutdownFields)
restEnabled.addEventListener('change', syncRestFields)

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  errorEl.textContent = ''
  okEl.textContent = ''
  try {
    await window.pocket.saveSettings({
      triggerMode: selectedTriggerMode(),
      workMinutes: Number(workMinutes.value),
      restMinutes: Number(restMinutes.value),
      preRestWarnMinutes: Number(preRestWarnMinutes.value),
      restEnabled: restEnabled.checked,
      autoStart: autoStart.checked,
      dailyShutdownEnabled: dailyShutdownEnabled.checked,
      shutdownTime: formatShutdownTime(),
      shutdownWarnMinutes: Number(shutdownWarnMinutes.value),
      password: password.value,
      passwordConfirm: passwordConfirm.value
    })
    password.value = ''
    passwordConfirm.value = ''
    okEl.textContent = '已保存'
  } catch (error) {
    errorEl.textContent = error instanceof Error ? error.message : String(error)
  }
})

document.getElementById('openRestSettings')?.addEventListener('click', () => {
  showRestSettings()
})

document.getElementById('backHome')?.addEventListener('click', () => {
  showHome()
})

document.getElementById('popRest')?.addEventListener('click', () => {
  void window.pocket.openRestSettings().then(() => {
    showHome()
  })
})

if (new URLSearchParams(window.location.search).get('view') === 'rest') {
  document.getElementById('restBar')?.setAttribute('hidden', '')
  showRestSettings()
}

document.getElementById('openBackup')?.addEventListener('click', () => {
  showBackup()
})

document.getElementById('backHomeFromBackup')?.addEventListener('click', () => {
  showHome()
})

function openInside(page: string): void {
  window.location.href = new URL(`../${page}/index.html?embed=1`, window.location.href).href
}

document.getElementById('openAuthenticator')?.addEventListener('click', () => {
  openInside('authenticator')
})

document.getElementById('openVault')?.addEventListener('click', () => {
  openInside('vault')
})

document.getElementById('openHaxun')?.addEventListener('click', () => {
  showHaxun()
})

document.getElementById('backHomeFromHaxun')?.addEventListener('click', () => {
  showHome()
})

document.getElementById('openNotes')?.addEventListener('click', () => {
  openInside('notes')
})

document.getElementById('openDevbox')?.addEventListener('click', () => {
  openInside('devbox')
})

document.getElementById('openClipboard')?.addEventListener('click', () => {
  openInside('clipboard')
})

const homeClockTime = document.getElementById('homeClockTime') as HTMLElement
const homeClockDate = document.getElementById('homeClockDate') as HTMLElement
const countdownTitle = document.getElementById('countdownTitle') as HTMLElement
const countdownValue = document.getElementById('countdownValue') as HTMLElement
const calendarDay = document.getElementById('calendarDay') as HTMLElement
const calendarMonthLabel = document.getElementById('calendarMonthLabel') as HTMLElement
const calendarLunar = document.getElementById('calendarLunar') as HTMLElement
const calendarGrid = document.getElementById('calendarGrid') as HTMLElement
const countdownDialog = document.getElementById('countdownDialog') as HTMLDialogElement
const countdownTitleInput = document.getElementById('countdownTitleInput') as HTMLInputElement
const countdownTargetInput = document.getElementById('countdownTargetInput') as HTMLInputElement

let countdownConfig: CountdownConfig = {
  title: '距离下班还有',
  targetIso: ''
}

function renderCalendar(now = new Date()): void {
  calendarDay.textContent = String(now.getDate())
  calendarMonthLabel.textContent = `${now.getMonth() + 1}月`
  calendarLunar.textContent = toLunar(now)?.label ?? '农历'
  const { cells } = buildMonthGrid(now)
  calendarGrid.innerHTML = ''
  for (const cell of cells) {
    const span = document.createElement('span')
    span.textContent = String(cell.day)
    if (cell.inMonth) span.classList.add('in-month')
    if (cell.isToday) span.classList.add('is-today')
    calendarGrid.appendChild(span)
  }
}

function renderHomeClock(now = new Date()): void {
  homeClockTime.textContent = formatClockTime(now)
  homeClockDate.textContent = formatClockDate(now)
  countdownTitle.textContent = countdownConfig.title
  countdownValue.textContent = formatCountdownRemaining(countdownConfig.targetIso, now)
  renderCalendar(now)
}

async function loadHomeWidgets(): Promise<void> {
  const state = await window.pocket.homeWidgetsGet()
  countdownConfig = state.countdown
  renderHomeClock()
}

async function refreshHome(): Promise<void> {
  const summary = await window.pocket.pocketSummary()
  const restStatus = document.getElementById('restStatus')
  const vaultStatus = document.getElementById('vaultStatus')
  if (restStatus) {
    restStatus.textContent = summary.restLabel
  }
  if (vaultStatus) {
    vaultStatus.textContent = summary.vaultUnlocked ? '密码库已解锁' : '密码库已锁定'
  }
}

const cloudServer = document.getElementById('cloudServer') as HTMLInputElement
const cloudToken = document.getElementById('cloudToken') as HTMLInputElement
const cloudBackupPassword = document.getElementById('cloudBackupPassword') as HTMLInputElement
const cloudState = document.getElementById('cloudState') as HTMLElement
const cloudMessage = document.getElementById('cloudMessage') as HTMLElement

function showCloudState(view: { serverUrl: string; hasToken: boolean; hasBackupPassword: boolean }): void {
  cloudServer.value = view.serverUrl
  cloudState.textContent = `令牌${view.hasToken ? '已保存' : '未设置'} · 备份密码${view.hasBackupPassword ? '已保存' : '未设置'}`
}

async function loadCloud(): Promise<void> {
  showCloudState(await window.pocket.cloudGet())
}

document.getElementById('saveCloud')?.addEventListener('click', () => {
  void (async () => {
    cloudMessage.textContent = ''
    try {
      const view = await window.pocket.cloudSave({
        serverUrl: cloudServer.value,
        accessToken: cloudToken.value,
        backupPassword: cloudBackupPassword.value
      })
      cloudToken.value = ''
      cloudBackupPassword.value = ''
      showCloudState(view)
      cloudMessage.className = 'ok'
      cloudMessage.textContent = '连接已保存'
    } catch (error) {
      cloudMessage.className = 'error'
      cloudMessage.textContent = error instanceof Error ? error.message : '保存失败'
    }
  })()
})

document.getElementById('backupNow')?.addEventListener('click', () => {
  void (async () => {
    cloudMessage.textContent = ''
    try {
      await window.pocket.cloudBackup()
      cloudMessage.className = 'ok'
      cloudMessage.textContent = '已上传加密备份'
    } catch (error) {
      cloudMessage.className = 'error'
      cloudMessage.textContent = error instanceof Error ? error.message : '备份失败'
    }
  })()
})

document.getElementById('restoreCloud')?.addEventListener('click', () => {
  void (async () => {
    cloudMessage.textContent = ''
    try {
      const result = await window.pocket.cloudRestore()
      if (result.cancelled) {
        return
      }
      cloudMessage.className = 'ok'
      cloudMessage.textContent = '已从云端恢复。备份里没有的类别仍留在本机。'
      await load()
    } catch (error) {
      cloudMessage.className = 'error'
      cloudMessage.textContent = error instanceof Error ? error.message : '恢复失败'
    }
  })()
})

const haxunEnabled = document.getElementById('haxunEnabled') as HTMLInputElement
const haxunHotkey = document.getElementById('haxunHotkey') as HTMLInputElement
const haxunTotpAccount = document.getElementById('haxunTotpAccount') as HTMLSelectElement
const haxunAccount = document.getElementById('haxunAccount') as HTMLInputElement
const haxunPassword = document.getElementById('haxunPassword') as HTMLInputElement
const haxunPasswordConfirm = document.getElementById('haxunPasswordConfirm') as HTMLInputElement
const haxunState = document.getElementById('haxunState') as HTMLElement
const haxunMessage = document.getElementById('haxunMessage') as HTMLElement

let haxunHotkeyAccelerator = HAXUN_DEFAULT_HOTKEY
let haxunHotkeyCapturing = false

function showHotkeyLabel(accelerator: string): void {
  haxunHotkeyAccelerator = accelerator || HAXUN_DEFAULT_HOTKEY
  haxunHotkey.value = formatHotkeyLabel(haxunHotkeyAccelerator)
}

function renderHaxunState(state: {
  phase: Parameters<typeof phaseLabel>[0]
  enabled: boolean
  saved: boolean
  hotkey: string
  scanning: boolean
}): void {
  haxunState.textContent = phaseLabel(state.phase, state.enabled, state.saved, {
    scanning: state.scanning,
    hotkey: state.hotkey
  })
}

async function fillTotpAccountOptions(selectedId: string): Promise<void> {
  const accounts = await window.authenticator.listAccounts()
  haxunTotpAccount.innerHTML = ''
  const auto = document.createElement('option')
  auto.value = ''
  auto.textContent = '默认账号（或唯一账号）'
  haxunTotpAccount.appendChild(auto)
  for (const account of accounts) {
    const option = document.createElement('option')
    option.value = account.id
    const label = [account.issuer, account.label].filter((part) => part.trim()).join(' ') || '未命名账号'
    option.textContent = account.isDefault ? `${label}（默认）` : label
    haxunTotpAccount.appendChild(option)
  }
  haxunTotpAccount.value = accounts.some((account) => account.id === selectedId) ? selectedId : ''
}

async function loadHaxun(): Promise<void> {
  const state = await window.pocket.haxunRefresh()
  haxunEnabled.checked = state.enabled
  if (!haxunHotkeyCapturing) {
    showHotkeyLabel(state.hotkey || HAXUN_DEFAULT_HOTKEY)
  }
  await fillTotpAccountOptions(state.totpAccountId)
  if (document.activeElement !== haxunAccount) {
    haxunAccount.value = state.account
  }
  renderHaxunState(state)
}

function showHaxunError(error: unknown): void {
  haxunMessage.className = 'error'
  haxunMessage.textContent = error instanceof Error ? error.message : '没有完成'
}

haxunEnabled.addEventListener('change', () => {
  void (async () => {
    haxunMessage.textContent = ''
    try {
      const state = await window.pocket.haxunEnabled(haxunEnabled.checked)
      renderHaxunState(state)
    } catch (error) {
      haxunEnabled.checked = !haxunEnabled.checked
      showHaxunError(error)
    }
  })()
})

haxunHotkey.addEventListener('focus', () => {
  haxunHotkeyCapturing = true
  haxunHotkey.value = '请按下新的组合键…'
  haxunMessage.className = 'hint'
  haxunMessage.textContent = '正在录制快捷键，按 Esc 取消'
})

haxunHotkey.addEventListener('blur', () => {
  if (!haxunHotkeyCapturing) {
    return
  }
  haxunHotkeyCapturing = false
  showHotkeyLabel(haxunHotkeyAccelerator)
})

haxunHotkey.addEventListener('keydown', (event) => {
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'Escape') {
    haxunHotkeyCapturing = false
    showHotkeyLabel(haxunHotkeyAccelerator)
    haxunHotkey.blur()
    haxunMessage.textContent = ''
    return
  }
  const accelerator = acceleratorFromKeyboardEvent(event)
  if (!accelerator) {
    return
  }
  haxunHotkeyCapturing = false
  void (async () => {
    haxunMessage.textContent = ''
    try {
      const state = await window.pocket.haxunSetHotkey(accelerator)
      showHotkeyLabel(state.hotkey)
      renderHaxunState(state)
      haxunMessage.className = 'ok'
      haxunMessage.textContent = `快捷键已设为 ${state.hotkeyLabel}`
      haxunHotkey.blur()
    } catch (error) {
      showHotkeyLabel(haxunHotkeyAccelerator)
      showHaxunError(error)
      haxunHotkey.blur()
    }
  })()
})

haxunTotpAccount.addEventListener('change', () => {
  void (async () => {
    haxunMessage.textContent = ''
    try {
      const state = await window.pocket.haxunSetTotpAccount(haxunTotpAccount.value)
      renderHaxunState(state)
    } catch (error) {
      showHaxunError(error)
    }
  })()
})

document.getElementById('saveHaxun')?.addEventListener('click', () => {
  void (async () => {
    haxunMessage.textContent = ''
    try {
      const state = await window.pocket.haxunSave({
        account: haxunAccount.value,
        password: haxunPassword.value,
        confirm: haxunPasswordConfirm.value
      })
      haxunPassword.value = ''
      haxunPasswordConfirm.value = ''
      haxunEnabled.checked = state.enabled
      showHotkeyLabel(state.hotkey)
      renderHaxunState(state)
      haxunMessage.className = 'ok'
      haxunMessage.textContent = `已保存。按 ${state.hotkeyLabel} 开始限时填写`
    } catch (error) {
      showHaxunError(error)
    }
  })()
})

document.getElementById('forgetHaxun')?.addEventListener('click', () => {
  if (!window.confirm('删除保存在凭据管理器里的公司邮箱和账号密码？')) {
    return
  }
  void (async () => {
    haxunMessage.textContent = ''
    try {
      const state = await window.pocket.haxunForget()
      haxunAccount.value = ''
      haxunPassword.value = ''
      haxunPasswordConfirm.value = ''
      haxunEnabled.checked = state.enabled
      renderHaxunState(state)
      haxunMessage.className = 'ok'
      haxunMessage.textContent = '已删除'
    } catch (error) {
      showHaxunError(error)
    }
  })()
})

window.pocket.onShowHaxun(() => {
  showHaxun()
})

document.getElementById('countdownCard')?.addEventListener('click', () => {
  countdownTitleInput.value = countdownConfig.title
  countdownTargetInput.value = countdownConfig.targetIso
  countdownDialog.showModal()
})

document.getElementById('countdownCancel')?.addEventListener('click', () => {
  countdownDialog.close()
})

document.getElementById('countdownForm')?.addEventListener('submit', (event) => {
  event.preventDefault()
  void (async () => {
    const state = await window.pocket.homeWidgetsSaveCountdown({
      title: countdownTitleInput.value,
      targetIso: countdownTargetInput.value
    })
    countdownConfig = state.countdown
    renderHomeClock()
    countdownDialog.close()
  })()
})

void load()
void loadCloud()
void loadHomeWidgets()
void refreshHome()
window.setInterval(() => {
  renderHomeClock()
  void refreshHome()
  if (!haxunView.hidden) {
    void window.pocket.haxunState().then((state) => {
      renderHaxunState(state)
    })
  }
}, 1000)
