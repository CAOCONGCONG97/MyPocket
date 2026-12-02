import { describe, expect, it } from 'vitest'
import {
  anniversaryElapsedDays,
  buildMonthGrid,
  defaultCountdownTarget,
  formatClockDate,
  formatClockTime,
  formatCountdownItem,
  formatCountdownRemaining,
  nextOffworkAt,
  normalizeHomeWidgets,
  HOME_COUNTDOWN_VISIBLE,
  orderCountdownsForHome,
  pickPrimaryCountdown,
  shiftMonth,
  toLunar,
  visibleCountdownsForHome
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

  it('formats three countdown kinds', () => {
    const morning = new Date(2026, 11, 1, 10, 0, 0)
    const evening = new Date(2026, 11, 1, 19, 0, 0)
    const offwork = formatCountdownItem(
      { id: '1', kind: 'offwork', title: '距离下班还有', dailyTime: '18:00' },
      morning
    )
    expect(offwork.value).toContain('小时')
    expect(formatCountdownItem(
      { id: '1', kind: 'offwork', title: '距离下班还有', dailyTime: '18:00' },
      evening
    ).value).toBe('已下班')

    expect(anniversaryElapsedDays('2026-11-01', morning)).toBe(30)
    expect(
      formatCountdownItem(
        { id: '2', kind: 'anniversary', title: '在一起', anniversaryDate: '2026-11-01' },
        morning
      ).value
    ).toBe('已经 30 天')

    const later = new Date(2026, 11, 1, 18, 0, 0)
    expect(formatCountdownRemaining(later.toISOString(), morning)).toContain('小时')
    expect(formatCountdownRemaining(morning.toISOString(), later)).toBe('已到点')
    expect(defaultCountdownTarget(morning).startsWith('2026-12-01T18:00')).toBe(true)
    expect(nextOffworkAt('18:00', evening).passedToday).toBe(true)
  })

  it('migrates legacy countdown and picks the nearest upcoming item', () => {
    const state = normalizeHomeWidgets({
      countdown: { title: ' 距离春节还有 ', targetIso: '2026-02-17T00:00' }
    })
    expect(state.countdowns).toHaveLength(1)
    expect(state.countdowns[0]?.kind).toBe('countdown')
    expect(state.countdowns[0]?.title).toBe('距离春节还有')

    const migratedOffwork = normalizeHomeWidgets({
      countdowns: [{ id: 'a', title: '距离下班还有', targetIso: '2026-12-01T18:00' }]
    })
    expect(migratedOffwork.countdowns[0]?.kind).toBe('offwork')
    expect(migratedOffwork.countdowns[0]?.dailyTime).toBe('18:00')

    const multi = normalizeHomeWidgets({
      countdowns: [
        { id: 'a', kind: 'offwork', title: '距离下班还有', dailyTime: '18:00' },
        { id: 'b', kind: 'anniversary', title: '在一起', anniversaryDate: '2020-01-01' },
        { id: 'c', kind: 'countdown', title: '考试', targetIso: '2026-12-05T00:00' }
      ]
    })
    const now = new Date(2026, 11, 1, 12, 0, 0)
    expect(pickPrimaryCountdown(multi.countdowns, now)?.id).toBe('a')
    expect(orderCountdownsForHome(multi.countdowns, now).map((item) => item.id)).toEqual(['a', 'c', 'b'])
    expect(HOME_COUNTDOWN_VISIBLE).toBe(3)
    expect(visibleCountdownsForHome(multi.countdowns, now).map((item) => item.id)).toEqual(['a', 'c', 'b'])
    expect(
      visibleCountdownsForHome(
        [
          ...multi.countdowns,
          { id: 'd', kind: 'anniversary', title: '另一天', anniversaryDate: '2019-01-01' }
        ],
        now
      ).map((item) => item.id)
    ).toEqual(['a', 'c', 'b'])

    const lunar = toLunar(new Date(2026, 1, 17))
    expect(lunar?.label).toMatch(/^农历/)
  })
})
