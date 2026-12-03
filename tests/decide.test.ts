import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DECIDE_OPTIONS,
  normalizeDecideOptions,
  pickDecideIndex,
  wheelRotationForIndex,
  wheelSpinDelta,
  wheelTargetRotation
} from '../src/shared/decide'

describe('decide wheel', () => {
  it('falls back to defaults when too few options', () => {
    expect(normalizeDecideOptions([])).toEqual([...DEFAULT_DECIDE_OPTIONS])
    expect(normalizeDecideOptions(['只一个'])).toEqual([...DEFAULT_DECIDE_OPTIONS])
  })

  it('trims, dedupes and caps labels', () => {
    expect(normalizeDecideOptions([' 火锅 ', '火锅', '烧烤烧烤烧烤烧烤烧烤烧烤烧烤', ''])).toEqual([
      '火锅',
      '烧烤烧烤烧烤烧烤烧烤烧烤烧烤'.slice(0, 12)
    ])
  })

  it('picks a stable index from random unit interval', () => {
    expect(pickDecideIndex(4, () => 0)).toBe(0)
    expect(pickDecideIndex(4, () => 0.249)).toBe(0)
    expect(pickDecideIndex(4, () => 0.25)).toBe(1)
    expect(pickDecideIndex(4, () => 0.999)).toBe(3)
  })

  it('aims selected segment center under the top pointer from zero', () => {
    expect(wheelTargetRotation(0, 4)).toBe(315)
    expect(wheelTargetRotation(1, 4)).toBe(225)
    expect(wheelRotationForIndex(0, 4, 1)).toBe(1 * 360 + (360 - 45))
    expect(wheelRotationForIndex(1, 4, 2)).toBe(2 * 360 + (360 - 135))
  })

  it('spins relative to current rotation so later stops stay on center', () => {
    // 先停在 6 等分第 0 扇中心（330°），再转到第 1 扇中心（270°）
    const afterFirst = wheelSpinDelta(0, 6, 0, 1)
    expect((afterFirst % 360 + 360) % 360).toBe(330)
    const delta = wheelSpinDelta(1, 6, afterFirst, 1)
    const final = afterFirst + delta
    expect((final % 360 + 360) % 360).toBe(270)
  })
})
