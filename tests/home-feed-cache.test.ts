import { describe, expect, it } from 'vitest'
import {
  HOT_CACHE_TTL_MS,
  WEATHER_CACHE_TTL_MS,
  formatFeedClock,
  isFresh,
  normalizeHomeFeedCacheState
} from '../src/shared/home-feed-cache'

describe('home feed cache helpers', () => {
  it('keeps weather and hot TTLs in requested bands', () => {
    expect(WEATHER_CACHE_TTL_MS).toBeGreaterThanOrEqual(30 * 60 * 1000)
    expect(WEATHER_CACHE_TTL_MS).toBeLessThanOrEqual(60 * 60 * 1000)
    expect(HOT_CACHE_TTL_MS).toBeGreaterThanOrEqual(5 * 60 * 1000)
    expect(HOT_CACHE_TTL_MS).toBeLessThanOrEqual(15 * 60 * 1000)
  })

  it('formats update clock and freshness', () => {
    expect(formatFeedClock(new Date(2026, 2, 2, 15, 8).getTime())).toBe('15:08')
    expect(isFresh(Date.now() - 1000, 10_000)).toBe(true)
    expect(isFresh(Date.now() - 20_000, 10_000)).toBe(false)
  })

  it('normalizes persisted cache payload', () => {
    const state = normalizeHomeFeedCacheState({
      weather: {
        北京: {
          data: {
            city: '北京',
            query: '北京',
            temp: 12,
            text: '晴',
            high: 15,
            low: 4,
            days: [],
            updatedAt: 1
          },
          provider: 'met.no',
          fetchedAt: 123
        }
      },
      hot: {
        weibo: { items: [{ rank: 1, title: 'a', url: 'https://example.com' }], fetchedAt: 456 }
      }
    })
    expect(state.weather['北京']?.provider).toBe('met.no')
    expect(state.hot.weibo?.items).toHaveLength(1)
  })
})
