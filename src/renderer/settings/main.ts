import {
  HAXUN_DEFAULT_HOTKEY,
  acceleratorFromKeyboardEvent,
  formatHotkeyLabel,
  phaseLabel
} from '../../shared/haxun-autofill'
import {
  COUNTDOWN_KIND_LABEL,
  DEFAULT_COUNTDOWN_TITLE,
  DEFAULT_OFFWORK_TIME,
  HOME_COUNTDOWN_VISIBLE,
  MAX_COUNTDOWNS,
  buildMonthGrid,
  createCountdownId,
  defaultCountdownTarget,
  formatClockDate,
  formatClockTime,
  formatCountdownItem,
  normalizeDailyTime,
  shiftMonth,
  visibleCountdownsForHome,
  toLocalDateInputValue,
  toLunar,
  type CountdownItem,
  type CountdownKind
} from '../../shared/home-widgets'
import {
  HOT_SOURCE_DEFS,
  normalizeHomeFeedPrefs,
  type HomeFeedPrefs,
  type HotSourceId,
  type HotSourcePref,
  type WeatherSnapshot
} from '../../shared/home-feed'
import {
  normalizeHomeToolsState,
  type HomeToolPref,
  type HomeToolsState
} from '../../shared/home-tools'
import { weatherIconHtml } from '../../shared/weather-icons'
import { renderWeatherCityList, renderWeatherDetail } from './weather-detail'
import { marksForDateKey } from '../../shared/home-next-action'
import { buildAlmanacDayDetail } from '../../shared/chinese-calendar'
import {
  formatHistoryYear,
  historyTypeLabel,
  type DayHolidayMark,
  type FoodNutritionItem,
  type FoodRecipeItem,
  type HistoryEventItem
} from '../../shared/timelessq'
import {
  KINSHIP_CHIPS,
  appendKinshipToken,
  calculateKinship,
  popKinshipToken,
  type KinshipSex
} from '../../shared/kinship'
import {
  calculateMortgage,
  formatYuan,
  normalizeMortgageInput,
  type MortgageMethod
} from '../../shared/mortgage'
import type { HomeToolId } from '../../shared/home-tools'
import {
  DEFAULT_DECIDE_OPTIONS,
  normalizeDecideOptions,
  pickDecideIndex,
  wheelConicGradient,
  wheelLabelLayout,
  wheelSpinDelta,
  wheelTargetRotation
} from '../../shared/decide'
import { formatOnlineFeedMeta, type FeedMetaView } from './controllers/feed'
import { applyHomeToolsLayout, renderToolsManageList } from './controllers/home-tools'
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
const calendarView = document.getElementById('calendarView') as HTMLElement
const foodView = document.getElementById('foodView') as HTMLElement
const kinshipView = document.getElementById('kinshipView') as HTMLElement
const mortgageView = document.getElementById('mortgageView') as HTMLElement
const decideView = document.getElementById('decideView') as HTMLElement

type HomePane = 'home' | 'rest' | 'backup' | 'haxun' | 'calendar' | 'food' | 'kinship' | 'mortgage' | 'decide'

function showPane(pane: HomePane): void {
  homeView.hidden = pane !== 'home'
  settingsView.hidden = pane !== 'rest'
  backupView.hidden = pane !== 'backup'
  haxunView.hidden = pane !== 'haxun'
  calendarView.hidden = pane !== 'calendar'
  foodView.hidden = pane !== 'food'
  kinshipView.hidden = pane !== 'kinship'
  mortgageView.hidden = pane !== 'mortgage'
  decideView.hidden = pane !== 'decide'
}

function measureHomeContentHeight(): number {
  if (homeView.hidden) {
    return 0
  }
  const page = document.querySelector('main.page')
  const bottom = Math.max(
    homeView.getBoundingClientRect().bottom,
    page ? page.getBoundingClientRect().bottom : 0,
    document.documentElement.scrollHeight
  )
  return Math.ceil(bottom + 8)
}

async function requestFitHomeWindow(): Promise<void> {
  const contentHeight = measureHomeContentHeight()
  if (contentHeight <= 0) {
    return
  }
  await window.pocket.fitHomeWindow(contentHeight)
}

const toolViewParam = new URLSearchParams(window.location.search).get('view')
const isToolPopup = Boolean(
  toolViewParam &&
    ['rest', 'backup', 'haxun', 'calendar', 'food', 'kinship', 'mortgage', 'decide'].includes(
      toolViewParam
    )
)

function leaveToolOrHome(): void {
  if (isToolPopup) {
    window.close()
    return
  }
  showHome()
}

function showHome(): void {
  showPane('home')
  void requestFitHomeWindow()
}

function showRestSettings(): void {
  showPane('rest')
}

function openToolPopup(
  view: 'rest' | 'backup' | 'haxun' | 'calendar' | 'food' | 'kinship' | 'mortgage' | 'decide'
): void {
  void window.pocket.openToolView(view)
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

function hidePopWhenPopup(id: string): void {
  if (isToolPopup) {
    document.getElementById(id)?.setAttribute('hidden', '')
  }
}

document.getElementById('openRestSettings')?.addEventListener('click', () => {
  showRestSettings()
})

document.getElementById('backHome')?.addEventListener('click', () => {
  leaveToolOrHome()
})

document.getElementById('popRest')?.addEventListener('click', () => {
  void window.pocket.openRestSettings().then(() => {
    showHome()
  })
})

if (toolViewParam === 'rest') {
  hidePopWhenPopup('popRest')
  showRestSettings()
} else if (toolViewParam === 'backup') {
  hidePopWhenPopup('popBackup')
  showBackup()
} else if (toolViewParam === 'haxun') {
  hidePopWhenPopup('popHaxun')
  showHaxun()
} else if (toolViewParam === 'calendar') {
  hidePopWhenPopup('popCalendar')
  showCalendar()
} else if (toolViewParam === 'food') {
  hidePopWhenPopup('popFood')
  showFood()
} else if (toolViewParam === 'kinship') {
  hidePopWhenPopup('popKinship')
  showKinship()
} else if (toolViewParam === 'mortgage') {
  hidePopWhenPopup('popMortgage')
  showMortgage()
} else if (toolViewParam === 'decide') {
  hidePopWhenPopup('popDecide')
  showDecide()
}

document.getElementById('openBackup')?.addEventListener('click', () => {
  showBackup()
})

document.getElementById('backHomeFromBackup')?.addEventListener('click', () => {
  leaveToolOrHome()
})

document.getElementById('popBackup')?.addEventListener('click', () => {
  openToolPopup('backup')
  showHome()
})

function openInside(page: string, query: Record<string, string> = {}): void {
  const url = new URL(`../${page}/index.html?embed=1`, window.location.href)
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value)
  }
  window.location.href = url.href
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
  leaveToolOrHome()
})

document.getElementById('popHaxun')?.addEventListener('click', () => {
  openToolPopup('haxun')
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
const countdownMeta = document.getElementById('countdownMeta') as HTMLElement
const countdownSecondary = document.getElementById('countdownSecondary') as HTMLElement
const countdownHint = document.getElementById('countdownHint') as HTMLElement
const calendarDay = document.getElementById('calendarDay') as HTMLElement
const calendarMonthLabel = document.getElementById('calendarMonthLabel') as HTMLElement
const calendarLunar = document.getElementById('calendarLunar') as HTMLElement
const calendarGrid = document.getElementById('calendarGrid') as HTMLElement
const countdownDialog = document.getElementById('countdownDialog') as HTMLDialogElement
const countdownList = document.getElementById('countdownList') as HTMLElement
const countdownEditId = document.getElementById('countdownEditId') as HTMLInputElement
const countdownKindInput = document.getElementById('countdownKindInput') as HTMLSelectElement
const countdownTitleInput = document.getElementById('countdownTitleInput') as HTMLInputElement
const countdownDailyTimeInput = document.getElementById('countdownDailyTimeInput') as HTMLInputElement
const countdownAnniversaryInput = document.getElementById('countdownAnniversaryInput') as HTMLInputElement
const countdownTargetInput = document.getElementById('countdownTargetInput') as HTMLInputElement
const countdownOffworkField = document.getElementById('countdownOffworkField') as HTMLElement
const countdownAnniversaryField = document.getElementById('countdownAnniversaryField') as HTMLElement
const countdownTargetField = document.getElementById('countdownTargetField') as HTMLElement
const countdownSaveBtn = document.getElementById('countdownSaveBtn') as HTMLButtonElement
const calendarDetailToday = document.getElementById('calendarDetailToday') as HTMLElement
const calendarDetailTitle = document.getElementById('calendarDetailTitle') as HTMLElement
const calendarDetailGrid = document.getElementById('calendarDetailGrid') as HTMLElement
const calendarDetailSelected = document.getElementById('calendarDetailSelected') as HTMLElement
const almanacDetailSolar = document.getElementById('almanacDetailSolar') as HTMLElement
const almanacDetailDay = document.getElementById('almanacDetailDay') as HTMLElement
const almanacDetailLunar = document.getElementById('almanacDetailLunar') as HTMLElement
const almanacDetailGanzhi = document.getElementById('almanacDetailGanzhi') as HTMLElement
const almanacDetailMeta = document.getElementById('almanacDetailMeta') as HTMLElement
const almanacDetailZodiac = document.getElementById('almanacDetailZodiac') as HTMLElement
const almanacDetailConstellation = document.getElementById('almanacDetailConstellation') as HTMLElement
const almanacDetailTermTag = document.getElementById('almanacDetailTermTag') as HTMLElement
const almanacDetailTerm = document.getElementById('almanacDetailTerm') as HTMLElement
const almanacDetailYi = document.getElementById('almanacDetailYi') as HTMLElement
const almanacDetailJi = document.getElementById('almanacDetailJi') as HTMLElement
const almanacDetailExtra = document.getElementById('almanacDetailExtra') as HTMLElement
const almanacDetailNote = document.getElementById('almanacDetailNote') as HTMLElement
const almanacDetailHolidayTag = document.getElementById('almanacDetailHolidayTag') as HTMLElement
const almanacDetailHoliday = document.getElementById('almanacDetailHoliday') as HTMLElement
const almanacHistoryMeta = document.getElementById('almanacHistoryMeta') as HTMLElement
const almanacHistoryList = document.getElementById('almanacHistoryList') as HTMLElement
const almanacHistoryEmpty = document.getElementById('almanacHistoryEmpty') as HTMLElement
const foodKeyword = document.getElementById('foodKeyword') as HTMLInputElement
const foodStatus = document.getElementById('foodStatus') as HTMLElement
const foodResults = document.getElementById('foodResults') as HTMLElement
const foodPager = document.getElementById('foodPager') as HTMLElement
const foodPageLabel = document.getElementById('foodPageLabel') as HTMLElement
const foodTabNutrition = document.getElementById('foodTabNutrition') as HTMLButtonElement
const foodTabRecipe = document.getElementById('foodTabRecipe') as HTMLButtonElement
const foodDetail = document.getElementById('foodDetail') as HTMLElement
const foodDetailKicker = document.getElementById('foodDetailKicker') as HTMLElement
const foodDetailTitle = document.getElementById('foodDetailTitle') as HTMLElement
const foodDetailBody = document.getElementById('foodDetailBody') as HTMLElement
const foodPanelResults = document.querySelector('.food-panel-results') as HTMLElement
const asideHistoryList = document.getElementById('asideHistoryList') as HTMLElement
const asideHistoryMeta = document.getElementById('asideHistoryMeta') as HTMLElement
const asideHistoryEmpty = document.getElementById('asideHistoryEmpty') as HTMLElement
let almanacRemoteRequest = 0
let almanacHistoryRequest = 0
let asideHistoryRequest = 0
let holidayMarksByDate: Record<string, DayHolidayMark> = {}
const holidayMarksLoadedYears = new Set<number>()
let foodMode: 'nutrition' | 'recipe' = 'nutrition'
let foodPage = 1
let foodTotalPages = 1
let foodLastKeyword = ''
let foodNutritionItems: FoodNutritionItem[] = []
let foodRecipeItems: FoodRecipeItem[] = []
let foodSelectedId = ''
const weatherCard = document.getElementById('weatherCard') as HTMLButtonElement
const weatherCityEl = document.getElementById('weatherCity') as HTMLElement
const weatherTempEl = document.getElementById('weatherTemp') as HTMLElement
const weatherIconEl = document.getElementById('weatherIcon') as HTMLElement
const weatherTextEl = document.getElementById('weatherText') as HTMLElement
const weatherRangeEl = document.getElementById('weatherRange') as HTMLElement
const weatherDaysEl = document.getElementById('weatherDays') as HTMLElement
const weatherErrorEl = document.getElementById('weatherError') as HTMLElement
const weatherMetaEl = document.getElementById('weatherMeta') as HTMLElement
const weatherCityDialog = document.getElementById('weatherCityDialog') as HTMLDialogElement
const weatherCityInput = document.getElementById('weatherCityInput') as HTMLInputElement
const weatherCityError = document.getElementById('weatherCityError') as HTMLElement
const hotSection = document.getElementById('hotSection') as HTMLElement
const hotTabsEl = document.getElementById('hotTabs') as HTMLElement
const hotListEl = document.getElementById('hotList') as HTMLElement
const hotMetaEl = document.getElementById('hotMeta') as HTMLElement
const hotManageDialog = document.getElementById('hotManageDialog') as HTMLDialogElement
const hotManageList = document.getElementById('hotManageList') as HTMLElement
const homeToolsGrid = document.getElementById('homeToolsGrid') as HTMLElement
const toolsManageDialog = document.getElementById('toolsManageDialog') as HTMLDialogElement
const toolsManageList = document.getElementById('toolsManageList') as HTMLElement
const asideRest = document.getElementById('asideRest') as HTMLElement
const asideNotes = document.getElementById('asideNotes') as HTMLElement
const asideClipboard = document.getElementById('asideClipboard') as HTMLElement
const pinnedToolsGrid = document.getElementById('pinnedToolsGrid') as HTMLElement
const allToolsGrid = document.getElementById('allToolsGrid') as HTMLElement
const allToolsToggle = document.getElementById('allToolsToggle') as HTMLButtonElement
const toolsHotkeyError = document.getElementById('toolsHotkeyError') as HTMLElement

let countdowns: CountdownItem[] = []
let calendarCursor = new Date()
let feedPrefs: HomeFeedPrefs | null = null
let draftHotSources: HotSourcePref[] = []
let toolsState: HomeToolsState = normalizeHomeToolsState(null)
let draftTools: HomeToolPref[] = []
let draftHotkeys: Partial<Record<HomeToolId, string>> = {}
let selectedDateKey = ''
let lastWeatherData: WeatherSnapshot | null = null
const weatherSnapshots = new Map<string, WeatherSnapshot>()
let lastHotItems: Array<{ rank: number; title: string; url: string; heat?: string }> = []
let latestSummary: {
  restLabel: string
  restEnabled: boolean
  phase: string | null
  workRemainingMs: number | null
  restRemainingMs: number | null
} | null = null
let allToolsOpen = true

function currentCountdownKind(): CountdownKind {
  const value = countdownKindInput.value
  if (value === 'anniversary' || value === 'countdown' || value === 'offwork') {
    return value
  }
  return 'offwork'
}

function syncCountdownKindFields(kind = currentCountdownKind()): void {
  countdownOffworkField.hidden = kind !== 'offwork'
  countdownAnniversaryField.hidden = kind !== 'anniversary'
  countdownTargetField.hidden = kind !== 'countdown'
  countdownDailyTimeInput.required = kind === 'offwork'
  countdownAnniversaryInput.required = kind === 'anniversary'
  countdownTargetInput.required = kind === 'countdown'
  if (kind === 'offwork' && !countdownTitleInput.value.trim()) {
    countdownTitleInput.placeholder = '例如：距离下班还有'
  } else if (kind === 'anniversary') {
    countdownTitleInput.placeholder = '例如：在一起'
  } else {
    countdownTitleInput.placeholder = '例如：距离考试还有'
  }
}

function resetCountdownForm(now = new Date()): void {
  countdownEditId.value = ''
  countdownKindInput.value = 'offwork'
  countdownTitleInput.value = DEFAULT_COUNTDOWN_TITLE
  countdownDailyTimeInput.value = DEFAULT_OFFWORK_TIME
  countdownAnniversaryInput.value = toLocalDateInputValue(now)
  countdownTargetInput.value = defaultCountdownTarget(now)
  countdownSaveBtn.textContent = '添加'
  syncCountdownKindFields('offwork')
}

function fillCountdownForm(item: CountdownItem, now = new Date()): void {
  countdownEditId.value = item.id
  countdownKindInput.value = item.kind
  countdownTitleInput.value = item.title
  countdownDailyTimeInput.value = normalizeDailyTime(item.dailyTime ?? DEFAULT_OFFWORK_TIME)
  countdownAnniversaryInput.value = item.anniversaryDate ?? toLocalDateInputValue(now)
  countdownTargetInput.value = item.targetIso ?? defaultCountdownTarget(now)
  countdownSaveBtn.textContent = '保存'
  syncCountdownKindFields(item.kind)
  countdownTitleInput.focus()
}

function buildCountdownFromForm(): CountdownItem | null {
  const kind = currentCountdownKind()
  const title = countdownTitleInput.value.trim()
  if (!title) {
    return null
  }
  const id = countdownEditId.value.trim() || createCountdownId()
  if (kind === 'offwork') {
    return {
      id,
      kind,
      title,
      dailyTime: normalizeDailyTime(countdownDailyTimeInput.value || DEFAULT_OFFWORK_TIME)
    }
  }
  if (kind === 'anniversary') {
    const anniversaryDate = countdownAnniversaryInput.value.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(anniversaryDate)) {
      return null
    }
    return { id, kind, title, anniversaryDate }
  }
  const targetIso = countdownTargetInput.value.trim()
  if (!Number.isFinite(Date.parse(targetIso))) {
    return null
  }
  return { id, kind, title, targetIso }
}

function renderCountdownList(now = new Date()): void {
  countdownList.innerHTML = ''
  if (countdowns.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'hint'
    empty.textContent = '还没有条目，添加下班、纪念日或倒计时吧。'
    countdownList.appendChild(empty)
    return
  }
  for (const item of countdowns) {
    const display = formatCountdownItem(item, now)
    const row = document.createElement('div')
    row.className = 'countdown-item'
    const main = document.createElement('div')
    main.className = 'countdown-item-main'
    const title = document.createElement('div')
    title.className = 'countdown-item-title'
    const tag = document.createElement('span')
    tag.className = 'countdown-kind-tag'
    tag.textContent = COUNTDOWN_KIND_LABEL[item.kind]
    title.append(tag, document.createTextNode(item.title))
    const meta = document.createElement('div')
    meta.className = 'countdown-item-meta'
    meta.textContent = `${display.value} · ${display.meta}`
    main.append(title, meta)
    const actions = document.createElement('div')
    actions.className = 'countdown-item-actions'
    const editBtn = document.createElement('button')
    editBtn.type = 'button'
    editBtn.textContent = '编辑'
    editBtn.addEventListener('click', () => {
      fillCountdownForm(item, now)
    })
    const deleteBtn = document.createElement('button')
    deleteBtn.type = 'button'
    deleteBtn.className = 'danger'
    deleteBtn.textContent = '删除'
    deleteBtn.addEventListener('click', () => {
      void (async () => {
        const next = countdowns.filter((entry) => entry.id !== item.id)
        await persistCountdowns(next)
        resetCountdownForm()
      })()
    })
    actions.append(editBtn, deleteBtn)
    row.append(main, actions)
    countdownList.appendChild(row)
  }
}

function renderMiniCalendar(now = new Date()): void {
  calendarDay.textContent = String(now.getDate())
  calendarMonthLabel.textContent = `${now.getMonth() + 1}月`
  calendarLunar.textContent = toLunar(now)?.label ?? '农历'
  const { cells } = buildMonthGrid(now)
  const todayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`
  const hasRestToday = Boolean(
    latestSummary?.restEnabled &&
      ((latestSummary.phase === 'working' && Number(latestSummary.workRemainingMs) > 0) ||
        latestSummary.phase === 'resting')
  )
  calendarGrid.innerHTML = ''
  for (const cell of cells) {
    const span = document.createElement('span')
    span.textContent = String(cell.day)
    if (cell.inMonth) span.classList.add('in-month')
    if (cell.isToday) span.classList.add('is-today')
    if (cell.inMonth && cell.dateKey) {
      const marks = marksForDateKey(cell.dateKey, countdowns, {
        todayKey,
        hasRestToday
      })
      if (marks.count > 0) {
        span.classList.add('has-marks')
        if (marks.count > 1) span.classList.add('mark-multi')
        if (marks.count >= 2) span.classList.add('mark-count')
        span.title = `今日相关 ${marks.count} 项，点按管理`
        span.style.cursor = 'pointer'
        span.addEventListener('click', (event) => {
          event.stopPropagation()
          countdownDialog.showModal()
        })
      }
    }
    calendarGrid.appendChild(span)
  }
}

function describeSelectedDate(date: Date): string {
  const weekday = ['日', '一', '二', '三', '四', '五', '六'][date.getDay()]
  const lunar = toLunar(date)
  const solar = `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 星期${weekday}`
  return lunar ? `${solar} · ${lunar.label}` : solar
}

function parseDateKey(dateKey: string): Date | null {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d)
}

function formatYiJi(items: string[]): string {
  return items.length > 0 ? items.join('、') : '—'
}

function applyHolidayDetail(dateKey: string): void {
  const mark = holidayMarksByDate[dateKey]
  if (!mark) {
    almanacDetailHolidayTag.hidden = true
    almanacDetailHoliday.textContent = '—'
    return
  }
  almanacDetailHolidayTag.hidden = false
  almanacDetailHoliday.textContent = mark.kind === 'work' ? `${mark.name}·班` : `${mark.name}·休`
}

function fillHistoryList(
  listEl: HTMLElement,
  emptyEl: HTMLElement,
  items: HistoryEventItem[],
  limit: number
): void {
  listEl.innerHTML = ''
  const limited = items.slice(0, limit)
  for (const item of limited) {
    const li = document.createElement('li')
    const year = document.createElement('em')
    year.textContent = `${formatHistoryYear(item.year)} · ${historyTypeLabel(item.type)}`
    const title = document.createElement('span')
    title.textContent = item.title
    li.append(year, title)
    listEl.appendChild(li)
  }
  emptyEl.hidden = limited.length > 0
}

function renderHistoryItems(items: HistoryEventItem[]): void {
  fillHistoryList(almanacHistoryList, almanacHistoryEmpty, items, 12)
}

function todayDateKey(now = new Date()): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`
}

async function refreshAsideHistory(): Promise<void> {
  const requestId = ++asideHistoryRequest
  asideHistoryMeta.textContent = '加载中…'
  asideHistoryList.innerHTML = ''
  asideHistoryEmpty.hidden = true
  try {
    const view = await window.pocket.timelessqHistory(todayDateKey())
    if (requestId !== asideHistoryRequest) {
      return
    }
    if (!view.ok) {
      asideHistoryMeta.textContent = '暂不可用'
      asideHistoryEmpty.hidden = false
      asideHistoryEmpty.textContent = view.message
        ? `暂时无法获取（${view.message}）`
        : '暂时无法获取'
      return
    }
    fillHistoryList(asideHistoryList, asideHistoryEmpty, view.items, 5)
    const hint = view.fromCache ? '缓存' : '联网'
    asideHistoryMeta.textContent =
      view.items.length > 0 ? `${Math.min(view.items.length, 5)} 条 · ${hint}` : `暂无 · ${hint}`
    if (view.items.length === 0) {
      asideHistoryEmpty.textContent = '今天暂无收录'
      asideHistoryEmpty.hidden = false
    }
  } catch (error) {
    if (requestId !== asideHistoryRequest) {
      return
    }
    asideHistoryMeta.textContent = '暂不可用'
    asideHistoryEmpty.hidden = false
    asideHistoryEmpty.textContent = error instanceof Error ? error.message : '暂时无法获取'
  }
}

function loadAlmanacHistory(dateKey: string): void {
  const requestId = ++almanacHistoryRequest
  almanacHistoryMeta.textContent = '加载中…'
  almanacHistoryList.innerHTML = ''
  almanacHistoryEmpty.hidden = true
  void window.pocket.timelessqHistory(dateKey).then((view) => {
    if (requestId !== almanacHistoryRequest) {
      return
    }
    if (!view.ok) {
      almanacHistoryMeta.textContent = view.message ? `暂不可用（${view.message}）` : '暂不可用'
      almanacHistoryEmpty.hidden = false
      almanacHistoryEmpty.textContent = '历史上的今天暂时无法获取'
      return
    }
    renderHistoryItems(view.items)
    const hint = view.fromCache ? '缓存' : '联网'
    almanacHistoryMeta.textContent =
      view.items.length > 0
        ? `${view.items.length} 条 · ${hint}${view.message ? ` · ${view.message}` : ''}`
        : `暂无 · ${hint}`
    if (view.items.length === 0) {
      almanacHistoryEmpty.textContent = '这一天暂无收录'
      almanacHistoryEmpty.hidden = false
    }
  })
}

async function ensureHolidayMarks(years: number[]): Promise<void> {
  const needed = [...new Set(years)].filter((year) => !holidayMarksLoadedYears.has(year))
  if (needed.length === 0) {
    return
  }
  const views = await Promise.all(needed.map((year) => window.pocket.timelessqHolidays(year)))
  for (let i = 0; i < needed.length; i += 1) {
    const year = needed[i]!
    const view = views[i]!
    if (view.ok || Object.keys(view.marks).length > 0) {
      holidayMarksByDate = { ...holidayMarksByDate, ...view.marks }
      holidayMarksLoadedYears.add(year)
    }
  }
}

function renderAlmanacDetail(date: Date): void {
  const lunar = toLunar(date)
  const detail = buildAlmanacDayDetail(date, lunar?.label)
  almanacDetailSolar.textContent = `${detail.solarLabel} ${detail.weekdayLabel}`
  almanacDetailDay.textContent = String(detail.dayNumber)
  almanacDetailLunar.textContent = detail.lunarLabel
  almanacDetailGanzhi.textContent = detail.ganZhiLine
  almanacDetailMeta.textContent = `本年第${detail.weekOfYear}周 · 第${detail.dayOfYear}天`
  almanacDetailZodiac.textContent = detail.zodiac
  almanacDetailConstellation.textContent = detail.constellation
  if (detail.solarTerm) {
    almanacDetailTermTag.hidden = false
    almanacDetailTerm.textContent = detail.solarTerm
  } else {
    almanacDetailTermTag.hidden = true
    almanacDetailTerm.textContent = '—'
  }
  applyHolidayDetail(detail.dateKey)
  calendarDetailSelected.textContent = describeSelectedDate(date)
  loadAlmanacHistory(detail.dateKey)

  almanacDetailYi.textContent = '加载中…'
  almanacDetailJi.textContent = '加载中…'
  almanacDetailExtra.hidden = true
  almanacDetailExtra.textContent = ''
  almanacDetailNote.textContent = '宜忌来自联网黄历；失败时保留本地节气/农历/干支。'
  const requestId = ++almanacRemoteRequest
  const dateKey = detail.dateKey
  void window.pocket.almanacGetDay(dateKey).then((view) => {
    if (requestId !== almanacRemoteRequest) {
      return
    }
    if (!view.ok || !view.remote) {
      almanacDetailYi.textContent = '—'
      almanacDetailJi.textContent = '—'
      almanacDetailNote.textContent = view.message
        ? `宜忌暂不可用（${view.message}），已显示本地节气/农历/干支。`
        : '宜忌暂不可用，已显示本地节气/农历/干支。'
      return
    }
    almanacDetailYi.textContent = formatYiJi(view.remote.yi)
    almanacDetailJi.textContent = formatYiJi(view.remote.ji)
    const extras = [
      view.remote.chong,
      view.remote.sha ? `煞：${view.remote.sha}` : '',
      view.remote.pengzu ? `彭祖：${view.remote.pengzu}` : ''
    ].filter(Boolean)
    if (extras.length > 0) {
      almanacDetailExtra.hidden = false
      almanacDetailExtra.textContent = extras.join(' · ')
    }
    const cacheHint = view.fromCache ? '缓存' : '联网'
    almanacDetailNote.textContent = `宜忌来源 ${view.remote.source}（${cacheHint}）`
  })
}

function paintAlmanacGrid(now: Date): void {
  const { cells } = buildMonthGrid(calendarCursor, { includeLunar: true, today: now })
  calendarDetailGrid.innerHTML = ''
  for (const cell of cells) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'almanac-cell'
    if (cell.inMonth) button.classList.add('in-month')
    if (cell.isToday) button.classList.add('is-today')
    if (cell.isSolarTerm) button.classList.add('is-term')
    if (cell.dateKey) {
      const parsed = parseDateKey(cell.dateKey)
      const weekday = parsed?.getDay()
      if (weekday === 0 || weekday === 6) button.classList.add('is-weekend')
      const holiday = holidayMarksByDate[cell.dateKey]
      if (holiday) {
        button.classList.add(holiday.kind === 'work' ? 'is-holiday-work' : 'is-holiday-rest')
        const badge = document.createElement('span')
        badge.className = `almanac-badge ${holiday.kind === 'work' ? 'is-work' : 'is-rest'}`
        badge.textContent = holiday.kind === 'work' ? '班' : '休'
        badge.title = holiday.name
        button.appendChild(badge)
      }
    }
    if (cell.dateKey && cell.dateKey === selectedDateKey) button.classList.add('is-selected')
    const day = document.createElement('span')
    day.className = 'day'
    day.textContent = String(cell.day)
    const lunar = document.createElement('span')
    lunar.className = 'lunar'
    lunar.textContent = cell.subText ?? cell.lunarText ?? ''
    button.append(day, lunar)
    button.addEventListener('click', () => {
      if (!cell.dateKey) return
      selectedDateKey = cell.dateKey
      renderAlmanac()
    })
    calendarDetailGrid.appendChild(button)
  }
}

function renderAlmanac(): void {
  const now = new Date()
  if (!selectedDateKey) {
    selectedDateKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`
  }
  const selectedDate = parseDateKey(selectedDateKey) ?? now
  calendarDetailToday.textContent = `今天 ${describeSelectedDate(now)}`
  calendarDetailTitle.textContent = `${calendarCursor.getFullYear()}年${calendarCursor.getMonth() + 1}月`
  renderAlmanacDetail(selectedDate)
  paintAlmanacGrid(now)
  const year = calendarCursor.getFullYear()
  const month = calendarCursor.getMonth()
  const years = [year]
  if (month === 0) years.push(year - 1)
  if (month === 11) years.push(year + 1)
  void ensureHolidayMarks(years).then(() => {
    applyHolidayDetail(selectedDateKey)
    paintAlmanacGrid(now)
  })
}

function showCalendar(): void {
  const now = new Date()
  calendarCursor = new Date(now.getFullYear(), now.getMonth(), 1)
  selectedDateKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`
  renderAlmanac()
  showPane('calendar')
}

function clearFoodDetail(): void {
  foodSelectedId = ''
  foodDetail.hidden = true
  foodPanelResults?.classList.remove('has-detail')
  foodDetailTitle.textContent = '—'
  foodDetailBody.innerHTML = ''
}

function showNutritionDetail(item: FoodNutritionItem): void {
  foodSelectedId = item.id
  foodDetail.hidden = false
  foodPanelResults?.classList.add('has-detail')
  foodDetailKicker.textContent = '营养详情 · 每 100g'
  foodDetailTitle.textContent = item.name
  foodDetailBody.innerHTML = ''
  const summary = document.createElement('p')
  summary.textContent = item.summary
  foodDetailBody.appendChild(summary)
  const grid = document.createElement('div')
  grid.className = 'food-nutri-grid'
  const chips: Array<[string, string]> = [
    ['能量', item.energyKcal == null ? '—' : `${item.energyKcal} kcal`],
    ['蛋白', item.proteinG == null ? '—' : `${item.proteinG} g`],
    ['脂肪', item.fatG == null ? '—' : `${item.fatG} g`],
    ['碳水', item.carbohydrateG == null ? '—' : `${item.carbohydrateG} g`],
    ['纤维', item.fiberG == null ? '—' : `${item.fiberG} g`]
  ]
  for (const [label, value] of chips) {
    const chip = document.createElement('div')
    chip.className = 'food-nutri-chip'
    chip.textContent = `${label} ${value}`
    grid.appendChild(chip)
  }
  foodDetailBody.appendChild(grid)
}

function showRecipeDetail(item: FoodRecipeItem): void {
  foodSelectedId = item.id
  foodDetail.hidden = false
  foodPanelResults?.classList.add('has-detail')
  foodDetailKicker.textContent = '菜谱详情'
  foodDetailTitle.textContent = item.name
  foodDetailBody.innerHTML = ''
  const desc = document.createElement('p')
  desc.textContent = item.description || '暂无简介'
  const meta = document.createElement('p')
  meta.className = 'food-meta'
  meta.textContent = [
    `口味 ${item.taste}`,
    `做法 ${item.method}`,
    item.duration == null ? null : `${item.duration} 分钟`,
    item.difficulty == null ? null : `难度 ${item.difficulty}`
  ]
    .filter(Boolean)
    .join(' · ')
  foodDetailBody.append(desc, meta)
  if (item.ingredients.length > 0) {
    const heading = document.createElement('strong')
    heading.textContent = '用料'
    const list = document.createElement('ul')
    for (const ing of item.ingredients) {
      const li = document.createElement('li')
      li.textContent = ing
      list.appendChild(li)
    }
    foodDetailBody.append(heading, list)
  }
  if (item.steps.length > 0) {
    const heading = document.createElement('strong')
    heading.textContent = '步骤'
    const steps = document.createElement('ol')
    for (const step of item.steps) {
      const li = document.createElement('li')
      li.textContent = step
      steps.appendChild(li)
    }
    foodDetailBody.append(heading, steps)
  }
}

function setFoodTab(mode: 'nutrition' | 'recipe'): void {
  foodMode = mode
  foodTabNutrition.classList.toggle('is-active', mode === 'nutrition')
  foodTabRecipe.classList.toggle('is-active', mode === 'recipe')
  foodKeyword.placeholder = mode === 'nutrition' ? '例如：鸡蛋、牛奶' : '例如：番茄炒蛋、红烧肉'
  foodResults.classList.toggle('is-recipe', mode === 'recipe')
  clearFoodDetail()
}

function renderNutritionCards(items: FoodNutritionItem[]): void {
  foodNutritionItems = items
  foodResults.innerHTML = ''
  foodResults.classList.remove('is-recipe')
  for (const item of items) {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'food-card'
    if (item.id === foodSelectedId) card.classList.add('is-active')
    const title = document.createElement('strong')
    title.textContent = item.name
    const grid = document.createElement('div')
    grid.className = 'food-nutri-grid'
    const bits: Array<[string, string | null]> = [
      ['能量', item.energyKcal == null ? null : `${item.energyKcal}`],
      ['蛋白', item.proteinG == null ? null : `${item.proteinG}g`],
      ['脂肪', item.fatG == null ? null : `${item.fatG}g`],
      ['碳水', item.carbohydrateG == null ? null : `${item.carbohydrateG}g`]
    ]
    for (const [label, value] of bits) {
      if (!value) continue
      const chip = document.createElement('div')
      chip.className = 'food-nutri-chip'
      chip.textContent = `${label} ${value}`
      grid.appendChild(chip)
    }
    card.append(title, grid)
    card.addEventListener('click', () => {
      showNutritionDetail(item)
      renderNutritionCards(foodNutritionItems)
    })
    foodResults.appendChild(card)
  }
}

function renderRecipeCards(items: FoodRecipeItem[]): void {
  foodRecipeItems = items
  foodResults.innerHTML = ''
  foodResults.classList.add('is-recipe')
  for (const item of items) {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'food-card'
    if (item.id === foodSelectedId) card.classList.add('is-active')
    const title = document.createElement('strong')
    title.textContent = item.name
    const desc = document.createElement('p')
    desc.textContent = item.description || '暂无简介'
    const meta = document.createElement('p')
    meta.className = 'food-meta'
    meta.textContent = [
      `口味 ${item.taste}`,
      `做法 ${item.method}`,
      item.duration == null ? null : `${item.duration} 分钟`
    ]
      .filter(Boolean)
      .join(' · ')
    card.append(title, desc, meta)
    card.addEventListener('click', () => {
      showRecipeDetail(item)
      renderRecipeCards(foodRecipeItems)
    })
    foodResults.appendChild(card)
  }
}

async function runFoodSearch(page = 1): Promise<void> {
  const keyword = foodKeyword.value.trim()
  if (!keyword) {
    foodStatus.textContent = '请输入关键词'
    return
  }
  foodLastKeyword = keyword
  foodPage = page
  foodStatus.textContent = '查询中…'
  foodResults.innerHTML = ''
  foodPager.hidden = true
  clearFoodDetail()
  const view =
    foodMode === 'nutrition'
      ? await window.pocket.timelessqNutrition({ keyword, page })
      : await window.pocket.timelessqRecipe({ keyword, page })
  if (!view.ok) {
    foodStatus.textContent = view.message ? `查询失败：${view.message}` : '查询失败'
    return
  }
  foodTotalPages = Math.max(1, view.page.totalPages || 1)
  foodPage = view.page.currentPage || page
  if (foodMode === 'nutrition') {
    const items = view.page.items as FoodNutritionItem[]
    renderNutritionCards(items)
    if (items[0]) showNutritionDetail(items[0])
  } else {
    const items = view.page.items as FoodRecipeItem[]
    renderRecipeCards(items)
    if (items[0]) showRecipeDetail(items[0])
  }
  const hint = view.fromCache ? '缓存' : '联网'
  foodStatus.textContent =
    view.page.items.length > 0
      ? `共 ${view.page.count} 条 · ${hint}${view.message ? ` · ${view.message}` : ''}`
      : `没有找到结果 · ${hint}${view.message ? ` · ${view.message}` : ''}`
  if (foodTotalPages > 1) {
    foodPager.hidden = false
    foodPageLabel.textContent = `${foodPage} / ${foodTotalPages}`
  }
}

function showFood(): void {
  setFoodTab(foodMode)
  showPane('food')
}

const kinshipText = document.getElementById('kinshipText') as HTMLInputElement
const kinshipChips = document.getElementById('kinshipChips') as HTMLElement
const kinshipStatus = document.getElementById('kinshipStatus') as HTMLElement
const kinshipAnswers = document.getElementById('kinshipAnswers') as HTMLElement
const kinshipReverse = document.getElementById('kinshipReverse') as HTMLInputElement

function selectedKinshipSex(): KinshipSex {
  const checked = document.querySelector('input[name="kinshipSex"]:checked') as HTMLInputElement | null
  const value = Number(checked?.value)
  return value === 0 || value === 1 ? (value as KinshipSex) : 1
}

function renderKinshipChips(): void {
  kinshipChips.innerHTML = ''
  for (const chip of KINSHIP_CHIPS) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = chip.label
    button.title = chip.token
    button.addEventListener('click', () => {
      kinshipText.value = appendKinshipToken(kinshipText.value, chip.token)
      kinshipText.focus()
    })
    kinshipChips.appendChild(button)
  }
}

function runKinshipCalc(): void {
  const result = calculateKinship({
    text: kinshipText.value,
    sex: selectedKinshipSex(),
    reverse: kinshipReverse.checked
  })
  kinshipAnswers.innerHTML = ''
  if (!result.ok) {
    kinshipStatus.textContent = result.message ?? '未找到称呼'
    return
  }
  kinshipStatus.textContent = `找到 ${result.answers.length} 种叫法`
  for (const answer of result.answers) {
    const li = document.createElement('li')
    li.textContent = answer
    kinshipAnswers.appendChild(li)
  }
}

function showKinship(): void {
  showPane('kinship')
  kinshipText.focus()
}

const mortgagePrincipal = document.getElementById('mortgagePrincipal') as HTMLInputElement
const mortgageYears = document.getElementById('mortgageYears') as HTMLInputElement
const mortgageRate = document.getElementById('mortgageRate') as HTMLInputElement
const mortgageMethod = document.getElementById('mortgageMethod') as HTMLInputElement
const mortgageMethodPayment = document.getElementById('mortgageMethodPayment') as HTMLButtonElement
const mortgageMethodPrincipal = document.getElementById('mortgageMethodPrincipal') as HTMLButtonElement
const mortgageStatus = document.getElementById('mortgageStatus') as HTMLElement
const mortgageSummary = document.getElementById('mortgageSummary') as HTMLElement
const mortgageFirst = document.getElementById('mortgageFirst') as HTMLElement
const mortgageLast = document.getElementById('mortgageLast') as HTMLElement
const mortgageInterest = document.getElementById('mortgageInterest') as HTMLElement
const mortgageTotal = document.getElementById('mortgageTotal') as HTMLElement
const mortgageTable = document.getElementById('mortgageTable') as HTMLTableElement
const mortgageTableBody = document.getElementById('mortgageTableBody') as HTMLElement

function setMortgageMethod(method: MortgageMethod): void {
  mortgageMethod.value = method
  mortgageMethodPayment.classList.toggle('is-active', method === 'equal_payment')
  mortgageMethodPrincipal.classList.toggle('is-active', method === 'equal_principal')
}

function runMortgageCalc(): void {
  const input = normalizeMortgageInput({
    principal: Number(mortgagePrincipal.value),
    years: Number(mortgageYears.value),
    annualRatePercent: Number(mortgageRate.value),
    method: mortgageMethod.value as MortgageMethod
  })
  if (!input) {
    mortgageStatus.textContent = '请检查贷款金额、年限与利率'
    mortgageSummary.hidden = true
    mortgageTable.hidden = true
    return
  }
  const result = calculateMortgage(input)
  mortgageStatus.textContent = `${input.method === 'equal_payment' ? '等额本息' : '等额本金'} · ${result.months} 期`
  mortgageFirst.textContent = formatYuan(result.firstPayment)
  mortgageLast.textContent = formatYuan(result.lastPayment)
  mortgageInterest.textContent = formatYuan(result.totalInterest)
  mortgageTotal.textContent = formatYuan(result.totalPayment)
  mortgageSummary.hidden = false
  mortgageTableBody.innerHTML = ''
  for (const row of result.schedulePreview) {
    const tr = document.createElement('tr')
    tr.innerHTML = `<td>${row.month}</td><td>${row.payment.toFixed(2)}</td><td>${row.principal.toFixed(2)}</td><td>${row.interest.toFixed(2)}</td><td>${row.balance.toFixed(2)}</td>`
    mortgageTableBody.appendChild(tr)
  }
  mortgageTable.hidden = false
}

function showMortgage(): void {
  showPane('mortgage')
}

const DECIDE_COLORS = ['#7f9eb8', '#a7bccf', '#5f7f9a', '#c5d3df', '#6f8eaa', '#9bb0c4', '#88a4bb', '#b7c6d4']
const decideOptionList = document.getElementById('decideOptionList') as HTMLElement
const decideOptionInput = document.getElementById('decideOptionInput') as HTMLInputElement
const decideWheel = document.getElementById('decideWheel') as HTMLElement
const decideResult = document.getElementById('decideResult') as HTMLElement
const decideSpinBtn = document.getElementById('decideSpinBtn') as HTMLButtonElement
const decideOptionsHint = document.getElementById('decideOptionsHint') as HTMLElement

let decideOptions = normalizeDecideOptions([...DEFAULT_DECIDE_OPTIONS])
let decideRotation = wheelTargetRotation(0, decideOptions.length)
let decideSpinning = false
let decideOptionsLoaded = false
let decideOptionsTouched = false

/** 加入、删除、恢复默认、清空之后把当时的列表写入本机，下次打开还在。 */
function commitDecideOptions(next: string[], resultText?: string): void {
  decideOptionsTouched = true
  decideOptions = normalizeDecideOptions(next)
  if (resultText !== undefined) {
    decideResult.textContent = resultText
  }
  renderDecideOptions()
  void window.pocket.decideOptionsSave(decideOptions)
}

async function loadDecideOptions(): Promise<void> {
  if (decideOptionsLoaded) {
    renderDecideOptions()
    return
  }
  decideOptionsLoaded = true
  if (decideOptionsTouched) {
    renderDecideOptions()
    return
  }
  try {
    const saved = await window.pocket.decideOptionsGet()
    const next = normalizeDecideOptions(saved?.options)
    const changed =
      next.length !== decideOptions.length || next.some((label, index) => label !== decideOptions[index])
    decideOptions = next
    if (changed && !decideSpinning) {
      decideRotation = wheelTargetRotation(0, decideOptions.length)
    }
  } catch (error) {
    console.warn('[decide] options load skipped', error instanceof Error ? error.name : 'unknown')
  }
  renderDecideOptions()
}

function paintDecideWheel(): void {
  const n = decideOptions.length
  decideWheel.replaceChildren()
  if (n <= 0) {
    decideWheel.style.background = '#e7eef4'
    decideWheel.style.transform = `rotate(${decideRotation}deg)`
    return
  }
  for (let i = 0; i < n; i += 1) {
    const layout = wheelLabelLayout(i, n, decideRotation)
    const label = document.createElement('span')
    label.className = 'decide-wheel-label'
    label.textContent = decideOptions[i] ?? ''
    label.style.left = `${layout.left}%`
    label.style.top = `${layout.top}%`
    label.style.maxWidth = `${layout.maxWidthPercent}%`
    label.style.transform = `translate(-50%, -50%) rotate(${layout.textDeg}deg)`
    decideWheel.appendChild(label)
  }
  decideWheel.style.background = wheelConicGradient(n, DECIDE_COLORS)
  decideWheel.style.transform = `rotate(${decideRotation}deg)`
}

function renderDecideOptions(): void {
  decideOptionList.innerHTML = ''
  for (const label of decideOptions) {
    const li = document.createElement('li')
    const text = document.createElement('span')
    text.textContent = label
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = '删除'
    remove.addEventListener('click', () => {
      if (decideSpinning) return
      commitDecideOptions(
        decideOptions.filter((item) => item !== label),
        '准备好转盘'
      )
    })
    li.append(text, remove)
    decideOptionList.appendChild(li)
  }
  decideOptionsHint.textContent = `当前 ${decideOptions.length} 项 · 至少 2 项，最多 12 项`
  paintDecideWheel()
}

function spinDecideWheel(): void {
  if (decideSpinning) return
  const options = normalizeDecideOptions(decideOptions)
  decideOptions = options
  renderDecideOptions()
  const index = pickDecideIndex(options.length)
  const delta = wheelSpinDelta(
    index,
    options.length,
    decideRotation,
    5 + Math.floor(Math.random() * 3)
  )
  decideSpinning = true
  decideSpinBtn.disabled = true
  decideResult.textContent = '转动中…'
  decideRotation += delta
  paintDecideWheel()
  window.setTimeout(() => {
    decideSpinning = false
    decideSpinBtn.disabled = false
    decideResult.textContent = options[index] ?? '再转一次'
  }, 4100)
}

function showDecide(): void {
  showPane('decide')
  void loadDecideOptions()
}

function renderHomeCountdowns(now = new Date()): void {
  const visible = visibleCountdownsForHome(countdowns, now, HOME_COUNTDOWN_VISIBLE)
  const primary = visible[0]
  if (!primary) {
    countdownTitle.textContent = '添加倒计时'
    countdownValue.textContent = '--'
    countdownMeta.textContent = ''
    countdownSecondary.hidden = true
    countdownSecondary.innerHTML = ''
    countdownHint.textContent = '点按添加下班 / 纪念日 / 倒计时'
    return
  }

  const primaryDisplay = formatCountdownItem(primary, now)
  countdownTitle.textContent = primaryDisplay.title
  countdownValue.textContent = primaryDisplay.value
  countdownMeta.textContent = `${COUNTDOWN_KIND_LABEL[primary.kind]} · ${primaryDisplay.meta}`

  const rest = visible.slice(1)
  countdownSecondary.innerHTML = ''
  if (rest.length === 0) {
    countdownSecondary.hidden = true
  } else {
    countdownSecondary.hidden = false
    for (const item of rest) {
      const display = formatCountdownItem(item, now)
      const row = document.createElement('div')
      row.className = 'countdown-secondary-row'
      const title = document.createElement('div')
      title.className = 'countdown-secondary-title'
      const tag = document.createElement('span')
      tag.className = 'countdown-kind-tag'
      tag.textContent = COUNTDOWN_KIND_LABEL[item.kind]
      const name = document.createElement('span')
      name.className = 'countdown-secondary-name'
      name.textContent = display.title
      title.append(tag, name)
      const value = document.createElement('div')
      value.className = 'countdown-secondary-value'
      value.textContent = display.value
      row.append(title, value)
      countdownSecondary.appendChild(row)
    }
  }

  countdownHint.textContent =
    countdowns.length > HOME_COUNTDOWN_VISIBLE
      ? `点按管理全部 ${countdowns.length} 条（首页 ${HOME_COUNTDOWN_VISIBLE}）`
      : countdowns.length > 1
        ? `点按管理全部 ${countdowns.length} 条`
        : '点按管理'
}

function renderHomeClock(now = new Date()): void {
  homeClockTime.textContent = formatClockTime(now)
  homeClockDate.textContent = formatClockDate(now)
  renderHomeCountdowns(now)
  renderMiniCalendar(now)
}

async function loadHomeWidgets(): Promise<void> {
  const state = await window.pocket.homeWidgetsGet()
  countdowns = state.countdowns
  renderHomeClock()
  await requestFitHomeWindow()
}

function renderWeather(data: WeatherSnapshot): void {
  lastWeatherData = data
  weatherSnapshots.set(data.city, data)
  if (data.query) {
    weatherSnapshots.set(data.query, data)
  }
  weatherErrorEl.hidden = true
  weatherCityEl.textContent = data.city
  weatherTempEl.textContent = `${Math.round(data.temp)}°`
  weatherIconEl.innerHTML = weatherIconHtml(data.text, 40)
  weatherTextEl.textContent = data.text
  weatherRangeEl.textContent = `今 ${Math.round(data.high)}° / ${Math.round(data.low)}°`
  weatherDaysEl.innerHTML = ''
  data.days.slice(0, 5).forEach((day, index) => {
    const cell = document.createElement('div')
    cell.className = index === 0 ? 'home-weather-day is-today' : 'home-weather-day'
    const label = document.createElement('span')
    label.className = 'home-weather-day-label'
    label.textContent = index === 0 ? '今天' : day.weekday || day.date.slice(5)
    const icon = document.createElement('span')
    icon.className = 'home-weather-day-icon'
    icon.innerHTML = weatherIconHtml(day.text, 20)
    const text = document.createElement('span')
    text.className = 'home-weather-day-text'
    text.textContent = day.text
    const temps = document.createElement('span')
    temps.className = 'home-weather-day-temps'
    const high = document.createElement('strong')
    high.textContent = `${Math.round(day.high)}°`
    const low = document.createElement('em')
    low.textContent = `${Math.round(day.low)}°`
    temps.append(high, low)
    cell.append(label, icon, text, temps)
    weatherDaysEl.appendChild(cell)
  })
}

function setWeatherMeta(meta: FeedMetaView | null, refreshing = false): void {
  if (!meta) {
    weatherMetaEl.textContent = refreshing ? '联网数据 · 刷新中' : '联网数据'
    return
  }
  weatherMetaEl.textContent = formatOnlineFeedMeta(meta, refreshing)
}

function setHotMeta(meta: FeedMetaView | null, refreshing = false): void {
  if (!meta) {
    hotMetaEl.textContent = refreshing ? '联网数据 · 刷新中' : '联网数据'
    return
  }
  hotMetaEl.textContent = formatOnlineFeedMeta(meta, refreshing)
}

function showWeatherError(message: string): void {
  weatherErrorEl.hidden = false
  weatherErrorEl.textContent = message
  if (lastWeatherData) {
    return
  }
  weatherTempEl.textContent = '--°'
  weatherIconEl.innerHTML = weatherIconHtml('未知', 40)
  weatherTextEl.textContent = '暂不可用'
  weatherRangeEl.textContent = '今 --° / --°'
  weatherDaysEl.innerHTML = ''
}

async function loadWeather(): Promise<void> {
  weatherErrorEl.hidden = true
  weatherCard.classList.add('is-refreshing')
  if (!lastWeatherData) {
    weatherTextEl.textContent = '加载中…'
  }
  setWeatherMeta(null, true)
  try {
    const result = await window.pocket.homeFeedWeather()
    if (result.data) {
      lastWeatherData = result.data
      renderWeather(result.data)
    }
    setWeatherMeta(result.meta, false)
    if (!result.ok && !result.data) {
      showWeatherError(result.message ?? '天气加载失败')
      return
    }
    if (result.meta.stale && result.message) {
      weatherErrorEl.hidden = false
      weatherErrorEl.textContent = result.message
    } else {
      weatherErrorEl.hidden = true
    }
  } catch (error) {
    showWeatherError(error instanceof Error ? error.message : '天气加载失败')
    setWeatherMeta(null, false)
  } finally {
    weatherCard.classList.remove('is-refreshing')
  }
}

function sourceLabel(id: string): string {
  return HOT_SOURCE_DEFS.find((item) => item.id === id)?.label ?? id
}

function renderHotTabs(): void {
  if (!feedPrefs) {
    return
  }
  hotTabsEl.innerHTML = ''
  const enabled = feedPrefs.hotSources.filter((item) => item.enabled)
  for (const item of enabled) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `home-hot-tab${item.id === feedPrefs.activeHotSource ? ' is-active' : ''}`
    btn.textContent = sourceLabel(item.id)
    btn.addEventListener('click', () => {
      void switchHotSource(item.id)
    })
    hotTabsEl.appendChild(btn)
  }
}

function renderHotList(
  items: Array<{ rank: number; title: string; url: string; heat?: string }>,
  emptyMessage?: string
): void {
  hotListEl.innerHTML = ''
  if (items.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'home-hot-empty'
    empty.textContent = emptyMessage ?? '暂无热搜'
    hotListEl.appendChild(empty)
    return
  }
  for (const item of items) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'home-hot-item'
    const rank = document.createElement('span')
    rank.className = 'home-hot-rank'
    rank.textContent = String(item.rank)
    const title = document.createElement('span')
    title.className = 'home-hot-title'
    title.textContent = item.title
    row.append(rank, title)
    if (item.heat) {
      const heat = document.createElement('span')
      heat.className = 'home-hot-heat'
      heat.textContent = item.heat
      row.appendChild(heat)
    }
    row.addEventListener('click', () => {
      void window.pocket.homeFeedOpenLink(item.url)
    })
    hotListEl.appendChild(row)
  }
}

async function loadHotList(source?: string): Promise<void> {
  hotSection.classList.add('is-refreshing')
  setHotMeta(null, true)
  if (lastHotItems.length === 0) {
    hotListEl.innerHTML = ''
    const loading = document.createElement('p')
    loading.className = 'home-hot-empty'
    loading.textContent = '正在加载热搜…'
    hotListEl.appendChild(loading)
  }
  try {
    const result = await window.pocket.homeFeedHotList(source)
    if (result.items.length > 0) {
      lastHotItems = result.items
      renderHotList(result.items)
    } else if (!result.ok) {
      renderHotList(lastHotItems, result.message)
    } else {
      renderHotList([], '暂无热搜')
    }
    setHotMeta(result.meta, false)
  } catch (error) {
    renderHotList(lastHotItems, error instanceof Error ? error.message : '热搜加载失败')
    setHotMeta(null, false)
  } finally {
    hotSection.classList.remove('is-refreshing')
  }
}

async function switchHotSource(id: HotSourceId): Promise<void> {
  if (!feedPrefs) {
    return
  }
  feedPrefs = normalizeHomeFeedPrefs(await window.pocket.homeFeedSaveHotPrefs({ activeHotSource: id }))
  renderHotTabs()
  await loadHotList(id)
}

function renderHotManageList(): void {
  hotManageList.innerHTML = ''
  draftHotSources.forEach((item, index) => {
    const row = document.createElement('div')
    row.className = 'hot-manage-row'
    const label = document.createElement('label')
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.checked = item.enabled
    check.addEventListener('change', () => {
      draftHotSources[index] = { ...item, enabled: check.checked }
    })
    label.append(check, document.createTextNode(sourceLabel(item.id)))
    const up = document.createElement('button')
    up.type = 'button'
    up.textContent = '上'
    up.disabled = index === 0
    up.addEventListener('click', () => {
      if (index === 0) {
        return
      }
      ;[draftHotSources[index - 1], draftHotSources[index]] = [draftHotSources[index]!, draftHotSources[index - 1]!]
      renderHotManageList()
    })
    const down = document.createElement('button')
    down.type = 'button'
    down.textContent = '下'
    down.disabled = index === draftHotSources.length - 1
    down.addEventListener('click', () => {
      if (index >= draftHotSources.length - 1) {
        return
      }
      ;[draftHotSources[index], draftHotSources[index + 1]] = [draftHotSources[index + 1]!, draftHotSources[index]!]
      renderHotManageList()
    })
    row.append(label, up, down)
    hotManageList.appendChild(row)
  })
}

function syncToolsFold(pinnedCount: number, allCount: number): void {
  const visibleCount = pinnedCount + allCount
  if (visibleCount <= 0) {
    allToolsToggle.hidden = true
    pinnedToolsGrid.hidden = true
    allToolsGrid.hidden = true
    pinnedToolsGrid.classList.remove('is-collapsed')
    allToolsGrid.classList.remove('is-collapsed')
    allToolsToggle.setAttribute('aria-expanded', 'false')
    return
  }

  allToolsToggle.hidden = false
  allToolsToggle.textContent = allToolsOpen ? '收起全部工具' : '展开全部工具'
  allToolsToggle.setAttribute('aria-expanded', allToolsOpen ? 'true' : 'false')

  if (!allToolsOpen) {
    pinnedToolsGrid.hidden = true
    allToolsGrid.hidden = true
    pinnedToolsGrid.classList.add('is-collapsed')
    allToolsGrid.classList.add('is-collapsed')
    return
  }

  pinnedToolsGrid.hidden = pinnedCount === 0
  allToolsGrid.hidden = allCount === 0
  pinnedToolsGrid.classList.toggle('is-collapsed', pinnedCount === 0)
  allToolsGrid.classList.toggle('is-collapsed', allCount === 0)
}

function layoutHomeTools(): void {
  const counts = applyHomeToolsLayout(homeToolsGrid, pinnedToolsGrid, allToolsGrid, toolsState)
  syncToolsFold(counts.pinnedCount, counts.allCount)
}

async function loadHomeTools(): Promise<void> {
  const raw = await window.pocket.homeToolsGet()
  toolsState = normalizeHomeToolsState(raw)
  layoutHomeTools()
}

function redrawToolsManage(): void {
  renderToolsManageList(toolsManageList, draftTools, draftHotkeys, redrawToolsManage)
}

async function refreshAside(): Promise<void> {
  try {
    const summary = await window.pocket.pocketSummary()
    latestSummary = summary
    asideRest.textContent = summary.restLabel
    renderMiniCalendar()
  } catch {
    asideRest.textContent = '暂不可用'
  }
  try {
    const listed = await window.notes.list('all')
    asideNotes.innerHTML = ''
    const notes = listed.notes.slice(0, 4)
    if (notes.length === 0) {
      const empty = document.createElement('li')
      empty.className = 'is-empty'
      empty.textContent = '暂无备忘录'
      asideNotes.appendChild(empty)
    } else {
      for (const note of notes) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'home-aside-item'
        btn.textContent = note.title || '未命名'
        btn.addEventListener('click', () => openInside('notes', { note: note.id }))
        asideNotes.appendChild(btn)
      }
    }
  } catch {
    asideNotes.innerHTML = '<li class="is-empty">暂不可用</li>'
  }
  try {
    const listed = await window.clipboardHistory.list()
    asideClipboard.innerHTML = ''
    const items = listed.items.slice(0, 4)
    if (items.length === 0) {
      const empty = document.createElement('li')
      empty.className = 'is-empty'
      empty.textContent = '暂无记录'
      asideClipboard.appendChild(empty)
    } else {
      items.forEach((item, index) => {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'home-aside-item'
        btn.textContent = item.kind === 'text' ? item.preview : '[图片]'
        btn.addEventListener('click', () => {
          void (async () => {
            if (item.kind === 'text') {
              const result = await window.clipboardHistory.copy(index)
              if (!result.ok) {
                openInside('clipboard')
              }
              return
            }
            openInside('clipboard')
          })()
        })
        asideClipboard.appendChild(btn)
      })
    }
  } catch {
    asideClipboard.innerHTML = '<li class="is-empty">暂不可用</li>'
  }
  await refreshAsideHistory()
}

async function loadHomeFeed(): Promise<void> {
  const prefs = await window.pocket.homeFeedGetPrefs()
  feedPrefs = normalizeHomeFeedPrefs(prefs)
  weatherCityEl.textContent = feedPrefs.weatherCity
  renderHotTabs()
  await Promise.all([
    loadWeather(),
    loadHotList(feedPrefs.activeHotSource),
    loadHomeTools(),
    refreshAside()
  ])
  await requestFitHomeWindow()
}

async function persistCountdowns(next: CountdownItem[]): Promise<void> {
  const state = await window.pocket.homeWidgetsSaveCountdowns(next)
  countdowns = state.countdowns
  renderCountdownList()
  renderHomeClock()
}

async function refreshHome(): Promise<void> {
  await refreshAside()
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
  vaultLocked?: boolean
}): void {
  haxunState.textContent = phaseLabel(state.phase, state.enabled, state.saved, {
    scanning: state.scanning,
    hotkey: state.hotkey,
    vaultLocked: state.vaultLocked === true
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
  if (!window.confirm('删除密码库里的哈讯登录？这次登录里的临时凭据也会清掉。')) {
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

countdownKindInput.addEventListener('change', () => {
  syncCountdownKindFields()
})

document.getElementById('countdownCard')?.addEventListener('click', () => {
  resetCountdownForm()
  renderCountdownList()
  countdownDialog.showModal()
})

document.getElementById('countdownCancel')?.addEventListener('click', () => {
  countdownDialog.close()
})

document.getElementById('countdownForm')?.addEventListener('submit', (event) => {
  event.preventDefault()
  void (async () => {
    const draft = buildCountdownFromForm()
    if (!draft) {
      return
    }
    const editId = countdownEditId.value.trim()
    let next: CountdownItem[]
    if (editId) {
      next = countdowns.map((item) => (item.id === editId ? draft : item))
    } else {
      if (countdowns.length >= MAX_COUNTDOWNS) {
        window.alert(`最多添加 ${MAX_COUNTDOWNS} 条`)
        return
      }
      next = [...countdowns, draft]
    }
    await persistCountdowns(next)
    resetCountdownForm()
  })()
})

document.getElementById('calendarCard')?.addEventListener('click', () => {
  showCalendar()
})

document.getElementById('popCalendar')?.addEventListener('click', () => {
  openToolPopup('calendar')
  showHome()
})

function paintWeatherDetail(): void {
  const main = document.getElementById('weatherDetailMain')
  const cities = document.getElementById('weatherDetailCities')
  if (!main || !cities) {
    return
  }
  renderWeatherDetail(main, lastWeatherData)
  const list = feedPrefs?.weatherCities?.length ? feedPrefs.weatherCities : [feedPrefs?.weatherCity ?? '北京']
  renderWeatherCityList(cities, list, feedPrefs?.weatherCity ?? '', weatherSnapshots)
  cities.querySelectorAll('button[data-city]').forEach((node) => {
    node.addEventListener('click', () => {
      const city = (node as HTMLButtonElement).dataset.city ?? ''
      void switchWeatherCity(city)
    })
  })
}

async function switchWeatherCity(city: string): Promise<boolean> {
  const result = await window.pocket.homeFeedSetWeatherCity(city)
  feedPrefs = normalizeHomeFeedPrefs(result.prefs)
  if (result.weather.data) {
    renderWeather(result.weather.data)
  }
  setWeatherMeta(result.weather.meta, false)
  if (!result.weather.ok && !result.weather.data) {
    showWeatherError(result.weather.message ?? '切换失败')
    return false
  }
  weatherCityDialog.close()
  paintWeatherDetail()
  await requestFitHomeWindow()
  return true
}

weatherCard.addEventListener('click', () => {
  const error = document.getElementById('weatherDetailError')
  if (error) {
    error.hidden = true
  }
  paintWeatherDetail()
  ;(document.getElementById('weatherDetailDialog') as HTMLDialogElement | null)?.showModal()
})

document.getElementById('weatherDetailClose')?.addEventListener('click', () => {
  ;(document.getElementById('weatherDetailDialog') as HTMLDialogElement | null)?.close()
})

document.getElementById('weatherDetailSearch')?.addEventListener('submit', (event) => {
  event.preventDefault()
  const input = document.getElementById('weatherDetailInput') as HTMLInputElement | null
  const error = document.getElementById('weatherDetailError')
  const city = input?.value.trim() ?? ''
  if (!city) {
    if (error) {
      error.hidden = false
      error.textContent = '请输入城市名'
    }
    return
  }
  void switchWeatherCity(city).then((ok) => {
    if (!ok && error) {
      error.hidden = false
      error.textContent = '切换失败'
    } else if (input) {
      input.value = ''
      if (error) {
        error.hidden = true
      }
    }
  })
})

document.getElementById('weatherCityCancel')?.addEventListener('click', () => {
  weatherCityDialog.close()
})

document.getElementById('weatherCityForm')?.addEventListener('submit', (event) => {
  event.preventDefault()
  void (async () => {
    weatherCityError.hidden = true
    const city = weatherCityInput.value.trim()
    if (!city) {
      weatherCityError.hidden = false
      weatherCityError.textContent = '请输入城市名'
      return
    }
    try {
      const ok = await switchWeatherCity(city)
      if (!ok) {
        weatherCityError.hidden = false
        weatherCityError.textContent = '切换失败'
      }
    } catch (error) {
      weatherCityError.hidden = false
      weatherCityError.textContent = error instanceof Error ? error.message : '切换失败'
    }
  })()
})

document.getElementById('hotManageBtn')?.addEventListener('click', () => {
  draftHotSources = (feedPrefs?.hotSources ?? []).map((item) => ({ ...item }))
  renderHotManageList()
  hotManageDialog.showModal()
})

document.getElementById('hotManageCancel')?.addEventListener('click', () => {
  hotManageDialog.close()
})

document.getElementById('hotManageSave')?.addEventListener('click', () => {
  void (async () => {
    if (!draftHotSources.some((item) => item.enabled)) {
      window.alert('请至少勾选一个热搜源')
      return
    }
    const activeStillEnabled = draftHotSources.some(
      (item) => item.enabled && item.id === feedPrefs?.activeHotSource
    )
    feedPrefs = normalizeHomeFeedPrefs(
      await window.pocket.homeFeedSaveHotPrefs({
        hotSources: draftHotSources,
        activeHotSource: activeStillEnabled
          ? feedPrefs?.activeHotSource
          : draftHotSources.find((item) => item.enabled)?.id
      })
    )
    hotManageDialog.close()
    renderHotTabs()
    await loadHotList(feedPrefs.activeHotSource)
    await requestFitHomeWindow()
  })()
})

document.getElementById('toolsManageBtn')?.addEventListener('click', () => {
  void (async () => {
    draftTools = toolsState.tools.map((item) => ({ ...item }))
    const hotkeys = await window.pocket.homeHotkeysGet()
    draftHotkeys = { ...(hotkeys.hotkeys as Partial<Record<HomeToolId, string>>) }
    toolsHotkeyError.hidden = true
    redrawToolsManage()
    toolsManageDialog.showModal()
  })()
})

document.getElementById('toolsManageCancel')?.addEventListener('click', () => {
  toolsManageDialog.close()
})

document.getElementById('toolsManageSave')?.addEventListener('click', () => {
  void (async () => {
    if (draftTools.every((item) => item.hidden)) {
      window.alert('请至少保留一个工具')
      return
    }
    toolsHotkeyError.hidden = true
    try {
      await window.pocket.homeHotkeysSave(draftHotkeys as Record<string, string>)
    } catch (error) {
      toolsHotkeyError.hidden = false
      toolsHotkeyError.textContent = error instanceof Error ? error.message : '快捷键保存失败'
      return
    }
    toolsState = normalizeHomeToolsState(await window.pocket.homeToolsSave(draftTools))
    layoutHomeTools()
    toolsManageDialog.close()
    await requestFitHomeWindow()
  })()
})

allToolsToggle.addEventListener('click', () => {
  allToolsOpen = !allToolsOpen
  layoutHomeTools()
  void requestFitHomeWindow()
})

document.getElementById('asideRestSetup')?.addEventListener('click', () => {
  showRestSettings()
})

document.getElementById('asideRestSnooze')?.addEventListener('click', () => {
  void (async () => {
    const result = await window.pocket.pocketExtendWork(10)
    if (!result.ok) {
      window.alert(result.message ?? '无法延后')
      return
    }
    await refreshAside()
  })()
})

document.getElementById('asideNotesAll')?.addEventListener('click', () => {
  openInside('notes')
})

document.getElementById('asideClipboardAll')?.addEventListener('click', () => {
  openInside('clipboard')
})

window.pocket.onShowBackup(() => {
  showBackup()
})

window.pocket.onShowFood(() => {
  showFood()
})

window.pocket.onShowKinship(() => {
  showKinship()
})

window.pocket.onShowMortgage(() => {
  showMortgage()
})

window.pocket.onShowDecide(() => {
  showDecide()
})

window.pocket.onShowCalendar(() => {
  showCalendar()
})

window.notes.onChanged(() => {
  void refreshAside()
})
window.clipboardHistory.onChanged(() => {
  void refreshAside()
})

document.getElementById('openFood')?.addEventListener('click', () => {
  showFood()
})

document.getElementById('backHomeFromFood')?.addEventListener('click', () => {
  leaveToolOrHome()
})

document.getElementById('popFood')?.addEventListener('click', () => {
  openToolPopup('food')
  showHome()
})

renderKinshipChips()
renderDecideOptions()
setMortgageMethod('equal_payment')

document.getElementById('openKinship')?.addEventListener('click', () => {
  showKinship()
})

document.getElementById('backHomeFromKinship')?.addEventListener('click', () => {
  leaveToolOrHome()
})

document.getElementById('popKinship')?.addEventListener('click', () => {
  openToolPopup('kinship')
  showHome()
})

document.getElementById('kinshipCalcBtn')?.addEventListener('click', () => {
  runKinshipCalc()
})

document.getElementById('kinshipBackspace')?.addEventListener('click', () => {
  kinshipText.value = popKinshipToken(kinshipText.value)
  kinshipText.focus()
})

document.getElementById('kinshipClear')?.addEventListener('click', () => {
  kinshipText.value = ''
  kinshipAnswers.innerHTML = ''
  kinshipStatus.textContent = '输入关系后计算'
  kinshipText.focus()
})

kinshipText?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault()
    runKinshipCalc()
  }
})

document.getElementById('openMortgage')?.addEventListener('click', () => {
  showMortgage()
})

document.getElementById('backHomeFromMortgage')?.addEventListener('click', () => {
  leaveToolOrHome()
})

document.getElementById('popMortgage')?.addEventListener('click', () => {
  openToolPopup('mortgage')
  showHome()
})

mortgageMethodPayment?.addEventListener('click', () => {
  setMortgageMethod('equal_payment')
})

mortgageMethodPrincipal?.addEventListener('click', () => {
  setMortgageMethod('equal_principal')
})

document.getElementById('mortgageForm')?.addEventListener('submit', (event) => {
  event.preventDefault()
  runMortgageCalc()
})

document.getElementById('openDecide')?.addEventListener('click', () => {
  showDecide()
})

document.getElementById('backHomeFromDecide')?.addEventListener('click', () => {
  leaveToolOrHome()
})

document.getElementById('popDecide')?.addEventListener('click', () => {
  openToolPopup('decide')
  showHome()
})

document.getElementById('decideAddForm')?.addEventListener('submit', (event) => {
  event.preventDefault()
  if (decideSpinning) return
  commitDecideOptions([...decideOptions, decideOptionInput.value])
  decideOptionInput.value = ''
  decideOptionInput.focus()
})

document.getElementById('decideResetBtn')?.addEventListener('click', () => {
  if (decideSpinning) return
  commitDecideOptions([...DEFAULT_DECIDE_OPTIONS], '准备好转盘')
})

document.getElementById('decideClearBtn')?.addEventListener('click', () => {
  if (decideSpinning) return
  commitDecideOptions([...DEFAULT_DECIDE_OPTIONS], '准备好转盘')
})

decideSpinBtn?.addEventListener('click', () => {
  spinDecideWheel()
})

document.getElementById('foodTabNutrition')?.addEventListener('click', () => {
  setFoodTab('nutrition')
  if (foodLastKeyword) {
    foodKeyword.value = foodLastKeyword
    void runFoodSearch(1)
  }
})

document.getElementById('foodTabRecipe')?.addEventListener('click', () => {
  setFoodTab('recipe')
  if (foodLastKeyword) {
    foodKeyword.value = foodLastKeyword
    void runFoodSearch(1)
  }
})

document.getElementById('foodSearchForm')?.addEventListener('submit', (event) => {
  event.preventDefault()
  void runFoodSearch(1)
})

document.getElementById('foodPrevPage')?.addEventListener('click', () => {
  if (foodPage <= 1) return
  void runFoodSearch(foodPage - 1)
})

document.getElementById('foodNextPage')?.addEventListener('click', () => {
  if (foodPage >= foodTotalPages) return
  void runFoodSearch(foodPage + 1)
})

document.getElementById('backHomeFromCalendar')?.addEventListener('click', () => {
  leaveToolOrHome()
})

document.getElementById('calendarPrevMonth')?.addEventListener('click', () => {
  calendarCursor = shiftMonth(calendarCursor, -1)
  renderAlmanac()
})

document.getElementById('calendarNextMonth')?.addEventListener('click', () => {
  calendarCursor = shiftMonth(calendarCursor, 1)
  renderAlmanac()
})

const HOME_STATUS_POLL_MS = 30_000

function tickHomeClock(): void {
  renderHomeClock()
}

function refreshHomeStatus(): void {
  void refreshHome()
  if (!haxunView.hidden) {
    void window.pocket.haxunState().then((state) => {
      renderHaxunState(state)
    })
  }
}

void load()
void loadCloud()
void loadHomeWidgets()
void loadHomeFeed()
void refreshHome()
window.setInterval(tickHomeClock, 1000)
window.setInterval(refreshHomeStatus, HOME_STATUS_POLL_MS)
window.addEventListener('focus', () => {
  refreshHomeStatus()
})
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    refreshHomeStatus()
  }
})
