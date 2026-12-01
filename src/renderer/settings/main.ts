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

function showHome(): void {
  homeView.hidden = false
  settingsView.hidden = true
  backupView.hidden = true
}

function showRestSettings(): void {
  homeView.hidden = true
  settingsView.hidden = false
  backupView.hidden = true
}

function showBackup(): void {
  homeView.hidden = true
  settingsView.hidden = true
  backupView.hidden = false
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
  const settings = await window.remind.getSettings()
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
    await window.remind.saveSettings({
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
  void window.remind.openRestSettings().then(() => {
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

document.getElementById('openNotes')?.addEventListener('click', () => {
  openInside('notes')
})

document.getElementById('openDevbox')?.addEventListener('click', () => {
  openInside('devbox')
})

document.getElementById('openClipboard')?.addEventListener('click', () => {
  openInside('clipboard')
})

async function refreshHome(): Promise<void> {
  const summary = await window.remind.pocketSummary()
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
  showCloudState(await window.remind.cloudGet())
}

document.getElementById('saveCloud')?.addEventListener('click', () => {
  void (async () => {
    cloudMessage.textContent = ''
    try {
      const view = await window.remind.cloudSave({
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
      await window.remind.cloudBackup()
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
      const result = await window.remind.cloudRestore()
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

void load()
void loadCloud()
void refreshHome()
window.setInterval(() => {
  void refreshHome()
}, 1000)
