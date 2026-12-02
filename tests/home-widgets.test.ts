import { describe, expect, it } from 'vitest'
import {
  buildMonthGrid,
  defaultCountdownTarget,
  formatClockDate,
  formatClockTime,
  formatCountdownRemaining,
  normalizeHomeWidgets,
  pickPrimaryCountdown,
  shiftMonth,
  toLunar
} from '../src/shared/home-widgets'

describe('home widgets', () => {
  it('formats clock time and date with weekday', () => {
    const now = new Date(2026, 11, 1, 15, 4, 9)
    expect(formatClockTime(now)).toBe('15:04:09')
    expect(formatClockDate(now)).toContain('12月1日 星期二')
    expect(formatClockDate(now)).toContain('农历')
  })

  it('builds a month grid that highlights today and can include lunar text', () => {
    const now = new Date(2026, 11, 1, 12, 0, 0)
    const grid = buildMonthGrid(now, { today: now })
    expect(grid.month).toBe(12)
    expect(grid.cells.some((cell) => cell.isToday && cell.day === 1 && cell.inMonth)).toBe(true)
    expect(grid.cells.length % 7).toBe(0)

    const withLunar = buildMonthGrid(now, { includeLunar: true, today: now })
    expect(withLunar.cells.some((cell) => cell.inMonth && Boolean(cell.lunarText))).toBe(true)
    expect(shiftMonth(now, 1).getMonth()).toBe(0)
  })

  it('formats countdown remaining and defaults target after now', () => {
    const now = new Date(2026, 11, 1, 10, 0, 0)
    const later = new Date(2026, 11, 1, 18, 0, 0)
    expect(formatCountdownRemaining(later.toISOString(), now)).toContain('小时')
    expect(formatCountdownRemaining(now.toISOString(), later)).toBe('已到点')
    expect(defaultCountdownTarget(now).startsWith('2026-12-01T18:00')).toBe(true)
  })

  it('migrates legacy countdown and picks the nearest upcoming item', () => {
    const state = normalizeHomeWidgets({
      countdown: { title: ' 距离春节还有 ', targetIso: '2026-02-17T00:00' }
    })
    expect(state.countdowns).toHaveLength(1)
    expect(state.countdowns[0]?.title).toBe('距离春节还有')

    const multi = normalizeHomeWidgets({
      countdowns: [
        { id: 'a', title: '距离下班还有', targetIso: '2026-12-01T18:00' },
        { id: 'b', title: '距离纪念日还有', targetIso: '2026-12-05T00:00' },
        { id: 'c', title: '已过期', targetIso: '2026-11-01T00:00' }
      ]
    })
    const now = new Date(2026, 11, 1, 12, 0, 0)
    expect(pickPrimaryCountdown(multi.countdowns, now)?.id).toBe('a')

    const lunar = toLunar(new Date(2026, 1, 17))
    expect(lunar?.label).toMatch(/^农历/)
  })
})
