import { describe, expect, it } from 'vitest'
import {
  expandHolidayMarks,
  formatHistoryYear,
  historyTypeLabel,
  parseHistoryEvents,
  parseLegalHolidayRanges,
  parseNutritionPage,
  parseRecipePage,
  toHistoryDateParam
} from '../src/shared/timelessq'

describe('timelessq parsers', () => {
  it('expands holiday rest ranges and work days into cell marks', () => {
    const ranges = parseLegalHolidayRanges({
      errno: 0,
      data: [
        {
          name: '国庆节',
          start: '2026-10-01',
          end: '2026-10-03',
          work: ['2026-09-27'],
          length: 3
        }
      ]
    })
    expect(ranges).toHaveLength(1)
    const marks = expandHolidayMarks(ranges)
    expect(marks['2026-10-1']).toEqual({ name: '国庆节', kind: 'rest' })
    expect(marks['2026-10-3']).toEqual({ name: '国庆节', kind: 'rest' })
    expect(marks['2026-9-27']).toEqual({ name: '国庆节调休', kind: 'work' })
  })

  it('parses history events and maps date params', () => {
    expect(toHistoryDateParam('2026-3-2')).toBe('03-02')
    const items = parseHistoryEvents({
      errno: 0,
      data: [
        { date: '03-02', year: 1969, type: 'event', title: '协和号首飞' },
        { date: '03-02', year: -44, type: 'death', title: '某人' },
        { date: '03-02', year: 1990, type: 'birth', title: '' }
      ]
    })
    expect(items).toHaveLength(2)
    expect(formatHistoryYear(-44)).toBe('公元前44年')
    expect(historyTypeLabel('death')).toBe('逝世')
  })

  it('parses nutrition and recipe pages', () => {
    const nutrition = parseNutritionPage({
      errno: 0,
      data: {
        count: 1,
        totalPages: 1,
        pageSize: 8,
        currentPage: 1,
        data: [
          {
            _id: 'n1',
            name: '鸡蛋',
            energyKcal: 144,
            proteinG: 13,
            fatG: 9,
            carbohydrateG: 2,
            fiberG: 0
          }
        ]
      }
    })
    expect(nutrition.items[0]?.summary).toContain('能量 144 kcal')

    const recipe = parseRecipePage({
      errno: 0,
      data: {
        count: 1,
        totalPages: 1,
        pageSize: 6,
        currentPage: 1,
        data: [
          {
            _id: 'r1',
            name: '番茄炒蛋',
            description: '家常',
            taste: '咸鲜',
            method: '炒',
            duration: 15,
            difficulty: 1,
            ingredients: [{ name: '鸡蛋', amount: '2个' }],
            steps: [{ text: '打蛋' }, { text: '下锅' }]
          }
        ]
      }
    })
    expect(recipe.items[0]?.ingredients[0]).toBe('鸡蛋 2个')
    expect(recipe.items[0]?.steps).toEqual(['打蛋', '下锅'])
  })
})
