import { join } from 'node:path'
import { app } from 'electron'
import { fetchHotList } from './hot-search-service'
import { JsonFileStore } from './json-file-store'
import { fetchWeatherByCity } from './weather-service'
import {
  HOT_SOURCE_DEFS,
  type HotSourceId,
  type WeatherSnapshot
} from '../shared/home-feed'
import {
  HOT_CACHE_TTL_MS,
  HOME_FEED_CACHE_FILE,
  WEATHER_CACHE_TTL_MS,
  defaultHomeFeedCacheState,
  isFresh,
  normalizeHomeFeedCacheState,
  weatherProviderLabel,
  type FeedProvider,
  type HotFeedView,
  type HomeFeedCacheState,
  type WeatherFeedView
} from '../shared/home-feed-cache'

function hotSourceLabel(id: HotSourceId): string {
  return HOT_SOURCE_DEFS.find((item) => item.id === id)?.label ?? id
}

export class HomeFeedCache {
  private readonly store: JsonFileStore<HomeFeedCacheState>
  private readonly weatherInflight = new Map<string, Promise<WeatherFeedView>>()
  private readonly hotInflight = new Map<string, Promise<HotFeedView>>()

  constructor(filePath?: string) {
    this.store = new JsonFileStore<HomeFeedCacheState>({
      filePath: filePath ?? join(app.getPath('userData'), HOME_FEED_CACHE_FILE),
      version: 1,
      createDefault: defaultHomeFeedCacheState,
      migrate: (raw) => normalizeHomeFeedCacheState(raw)
    })
  }

  async getWeather(city: string, options?: { force?: boolean }): Promise<WeatherFeedView> {
    const key = String(city ?? '').trim() || '北京'
    const cached = this.store.get().weather[key]
    const missingDetail = !cached?.data.hours?.length
    if (!options?.force && cached && !missingDetail && isFresh(cached.fetchedAt, WEATHER_CACHE_TTL_MS)) {
      return {
        ok: true,
        data: cached.data,
        meta: {
          source: weatherProviderLabel(cached.provider),
          provider: cached.provider,
          fetchedAt: cached.fetchedAt,
          fromCache: true,
          stale: false
        }
      }
    }

    const existing = this.weatherInflight.get(key)
    if (existing) {
      return existing
    }
    const promise = this.refreshWeather(key, cached?.data, cached?.provider, cached?.fetchedAt)
    this.weatherInflight.set(key, promise)
    try {
      return await promise
    } finally {
      this.weatherInflight.delete(key)
    }
  }

  async getHotList(source: HotSourceId, options?: { force?: boolean }): Promise<HotFeedView> {
    const cached = this.store.get().hot[source]
    if (!options?.force && cached && isFresh(cached.fetchedAt, HOT_CACHE_TTL_MS)) {
      return {
        ok: true,
        source,
        items: cached.items,
        meta: {
          source: hotSourceLabel(source),
          provider: source,
          fetchedAt: cached.fetchedAt,
          fromCache: true,
          stale: false
        }
      }
    }

    const existing = this.hotInflight.get(source)
    if (existing) {
      return existing
    }
    const promise = this.refreshHot(source, cached?.items, cached?.fetchedAt)
    this.hotInflight.set(source, promise)
    try {
      return await promise
    } finally {
      this.hotInflight.delete(source)
    }
  }

  private async refreshWeather(
    key: string,
    previous?: WeatherSnapshot,
    previousProvider?: FeedProvider,
    previousFetchedAt?: number
  ): Promise<WeatherFeedView> {
    try {
      const result = await fetchWeatherByCity(key)
      if (result.ok) {
        const provider = result.provider
        const fetchedAt = Date.now()
        this.store.update((state) => ({
          ...state,
          weather: {
            ...state.weather,
            [key]: { key, data: result.data, provider, fetchedAt }
          }
        }))
        return {
          ok: true,
          data: result.data,
          meta: {
            source: weatherProviderLabel(provider),
            provider,
            fetchedAt,
            fromCache: false,
            stale: false
          }
        }
      }
      if (previous) {
        return {
          ok: true,
          data: previous,
          message: result.message,
          meta: {
            source: weatherProviderLabel(previousProvider ?? 'cache'),
            provider: previousProvider ?? 'cache',
            fetchedAt: previousFetchedAt ?? previous.updatedAt,
            fromCache: true,
            stale: true,
            error: result.message
          }
        }
      }
      return {
        ok: false,
        message: result.message,
        meta: {
          source: '天气',
          provider: 'unknown',
          fetchedAt: 0,
          fromCache: false,
          stale: false,
          error: result.message
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '天气获取失败'
      if (previous) {
        return {
          ok: true,
          data: previous,
          message,
          meta: {
            source: weatherProviderLabel(previousProvider ?? 'cache'),
            provider: previousProvider ?? 'cache',
            fetchedAt: previousFetchedAt ?? previous.updatedAt,
            fromCache: true,
            stale: true,
            error: message
          }
        }
      }
      return {
        ok: false,
        message,
        meta: {
          source: '天气',
          provider: 'unknown',
          fetchedAt: 0,
          fromCache: false,
          stale: false,
          error: message
        }
      }
    }
  }

  private async refreshHot(
    source: HotSourceId,
    previous?: HotFeedView['items'],
    previousFetchedAt?: number
  ): Promise<HotFeedView> {
    try {
      const result = await fetchHotList(source)
      if (result.ok) {
        const fetchedAt = Date.now()
        this.store.update((state) => ({
          ...state,
          hot: {
            ...state.hot,
            [source]: { key: source, items: result.items, fetchedAt }
          }
        }))
        return {
          ok: true,
          source,
          items: result.items,
          meta: {
            source: hotSourceLabel(source),
            provider: source,
            fetchedAt,
            fromCache: false,
            stale: false
          }
        }
      }
      if (previous && previous.length > 0) {
        return {
          ok: true,
          source,
          items: previous,
          message: result.message,
          meta: {
            source: hotSourceLabel(source),
            provider: source,
            fetchedAt: previousFetchedAt ?? 0,
            fromCache: true,
            stale: true,
            error: result.message
          }
        }
      }
      return {
        ok: false,
        source,
        items: [],
        message: result.message,
        meta: {
          source: hotSourceLabel(source),
          provider: source,
          fetchedAt: 0,
          fromCache: false,
          stale: false,
          error: result.message
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '热搜加载失败'
      if (previous && previous.length > 0) {
        return {
          ok: true,
          source,
          items: previous,
          message,
          meta: {
            source: hotSourceLabel(source),
            provider: source,
            fetchedAt: previousFetchedAt ?? 0,
            fromCache: true,
            stale: true,
            error: message
          }
        }
      }
      return {
        ok: false,
        source,
        items: [],
        message,
        meta: {
          source: hotSourceLabel(source),
          provider: source,
          fetchedAt: 0,
          fromCache: false,
          stale: false,
          error: message
        }
      }
    }
  }
}
