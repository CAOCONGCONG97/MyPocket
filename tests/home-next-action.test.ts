import { describe, expect, it } from 'vitest'
import { marksForDateKey, pickTodayNextAction } from '../src/shared/home-next-action'

describe('pickTodayNextAction', () => {
  it('prefers the soonest rest or countdown', () => {
    const now = new Date(2026, 11, 2, 10, 0, 0)
    const next = pickTodayNextAction({
      restEnabled: true,
      phase: 'working',
      workRemainingMs: 30 * 60 * 1000,
      countdowns: [
        {
          id: 'c1',
          kind: 'countdown',
          title: '开会',
          targetIso: '2026-12-02T10:20'
        },
        {
          id: 'c2',
          kind: 'offwork',
          title: '下班',
          dailyTime: '18:00'
        }
      ],
      now
    })
    expect(next?.kind).toBe('countdown')
    expect(next?.title).toBe('开会')
  })

  it('marks anniversary and countdown on calendar day', () => {
    const marks = marksForDateKey(
      '2026-12-2',
      [
        { id: 'a', kind: 'anniversary', title: '在一起', anniversaryDate: '2020-12-02' },
        { id: 'c', kind: 'countdown', title: '发布', targetIso: '2026-12-02T20:00' }
      ],
      { todayKey: '2026-12-2', hasRestToday: true }
    )
    expect(marks.kinds).toContain('anniversary')
    expect(marks.kinds).toContain('countdown')
    expect(marks.count).toBeGreaterThanOrEqual(3)
  })
})
