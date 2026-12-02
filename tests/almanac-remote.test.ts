import { describe, expect, it } from 'vitest'
import {
  normalizeDateKey,
  parseTimelessqPayload,
  pruneAlmanacCache,
  resolveAlmanacRuntimeConfig,
  splitAlmanacItems,
  toIsoDateKey
} from '../src/shared/almanac-remote'

describe('almanac remote helpers', () => {
  it('normalizes date keys and splits yi/ji text', () => {
    expect(normalizeDateKey('2026-12-02')).toBe('2026-12-2')
    expect(toIsoDateKey('2026-12-2')).toBe('2026-12-02')
    expect(splitAlmanacItems('祭祀.理发 置产')).toEqual(['祭祀', '理发', '置产'])
    expect(splitAlmanacItems('无')).toEqual([])
  })

  it('parses timelessq payload into yi/ji', () => {
    const day = parseTimelessqPayload(
      {
        errno: 0,
        data: {
          almanac: {
            yi: '祭祀 理发 置产',
            ji: '嫁娶 入宅',
            chong: '生肖冲(甲辰)龙',
            sha: '煞北',
            pengzubaiji: ['甲不开仓', '戌不吃犬'],
            jishenfangwei: { xi: '西北', cai: '正东' }
          }
        }
      },
      '2026-12-2'
    )
    expect(day?.yi).toEqual(['祭祀', '理发', '置产'])
    expect(day?.ji).toEqual(['嫁娶', '入宅'])
    expect(day?.chong).toContain('龙')
    expect(day?.pengzu).toContain('甲不开仓')
    expect(day?.provider).toBe('timelessq')
  })

  it('prunes old cache entries and prefers env config', () => {
    const now = Date.UTC(2026, 11, 2)
    const pruned = pruneAlmanacCache(
      {
        days: {
          '2026-12-2': {
            dateKey: '2026-12-2',
            yi: ['祭祀'],
            ji: [],
            source: 'timelessq.com',
            provider: 'timelessq',
            fetchedAt: now
          },
          '2025-1-1': {
            dateKey: '2025-1-1',
            yi: [],
            ji: [],
            source: 'timelessq.com',
            provider: 'timelessq',
            fetchedAt: now - 100 * 86400000
          }
        }
      },
      45,
      now
    )
    expect(Object.keys(pruned.days)).toEqual(['2026-12-2'])

    expect(
      resolveAlmanacRuntimeConfig(
        { MYPOCKET_ALMANAC_PROVIDER: 'tianapi', MYPOCKET_ALMANAC_KEY: 'abc' },
        { provider: 'juhe', apiKey: 'local' }
      )
    ).toEqual({ provider: 'tianapi', apiKey: 'abc', endpoint: undefined })
  })
})
