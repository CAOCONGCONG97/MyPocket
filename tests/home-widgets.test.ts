import { describe, expect, it } from 'vitest'
import {
  buildMonthGrid,
  defaultCountdownTarget,
  formatClockDate,
  formatClockTime,
  formatCountdownRemaining,
  normalizeHomeWidgets,
  toLunar
} from '../src/shared/home-widgets'

describe('home widgets', () => {
  it('formats clock time and date with weekday', () => {
    const now = new Date(2026, 11, 1, 15, 4, 9)
    expect(formatClockTime(now)).toBe('15:04:09')
    expect(formatClockDate(now)).toContain('12月1日 星期二')
    expect(formatClockDate(now)).toContain('农历')
  })

  it('builds a month grid that highlights today', () => {
    const now = new Date(2026, 11, 1, 12, 0, 0)
    const grid = buildMonthGrid(now)
    expect(grid.month).toBe(12)
    expect(grid.cells.some((cell) => cell.isToday && cell.day === 1 && cell.inMonth)).toBe(true)
    expect(grid.cells.length % 7).toBe(0)
  })

  it('formats countdown remaining and defaults target after now', () => {
    const now = new Date(2026, 11, 1, 10, 0, 0)
    const later = new Date(2026, 11, 1, 18, 0, 0)
    expect(formatCountdownRemaining(later.toISOString(), now)).toContain('小时')
    expect(formatCountdownRemaining(now.toISOString(), later)).toBe('已到点')
    expect(defaultCountdownTarget(now).startsWith('2026-12-01T18:00')).toBe(true)
  })

  it('normalizes saved countdown and converts a known lunar day', () => {
    const state = normalizeHomeWidgets({
      countdown: { title: ' 距离春节还有 ', targetIso: '2026-02-17T00:00' }
    })
    expect(state.countdown.title).toBe('距离春节还有')
    const lunar = toLunar(new Date(2026, 1, 17))
    expect(lunar?.label).toMatch(/^农历/)
  })
})
