import { describe, expect, it } from 'vitest'
import {
  buildAlmanacDayDetail,
  constellationOf,
  dayGanZhi,
  monthGanZhi,
  solarTermOnDate,
  yearGanZhi,
  yearZodiac
} from '../src/shared/chinese-calendar'
import { buildMonthGrid, toLunar } from '../src/shared/home-widgets'

describe('chinese calendar', () => {
  it('marks solar terms and prefers them in month cells', () => {
    const daxue = new Date(2026, 11, 7)
    const dongzhi = new Date(2026, 11, 22)
    expect(solarTermOnDate(daxue)).toBe('大雪')
    expect(solarTermOnDate(dongzhi)).toBe('冬至')

    const grid = buildMonthGrid(new Date(2026, 11, 1), {
      includeLunar: true,
      today: new Date(2026, 11, 2)
    })
    const termCells = grid.cells.filter((cell) => cell.inMonth && cell.isSolarTerm)
    expect(termCells.map((cell) => cell.subText)).toEqual(expect.arrayContaining(['大雪', '冬至']))
    const day2 = grid.cells.find((cell) => cell.inMonth && cell.day === 2)
    expect(day2?.subText).toMatch(/廿/)
    expect(day2?.isSolarTerm).toBeFalsy()
  })

  it('builds day detail with lunar, gan-zhi, zodiac and constellation', () => {
    const date = new Date(2026, 11, 2)
    const lunar = toLunar(date)
    expect(lunar?.label).toContain('十月')
    expect(lunar?.label).toContain('廿四')
    expect(yearGanZhi(date)).toBe('丙午')
    expect(yearZodiac(date)).toBe('马')
    expect(monthGanZhi(date)).toBe('己亥')
    expect(dayGanZhi(date)).toBe('庚戌')
    expect(constellationOf(date)).toBe('射手座')

    const detail = buildAlmanacDayDetail(date, lunar?.label)
    expect(detail.solarLabel).toBe('2026-12-02')
    expect(detail.weekdayLabel).toBe('周三')
    expect(detail.ganZhiLine).toContain('丙午（马）年')
    expect(detail.ganZhiLine).toContain('己亥月')
    expect(detail.constellation).toBe('射手座')
  })
})
