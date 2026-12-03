import { join } from 'node:path'
import { app } from 'electron'
import { JsonFileStore } from './json-file-store'
import {
  TIMELESSQ_BASE,
  TIMELESSQ_CACHE_FILE,
  defaultTimelessqCacheState,
  expandHolidayMarks,
  normalizeTimelessqCacheState,
  parseHistoryEvents,
  parseLegalHolidayRanges,
  parseNutritionPage,
  parseRecipePage,
  toHistoryDateParam,
  type DayHolidayMark,
  type FoodNutritionItem,
  type FoodRecipeItem,
  type HistoryEventItem,
  type TimelessqCacheState,
  type TimelessqPage
} from '../shared/timelessq'

const UA = 'MyPocket/0.1.79 (+https://github.com/CAOCONGCONG97/MyPocket)'
const YEAR_TTL_MS = 7 * 86400000
const DAY_TTL_MS = 2 * 86400000
const QUERY_TTL_MS = 6 * 3600000

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.json()
}

function isFresh(fetchedAt: number, ttl: number): boolean {
  return Date.now() - fetchedAt < ttl
}

export class TimelessqCache {
  private readonly store: JsonFileStore<TimelessqCacheState>
  private readonly holidayInflight = new Map<number, Promise<Record<string, DayHolidayMark>>>()
  private readonly historyInflight = new Map<string, Promise<HistoryEventItem[]>>()

  constructor(filePath?: string) {
    this.store = new JsonFileStore<TimelessqCacheState>({
      filePath: filePath ?? join(app.getPath('userData'), TIMELESSQ_CACHE_FILE),
      version: 1,
      createDefault: defaultTimelessqCacheState,
      migrate: (raw) => normalizeTimelessqCacheState(raw)
    })
  }

  async getHolidayMarks(
    year: number,
    options?: { force?: boolean }
  ): Promise<{ ok: boolean; marks: Record<string, DayHolidayMark>; fromCache: boolean; message?: string }> {
    const key = String(year)
    const cached = this.store.get().holidaysByYear[key]
    if (!options?.force && cached && isFresh(cached.fetchedAt, YEAR_TTL_MS)) {
      return { ok: true, marks: expandHolidayMarks(cached.ranges), fromCache: true }
    }
    const existing = this.holidayInflight.get(year)
    if (existing) {
      try {
        return { ok: true, marks: await existing, fromCache: false }
      } catch (error) {
        if (cached) {
          return {
            ok: true,
            marks: expandHolidayMarks(cached.ranges),
            fromCache: true,
            message: error instanceof Error ? error.message : '节假日刷新失败'
          }
        }
        return {
          ok: false,
          marks: {},
          fromCache: false,
          message: error instanceof Error ? error.message : '节假日获取失败'
        }
      }
    }

    const promise = (async () => {
      const raw = await fetchJson(`${TIMELESSQ_BASE}/time/holiday?year=${year}`)
      const ranges = parseLegalHolidayRanges(raw)
      if (ranges.length === 0) {
        throw new Error('节假日数据为空')
      }
      const state = this.store.get()
      this.store.set({
        ...state,
        holidaysByYear: {
          ...state.holidaysByYear,
          [key]: { fetchedAt: Date.now(), ranges }
        }
      })
      return expandHolidayMarks(ranges)
    })()
    this.holidayInflight.set(year, promise)
    try {
      const marks = await promise
      return { ok: true, marks, fromCache: false }
    } catch (error) {
      if (cached) {
        return {
          ok: true,
          marks: expandHolidayMarks(cached.ranges),
          fromCache: true,
          message: error instanceof Error ? error.message : '节假日刷新失败'
        }
      }
      return {
        ok: false,
        marks: {},
        fromCache: false,
        message: error instanceof Error ? error.message : '节假日获取失败'
      }
    } finally {
      this.holidayInflight.delete(year)
    }
  }

  async getHistory(
    dateKey: string,
    options?: { force?: boolean }
  ): Promise<{ ok: boolean; items: HistoryEventItem[]; fromCache: boolean; message?: string }> {
    const mmdd = toHistoryDateParam(dateKey)
    if (!mmdd) {
      return { ok: false, items: [], fromCache: false, message: '日期无效' }
    }
    const cached = this.store.get().historyByDate[mmdd]
    if (!options?.force && cached && isFresh(cached.fetchedAt, DAY_TTL_MS)) {
      return { ok: true, items: cached.items, fromCache: true }
    }
    const existing = this.historyInflight.get(mmdd)
    if (existing) {
      try {
        return { ok: true, items: await existing, fromCache: false }
      } catch (error) {
        if (cached) {
          return {
            ok: true,
            items: cached.items,
            fromCache: true,
            message: error instanceof Error ? error.message : '历史刷新失败'
          }
        }
        return {
          ok: false,
          items: [],
          fromCache: false,
          message: error instanceof Error ? error.message : '历史上的今天获取失败'
        }
      }
    }

    const promise = (async () => {
      const raw = await fetchJson(`${TIMELESSQ_BASE}/time/history?date=${encodeURIComponent(mmdd)}`)
      const items = parseHistoryEvents(raw)
      const state = this.store.get()
      this.store.set({
        ...state,
        historyByDate: {
          ...state.historyByDate,
          [mmdd]: { fetchedAt: Date.now(), items }
        }
      })
      return items
    })()
    this.historyInflight.set(mmdd, promise)
    try {
      return { ok: true, items: await promise, fromCache: false }
    } catch (error) {
      if (cached) {
        return {
          ok: true,
          items: cached.items,
          fromCache: true,
          message: error instanceof Error ? error.message : '历史刷新失败'
        }
      }
      return {
        ok: false,
        items: [],
        fromCache: false,
        message: error instanceof Error ? error.message : '历史上的今天获取失败'
      }
    } finally {
      this.historyInflight.delete(mmdd)
    }
  }

  async searchNutrition(
    keyword: string,
    page = 1
  ): Promise<{ ok: boolean; page: TimelessqPage<FoodNutritionItem>; fromCache: boolean; message?: string }> {
    const q = String(keyword ?? '').trim()
    if (!q) {
      return {
        ok: false,
        page: { count: 0, totalPages: 0, pageSize: 10, currentPage: 1, items: [] },
        fromCache: false,
        message: '请输入食物名称'
      }
    }
    const cacheKey = `${q.toLowerCase()}|${page}`
    const cached = this.store.get().nutritionByKey[cacheKey]
    if (cached && isFresh(cached.fetchedAt, QUERY_TTL_MS)) {
      return { ok: true, page: cached.page, fromCache: true }
    }
    try {
      const url =
        `${TIMELESSQ_BASE}/food/nutrition?keyword=${encodeURIComponent(q)}` +
        `&page=${page}&pageSize=8`
      const parsed = parseNutritionPage(await fetchJson(url))
      const state = this.store.get()
      this.store.set({
        ...state,
        nutritionByKey: {
          ...state.nutritionByKey,
          [cacheKey]: { fetchedAt: Date.now(), page: parsed }
        }
      })
      return { ok: true, page: parsed, fromCache: false }
    } catch (error) {
      if (cached) {
        return {
          ok: true,
          page: cached.page,
          fromCache: true,
          message: error instanceof Error ? error.message : '营养查询失败，已用缓存'
        }
      }
      return {
        ok: false,
        page: { count: 0, totalPages: 0, pageSize: 10, currentPage: 1, items: [] },
        fromCache: false,
        message: error instanceof Error ? error.message : '营养查询失败'
      }
    }
  }

  async searchRecipe(
    keyword: string,
    page = 1
  ): Promise<{ ok: boolean; page: TimelessqPage<FoodRecipeItem>; fromCache: boolean; message?: string }> {
    const q = String(keyword ?? '').trim()
    if (!q) {
      return {
        ok: false,
        page: { count: 0, totalPages: 0, pageSize: 10, currentPage: 1, items: [] },
        fromCache: false,
        message: '请输入菜名或食材'
      }
    }
    const cacheKey = `${q.toLowerCase()}|${page}`
    const cached = this.store.get().recipeByKey[cacheKey]
    if (cached && isFresh(cached.fetchedAt, QUERY_TTL_MS)) {
      return { ok: true, page: cached.page, fromCache: true }
    }
    try {
      const url =
        `${TIMELESSQ_BASE}/food/recipe?keyword=${encodeURIComponent(q)}` +
        `&page=${page}&pageSize=6`
      const parsed = parseRecipePage(await fetchJson(url))
      const state = this.store.get()
      this.store.set({
        ...state,
        recipeByKey: {
          ...state.recipeByKey,
          [cacheKey]: { fetchedAt: Date.now(), page: parsed }
        }
      })
      return { ok: true, page: parsed, fromCache: false }
    } catch (error) {
      if (cached) {
        return {
          ok: true,
          page: cached.page,
          fromCache: true,
          message: error instanceof Error ? error.message : '菜谱查询失败，已用缓存'
        }
      }
      return {
        ok: false,
        page: { count: 0, totalPages: 0, pageSize: 10, currentPage: 1, items: [] },
        fromCache: false,
        message: error instanceof Error ? error.message : '菜谱查询失败'
      }
    }
  }
}
