import { join } from 'node:path'
import { app } from 'electron'
import { JsonFileStore } from './json-file-store'
import { fetchRemoteAlmanacDay, resolveAlmanacConfig } from './almanac-service'
import {
  ALMANAC_CACHE_FILE,
  defaultAlmanacCacheState,
  normalizeAlmanacCacheState,
  normalizeDateKey,
  pruneAlmanacCache,
  type AlmanacDayView,
  type AlmanacCacheState,
  type AlmanacRemoteDay
} from '../shared/almanac-remote'

export class AlmanacDayCache {
  private readonly store: JsonFileStore<AlmanacCacheState>
  private readonly inflight = new Map<string, Promise<AlmanacDayView>>()

  constructor(filePath?: string) {
    this.store = new JsonFileStore<AlmanacCacheState>({
      filePath: filePath ?? join(app.getPath('userData'), ALMANAC_CACHE_FILE),
      version: 1,
      createDefault: defaultAlmanacCacheState,
      migrate: (raw) => normalizeAlmanacCacheState(raw)
    })
  }

  async getDay(dateKeyInput: string, options?: { force?: boolean }): Promise<AlmanacDayView> {
    const dateKey = normalizeDateKey(dateKeyInput)
    if (!dateKey) {
      return { ok: false, dateKey: String(dateKeyInput ?? ''), remote: null, fromCache: false, message: '日期无效' }
    }

    const cached = this.store.get().days[dateKey]
    if (!options?.force && cached) {
      return { ok: true, dateKey, remote: cached, fromCache: true }
    }

    const existing = this.inflight.get(dateKey)
    if (existing) {
      return existing
    }
    const promise = this.refresh(dateKey, cached)
    this.inflight.set(dateKey, promise)
    try {
      return await promise
    } finally {
      this.inflight.delete(dateKey)
    }
  }

  private async refresh(
    dateKey: string,
    previous?: AlmanacRemoteDay
  ): Promise<AlmanacDayView> {
    try {
      const remote = await fetchRemoteAlmanacDay(dateKey, resolveAlmanacConfig())
      const next = pruneAlmanacCache({
        days: {
          ...this.store.get().days,
          [dateKey]: remote
        }
      })
      this.store.set(next)
      return { ok: true, dateKey, remote, fromCache: false }
    } catch (error) {
      if (previous) {
        return {
          ok: true,
          dateKey,
          remote: previous,
          fromCache: true,
          message: error instanceof Error ? error.message : '黄历刷新失败，已用缓存'
        }
      }
      return {
        ok: false,
        dateKey,
        remote: null,
        fromCache: false,
        message: error instanceof Error ? error.message : '黄历获取失败'
      }
    }
  }
}
