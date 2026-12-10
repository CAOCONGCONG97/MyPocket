import type { HotItem, HotSourceId, WeatherSnapshot } from './home-feed'

export const WEATHER_CACHE_TTL_MS = 45 * 60 * 1000
export const HOT_CACHE_TTL_MS = 10 * 60 * 1000
export const HOME_FEED_CACHE_FILE = 'home-feed-cache.json'

export type FeedProvider = 'met.no' | 'wttr.in' | 'open-meteo' | HotSourceId | 'cache' | 'unknown'

export type FeedMeta = {
  source: string
  provider: FeedProvider
  fetchedAt: number
  fromCache: boolean
  stale: boolean
  error?: string
}

export type WeatherFeedView = {
  ok: boolean
  data?: WeatherSnapshot
  message?: string
  meta: FeedMeta
}

export type HotFeedView = {
  ok: boolean
  source: HotSourceId
  items: HotItem[]
  message?: string
  meta: FeedMeta
}

export type WeatherCacheEntry = {
  key: string
  data: WeatherSnapshot
  provider: FeedProvider
  fetchedAt: number
}

export type HotCacheEntry = {
  key: HotSourceId
  items: HotItem[]
  fetchedAt: number
}

export type HomeFeedCacheState = {
  weather: Record<string, WeatherCacheEntry>
  hot: Partial<Record<HotSourceId, HotCacheEntry>>
}

export function defaultHomeFeedCacheState(): HomeFeedCacheState {
  return { weather: {}, hot: {} }
}

export function normalizeHomeFeedCacheState(raw: unknown): HomeFeedCacheState {
  const fallback = defaultHomeFeedCacheState()
  if (!raw || typeof raw !== 'object') {
    return fallback
  }
  const record = raw as Record<string, unknown>
  const weather: HomeFeedCacheState['weather'] = {}
  const weatherRaw = record.weather && typeof record.weather === 'object' ? (record.weather as Record<string, unknown>) : {}
  for (const [key, value] of Object.entries(weatherRaw)) {
    if (!value || typeof value !== 'object') {
      continue
    }
    const entry = value as Record<string, unknown>
    const data = entry.data
    const fetchedAt = Number(entry.fetchedAt)
    if (!data || typeof data !== 'object' || !Number.isFinite(fetchedAt)) {
      continue
    }
    weather[key] = {
      key,
      data: data as WeatherSnapshot,
      provider: (String(entry.provider ?? 'cache') as FeedProvider) || 'cache',
      fetchedAt
    }
  }
  const hot: HomeFeedCacheState['hot'] = {}
  const hotRaw = record.hot && typeof record.hot === 'object' ? (record.hot as Record<string, unknown>) : {}
  for (const [key, value] of Object.entries(hotRaw)) {
    if (!value || typeof value !== 'object') {
      continue
    }
    const entry = value as Record<string, unknown>
    const items = Array.isArray(entry.items) ? (entry.items as HotItem[]) : null
    const fetchedAt = Number(entry.fetchedAt)
    if (!items || !Number.isFinite(fetchedAt)) {
      continue
    }
    hot[key as HotSourceId] = { key: key as HotSourceId, items, fetchedAt }
  }
  return { weather, hot }
}

export function isFresh(fetchedAt: number, ttlMs: number, now = Date.now()): boolean {
  return Number.isFinite(fetchedAt) && now - fetchedAt <= ttlMs
}

export function formatFeedClock(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) {
    return '--:--'
  }
  const date = new Date(ts)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function weatherProviderLabel(provider: FeedProvider): string {
  if (provider === 'met.no') {
    return 'met.no'
  }
  if (provider === 'wttr.in') {
    return 'wttr.in'
  }
  if (provider === 'open-meteo') {
    return 'open-meteo'
  }
  return '天气'
}
