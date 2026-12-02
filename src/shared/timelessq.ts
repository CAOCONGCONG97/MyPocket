/** timelessq.com 公共接口的纯解析与类型（节假日 / 历史上的今天 / 食物）。 */

export const TIMELESSQ_BASE = 'https://api.timelessq.com'
export const TIMELESSQ_CACHE_FILE = 'timelessq-cache.json'

export type LegalHolidayRange = {
  name: string
  start: string
  end: string
  work: string[]
  length: number
}

export type DayHolidayMark = {
  name: string
  kind: 'rest' | 'work'
}

export type HistoryEventItem = {
  date: string
  year: number
  type: 'event' | 'birth' | 'death' | string
  title: string
}

export type FoodNutritionItem = {
  id: string
  name: string
  energyKcal: number | null
  proteinG: number | null
  fatG: number | null
  carbohydrateG: number | null
  fiberG: number | null
  summary: string
}

export type FoodRecipeItem = {
  id: string
  name: string
  description: string
  taste: string
  method: string
  duration: number | null
  difficulty: number | null
  ingredients: string[]
  steps: string[]
}

export type TimelessqPage<T> = {
  count: number
  totalPages: number
  pageSize: number
  currentPage: number
  items: T[]
}

export type TimelessqCacheState = {
  holidaysByYear: Record<string, { fetchedAt: number; ranges: LegalHolidayRange[] }>
  historyByDate: Record<string, { fetchedAt: number; items: HistoryEventItem[] }>
  nutritionByKey: Record<string, { fetchedAt: number; page: TimelessqPage<FoodNutritionItem> }>
  recipeByKey: Record<string, { fetchedAt: number; page: TimelessqPage<FoodRecipeItem> }>
}

export function defaultTimelessqCacheState(): TimelessqCacheState {
  return {
    holidaysByYear: {},
    historyByDate: {},
    nutritionByKey: {},
    recipeByKey: {}
  }
}

export function normalizeTimelessqCacheState(raw: unknown): TimelessqCacheState {
  const base = defaultTimelessqCacheState()
  if (!raw || typeof raw !== 'object') {
    return base
  }
  const record = raw as Partial<TimelessqCacheState>
  return {
    holidaysByYear:
      record.holidaysByYear && typeof record.holidaysByYear === 'object'
        ? (record.holidaysByYear as TimelessqCacheState['holidaysByYear'])
        : {},
    historyByDate:
      record.historyByDate && typeof record.historyByDate === 'object'
        ? (record.historyByDate as TimelessqCacheState['historyByDate'])
        : {},
    nutritionByKey:
      record.nutritionByKey && typeof record.nutritionByKey === 'object'
        ? (record.nutritionByKey as TimelessqCacheState['nutritionByKey'])
        : {},
    recipeByKey:
      record.recipeByKey && typeof record.recipeByKey === 'object'
        ? (record.recipeByKey as TimelessqCacheState['recipeByKey'])
        : {}
  }
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function parseLegalHolidayRanges(raw: unknown): LegalHolidayRange[] {
  if (!raw || typeof raw !== 'object') {
    return []
  }
  const root = raw as { errno?: unknown; data?: unknown }
  if (Number(root.errno) !== 0 || !Array.isArray(root.data)) {
    return []
  }
  const ranges: LegalHolidayRange[] = []
  for (const item of root.data) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const name = String(row.name ?? '').trim()
    const start = String(row.start ?? '').trim()
    const end = String(row.end ?? '').trim()
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      continue
    }
    const work = Array.isArray(row.work)
      ? row.work.map((d) => String(d).trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      : []
    ranges.push({
      name,
      start,
      end,
      work,
      length: Number(row.length) || 0
    })
  }
  return ranges
}

function eachIsoDate(startIso: string, endIso: string): string[] {
  const [ys, ms, ds] = startIso.split('-').map(Number)
  const [ye, me, de] = endIso.split('-').map(Number)
  const cursor = new Date(ys!, ms! - 1, ds!)
  const end = new Date(ye!, me! - 1, de!)
  const out: string[] = []
  while (cursor.getTime() <= end.getTime()) {
    out.push(
      `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`
    )
    cursor.setDate(cursor.getDate() + 1)
  }
  return out
}

/** ISO YYYY-MM-DD → 本地 dateKey YYYY-M-D */
export function isoToDateKey(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${y}-${m}-${d}`
}

export function expandHolidayMarks(ranges: LegalHolidayRange[]): Record<string, DayHolidayMark> {
  const marks: Record<string, DayHolidayMark> = {}
  for (const range of ranges) {
    for (const iso of eachIsoDate(range.start, range.end)) {
      marks[isoToDateKey(iso)] = { name: range.name, kind: 'rest' }
    }
    for (const iso of range.work) {
      marks[isoToDateKey(iso)] = { name: `${range.name}调休`, kind: 'work' }
    }
  }
  return marks
}

export function toHistoryDateParam(dateKey: string): string | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(dateKey ?? '').trim())
  if (!match) return null
  const m = Number(match[2])
  const d = Number(match[3])
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function parseHistoryEvents(raw: unknown): HistoryEventItem[] {
  if (!raw || typeof raw !== 'object') return []
  const root = raw as { errno?: unknown; data?: unknown }
  if (Number(root.errno) !== 0 || !Array.isArray(root.data)) return []
  const items: HistoryEventItem[] = []
  for (const item of root.data) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const title = String(row.title ?? '').trim()
    if (!title) continue
    items.push({
      date: String(row.date ?? ''),
      year: Number(row.year) || 0,
      type: String(row.type ?? 'event'),
      title
    })
  }
  return items
}

export function parseNutritionPage(raw: unknown): TimelessqPage<FoodNutritionItem> {
  const empty: TimelessqPage<FoodNutritionItem> = {
    count: 0,
    totalPages: 0,
    pageSize: 10,
    currentPage: 1,
    items: []
  }
  if (!raw || typeof raw !== 'object') return empty
  const root = raw as { errno?: unknown; data?: unknown }
  if (Number(root.errno) !== 0 || !root.data || typeof root.data !== 'object') return empty
  const page = root.data as Record<string, unknown>
  const list = Array.isArray(page.data) ? page.data : []
  const items: FoodNutritionItem[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const name = String(row.name ?? '').trim()
    if (!name) continue
    const energyKcal = asNumber(row.energyKcal)
    const proteinG = asNumber(row.proteinG)
    const fatG = asNumber(row.fatG)
    const carbohydrateG = asNumber(row.carbohydrateG)
    const fiberG = asNumber(row.fiberG)
    const parts = [
      energyKcal == null ? null : `能量 ${energyKcal} kcal`,
      proteinG == null ? null : `蛋白 ${proteinG}g`,
      fatG == null ? null : `脂肪 ${fatG}g`,
      carbohydrateG == null ? null : `碳水 ${carbohydrateG}g`
    ].filter(Boolean)
    items.push({
      id: String(row._id ?? name),
      name,
      energyKcal,
      proteinG,
      fatG,
      carbohydrateG,
      fiberG,
      summary: parts.length > 0 ? `每100g · ${parts.join(' · ')}` : '每100g 可食部'
    })
  }
  return {
    count: Number(page.count) || items.length,
    totalPages: Number(page.totalPages) || 1,
    pageSize: Number(page.pageSize) || items.length || 10,
    currentPage: Number(page.currentPage) || 1,
    items
  }
}

export function parseRecipePage(raw: unknown): TimelessqPage<FoodRecipeItem> {
  const empty: TimelessqPage<FoodRecipeItem> = {
    count: 0,
    totalPages: 0,
    pageSize: 10,
    currentPage: 1,
    items: []
  }
  if (!raw || typeof raw !== 'object') return empty
  const root = raw as { errno?: unknown; data?: unknown }
  if (Number(root.errno) !== 0 || !root.data || typeof root.data !== 'object') return empty
  const page = root.data as Record<string, unknown>
  const list = Array.isArray(page.data) ? page.data : []
  const items: FoodRecipeItem[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const name = String(row.name ?? '').trim()
    if (!name) continue
    const ingredients = Array.isArray(row.ingredients)
      ? row.ingredients
          .map((ing) => {
            if (!ing || typeof ing !== 'object') return ''
            const rec = ing as Record<string, unknown>
            const n = String(rec.name ?? '').trim()
            const amount = String(rec.amount ?? '').trim()
            return amount ? `${n} ${amount}` : n
          })
          .filter(Boolean)
      : []
    const steps = Array.isArray(row.steps)
      ? row.steps
          .map((step) => {
            if (!step || typeof step !== 'object') return ''
            return String((step as Record<string, unknown>).text ?? '').trim()
          })
          .filter(Boolean)
      : []
    items.push({
      id: String(row._id ?? name),
      name,
      description: String(row.description ?? '').trim(),
      taste: String(row.taste ?? '').trim() || '—',
      method: String(row.method ?? '').trim() || '—',
      duration: asNumber(row.duration),
      difficulty: asNumber(row.difficulty),
      ingredients,
      steps
    })
  }
  return {
    count: Number(page.count) || items.length,
    totalPages: Number(page.totalPages) || 1,
    pageSize: Number(page.pageSize) || items.length || 10,
    currentPage: Number(page.currentPage) || 1,
    items
  }
}

export function formatHistoryYear(year: number): string {
  if (year < 0) return `公元前${Math.abs(year)}年`
  if (year === 0) return '公元元年前'
  return `${year}年`
}

export function historyTypeLabel(type: string): string {
  if (type === 'birth') return '出生'
  if (type === 'death') return '逝世'
  return '事件'
}
