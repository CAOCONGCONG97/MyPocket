/** 首页时钟、倒计时、月历用的纯函数。农历用精简对照表，覆盖常见年份。 */

export type CountdownItem = {
  id: string
  title: string
  /** 本地时间，如 2026-12-01T18:00 */
  targetIso: string
}

/** @deprecated 兼容旧版单条字段，读写时会迁成 countdowns */
export type CountdownConfig = CountdownItem

export type HomeWidgetsState = {
  countdowns: CountdownItem[]
}

export const HOME_WIDGETS_FILE = 'home-widgets.json'
export const DEFAULT_COUNTDOWN_TITLE = '距离下班还有'
export const MAX_COUNTDOWNS = 8

export function createCountdownId(): string {
  return `cd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const LUNAR_MONTHS = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊']
const LUNAR_DAYS = [
  '初一',
  '初二',
  '初三',
  '初四',
  '初五',
  '初六',
  '初七',
  '初八',
  '初九',
  '初十',
  '十一',
  '十二',
  '十三',
  '十四',
  '十五',
  '十六',
  '十七',
  '十八',
  '十九',
  '二十',
  '廿一',
  '廿二',
  '廿三',
  '廿四',
  '廿五',
  '廿六',
  '廿七',
  '廿八',
  '廿九',
  '三十'
]

/**
 * 1900–2100 农历信息（精简常用表）。
 * 每位含义沿用常见开源日历实现：低 4 位闰月，中间 12/13 位各月大小，高位闰月大小。
 */
const LUNAR_INFO = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2, 0x04ae0, 0x0a5b6, 0x0a4d0,
  0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977, 0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54,
  0x02b60, 0x09570, 0x052f2, 0x04970, 0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7,
  0x0c950, 0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557, 0x06ca0, 0x0b550,
  0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0, 0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570,
  0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0, 0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540,
  0x0b6a0, 0x195a6, 0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570, 0x04af5,
  0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x05ac0, 0x0ab60, 0x096d5, 0x092e0, 0x0c960, 0x0d954, 0x0d4a0, 0x0da50,
  0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5, 0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0,
  0x15176, 0x052b0, 0x0a930, 0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45, 0x0b5a0, 0x056d0, 0x055b2,
  0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0, 0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6,
  0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0, 0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0,
  0x055d4, 0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0, 0x0b273, 0x06930,
  0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160, 0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0,
  0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252, 0x0d520
]

function leapMonth(year: number): number {
  return LUNAR_INFO[year - 1900]! & 0xf
}

function leapDays(year: number): number {
  if (leapMonth(year)) {
    return (LUNAR_INFO[year - 1900]! & 0x10000) !== 0 ? 30 : 29
  }
  return 0
}

function monthDays(year: number, month: number): number {
  return (LUNAR_INFO[year - 1900]! & (0x10000 >> month)) !== 0 ? 30 : 29
}

function yearDays(year: number): number {
  let sum = 348
  for (let i = 0x8000; i > 0x8; i >>= 1) {
    sum += (LUNAR_INFO[year - 1900]! & i) !== 0 ? 1 : 0
  }
  return sum + leapDays(year)
}

export type LunarDate = {
  year: number
  month: number
  day: number
  isLeap: boolean
  label: string
}

/** 公历转农历。超出表范围时返回 null。 */
export function toLunar(date: Date): LunarDate | null {
  const year = date.getFullYear()
  if (year < 1900 || year > 2100) {
    return null
  }
  const base = Date.UTC(1900, 0, 31)
  let offset = Math.floor((Date.UTC(year, date.getMonth(), date.getDate()) - base) / 86400000)
  let lunarYear = 1900
  let daysOfYear = 0
  for (; lunarYear < 2101 && offset > 0; lunarYear++) {
    daysOfYear = yearDays(lunarYear)
    offset -= daysOfYear
  }
  if (offset < 0) {
    offset += daysOfYear
    lunarYear--
  }
  const leap = leapMonth(lunarYear)
  let isLeap = false
  let lunarMonth = 1
  let daysOfMonth = 0
  for (; lunarMonth < 13 && offset > 0; lunarMonth++) {
    if (leap > 0 && lunarMonth === leap + 1 && !isLeap) {
      lunarMonth--
      isLeap = true
      daysOfMonth = leapDays(lunarYear)
    } else {
      daysOfMonth = monthDays(lunarYear, lunarMonth)
    }
    if (isLeap && lunarMonth === leap + 1) {
      isLeap = false
    }
    offset -= daysOfMonth
  }
  if (offset === 0 && leap > 0 && lunarMonth === leap + 1) {
    if (isLeap) {
      isLeap = false
    } else {
      isLeap = true
      lunarMonth--
    }
  }
  if (offset < 0) {
    offset += daysOfMonth
    lunarMonth--
  }
  const lunarDay = offset + 1
  const monthName = `${isLeap ? '闰' : ''}${LUNAR_MONTHS[lunarMonth - 1]}月`
  const dayName = LUNAR_DAYS[lunarDay - 1] ?? `${lunarDay}`
  return {
    year: lunarYear,
    month: lunarMonth,
    day: lunarDay,
    isLeap,
    label: `农历${monthName}${dayName}`
  }
}

export function formatClockTime(now = new Date()): string {
  return [
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0')
  ].join(':')
}

export function formatClockDate(now = new Date()): string {
  const lunar = toLunar(now)
  const base = `${now.getMonth() + 1}月${now.getDate()}日 星期${WEEKDAYS[now.getDay()]}`
  return lunar ? `${base} · ${lunar.label}` : base
}

export function defaultCountdownTarget(now = new Date()): string {
  const target = new Date(now)
  target.setHours(18, 0, 0, 0)
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1)
  }
  return toLocalInputValue(target)
}

export function defaultHomeWidgets(now = new Date()): HomeWidgetsState {
  return {
    countdowns: [
      {
        id: 'default-offwork',
        title: DEFAULT_COUNTDOWN_TITLE,
        targetIso: defaultCountdownTarget(now)
      }
    ]
  }
}

function normalizeOneCountdown(raw: unknown, fallbackId: string): CountdownItem | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const title = String((raw as { title?: unknown }).title ?? '').trim() || DEFAULT_COUNTDOWN_TITLE
  const targetIso = String((raw as { targetIso?: unknown }).targetIso ?? '').trim()
  if (!Number.isFinite(Date.parse(targetIso))) {
    return null
  }
  const id = String((raw as { id?: unknown }).id ?? '').trim() || fallbackId
  return { id, title: title.slice(0, 40), targetIso }
}

export function normalizeHomeWidgets(raw: unknown, now = new Date()): HomeWidgetsState {
  const fallback = defaultHomeWidgets(now)
  if (!raw || typeof raw !== 'object') {
    return fallback
  }
  const list: CountdownItem[] = []
  const countdowns = (raw as { countdowns?: unknown }).countdowns
  if (Array.isArray(countdowns)) {
    for (const [index, item] of countdowns.entries()) {
      const normalized = normalizeOneCountdown(item, `migrated-${index}`)
      if (normalized) {
        list.push(normalized)
      }
    }
  }
  if (list.length === 0) {
    const legacy = normalizeOneCountdown((raw as { countdown?: unknown }).countdown, 'migrated-legacy')
    if (legacy) {
      list.push(legacy)
    }
  }
  if (list.length === 0) {
    return fallback
  }
  return { countdowns: list.slice(0, MAX_COUNTDOWNS) }
}

/** 首页卡片优先展示最近的未来事件；若都已过期则展示第一条。 */
export function pickPrimaryCountdown(items: CountdownItem[], now = new Date()): CountdownItem | null {
  if (items.length === 0) {
    return null
  }
  const upcoming = items
    .map((item) => ({ item, at: Date.parse(item.targetIso) }))
    .filter((entry) => Number.isFinite(entry.at) && entry.at > now.getTime())
    .sort((a, b) => a.at - b.at)
  return upcoming[0]?.item ?? items[0] ?? null
}

export function toLocalInputValue(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${d}T${hh}:${mm}`
}

export function formatCountdownRemaining(targetIso: string, now = new Date()): string {
  const target = Date.parse(targetIso)
  if (!Number.isFinite(target)) {
    return '未设置'
  }
  const diff = target - now.getTime()
  if (diff <= 0) {
    return '已到点'
  }
  const totalSec = Math.floor(diff / 1000)
  const days = Math.floor(totalSec / 86400)
  const hours = Math.floor((totalSec % 86400) / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  if (days > 0) {
    return `${days}天 ${hours}小时 ${minutes}分`
  }
  if (hours > 0) {
    return `${hours}小时 ${minutes}分 ${seconds}秒`
  }
  return `${minutes}分 ${seconds}秒`
}

export type CalendarCell = {
  day: number
  inMonth: boolean
  isToday: boolean
  /** 农历日短文案，如 初一；跨月格可为空 */
  lunarText?: string
  dateKey?: string
}

export function shiftMonth(base: Date, delta: number): Date {
  return new Date(base.getFullYear(), base.getMonth() + delta, 1)
}

export function buildMonthGrid(
  viewDate = new Date(),
  options?: { includeLunar?: boolean; today?: Date }
): { year: number; month: number; cells: CalendarCell[] } {
  const today = options?.today ?? new Date()
  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()
  const first = new Date(year, month, 1)
  const startPad = (first.getDay() + 6) % 7 // 周一开始
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const prevDays = new Date(year, month, 0).getDate()
  const cells: CalendarCell[] = []
  const withLunar = options?.includeLunar === true

  const pushCell = (day: number, inMonth: boolean, cellYear: number, cellMonthIndex: number) => {
    const isToday =
      inMonth && day === today.getDate() && cellMonthIndex === today.getMonth() && cellYear === today.getFullYear()
    const date = new Date(cellYear, cellMonthIndex, day)
    const lunar = withLunar ? toLunar(date) : null
    cells.push({
      day,
      inMonth,
      isToday,
      lunarText: lunar ? (lunar.day === 1 ? `${lunar.isLeap ? '闰' : ''}${LUNAR_MONTHS[lunar.month - 1]}月` : LUNAR_DAYS[lunar.day - 1]) : undefined,
      dateKey: `${cellYear}-${cellMonthIndex + 1}-${day}`
    })
  }

  for (let i = 0; i < startPad; i++) {
    const day = prevDays - startPad + i + 1
    const prev = month === 0 ? 11 : month - 1
    const prevYear = month === 0 ? year - 1 : year
    pushCell(day, false, prevYear, prev)
  }
  for (let day = 1; day <= daysInMonth; day++) {
    pushCell(day, true, year, month)
  }
  let nextDay = 1
  while (cells.length % 7 !== 0) {
    const next = month === 11 ? 0 : month + 1
    const nextYear = month === 11 ? year + 1 : year
    pushCell(nextDay, false, nextYear, next)
    nextDay += 1
  }
  return { year, month: month + 1, cells }
}
