import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { JsonFileStore } from '../src/main/json-file-store'
import {
  DECIDE_OPTIONS_FILE,
  DEFAULT_DECIDE_OPTIONS,
  defaultDecideOptionsState,
  normalizeDecideOptions,
  normalizeDecideOptionsState,
  pickDecideIndex,
  wheelConicGradient,
  wheelLabelLayout,
  wheelRotationForIndex,
  wheelSpinDelta,
  wheelTargetRotation
} from '../src/shared/decide'

function mod360(deg: number): number {
  return ((deg % 360) + 360) % 360
}

function gradientFrom(gradient: string): number {
  const match = gradient.match(/from (-?\d+(?:\.\d+)?)deg/)
  if (!match) throw new Error(`missing from-angle: ${gradient}`)
  return Number(match[1])
}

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

  it('paints sectors from 12 o clock and stops on that sector center', () => {
    for (let n = 2; n <= 12; n += 1) {
      const from = gradientFrom(wheelConicGradient(n, ['#111111', '#eeeeee']))
      // CSS conic-gradient 的 0deg 是正上方。-90deg 会从 9 点起笔，和停点差 90°。
      expect(from).toBe(0)
      let rotation = 0
      for (let step = 0; step < n + 2; step += 1) {
        const index = (step * 3 + 1) % n
        rotation += wheelSpinDelta(index, n, rotation, 1 + (step % 4))
        const seg = 360 / n
        const atPointer = mod360(-rotation - from)
        const into = atPointer % seg
        const toEdge = Math.min(into, seg - into)
        expect(toEdge).toBeGreaterThan(seg / 2 - 0.05)
        const hit = Math.round((atPointer - seg / 2) / seg)
        expect(((hit % n) + n) % n).toBe(index)
      }
    }
  })

  it('places each label in its own sector, clear of the hub, upright when chosen', () => {
    for (let n = 2; n <= 12; n += 1) {
      let rotation = wheelTargetRotation(0, n)
      const seen = new Set<string>()
      for (let step = 0; step < n; step += 1) {
        const index = (step * 2 + 1) % n
        rotation += wheelSpinDelta(index, n, rotation, 2)
        for (let i = 0; i < n; i += 1) {
          const label = wheelLabelLayout(i, n, rotation)
          const dx = label.left - 50
          const dy = label.top - 50
          const dist = Math.hypot(dx, dy)
          expect(dist).toBeGreaterThan(22)
          expect(dist).toBeLessThan(40)
          const ang = mod360((Math.atan2(dx, -dy) * 180) / Math.PI)
          const seg = 360 / n
          const center = mod360(i * seg + seg / 2)
          expect(Math.min(mod360(ang - center), mod360(center - ang))).toBeLessThan(0.05)
          const screen = mod360(rotation + label.textDeg)
          const tilt = Math.min(screen, 360 - screen)
          expect(tilt).toBeLessThan(0.05)
          seen.add(`${Math.round(label.left)}:${Math.round(label.top)}`)
        }
        expect(seen.size).toBe(n)
        seen.clear()
      }
    }
  })

  it('remembers custom options across restart and stores reset or clear results', () => {
    const custom = normalizeDecideOptions([...DEFAULT_DECIDE_OPTIONS, '奶茶'])
    expect(normalizeDecideOptionsState({ options: custom }).options).toEqual(custom)
    expect(normalizeDecideOptionsState(null).options).toEqual([...DEFAULT_DECIDE_OPTIONS])
    expect(normalizeDecideOptionsState({ options: ['只剩一个'] }).options).toEqual([
      ...DEFAULT_DECIDE_OPTIONS
    ])

    const dir = mkdtempSync(join(tmpdir(), 'decide-options-'))
    const filePath = join(dir, DECIDE_OPTIONS_FILE)
    const openStore = (): JsonFileStore<{ options: string[] }> =>
      new JsonFileStore({
        filePath,
        version: 1,
        createDefault: defaultDecideOptionsState,
        migrate: (raw) => normalizeDecideOptionsState(raw)
      })
    const first = openStore()
    expect(first.get().options).toEqual([...DEFAULT_DECIDE_OPTIONS])
    first.set({ options: custom })
    expect(openStore().get().options).toEqual(custom)
    first.set(normalizeDecideOptionsState({ options: [...DEFAULT_DECIDE_OPTIONS] }))
    expect(openStore().get().options).toEqual([...DEFAULT_DECIDE_OPTIONS])
    rmSync(dir, { recursive: true, force: true })
  })

  it('saves add, delete, reset and clear without touching wheel landing helpers', () => {
    const painter = readFileSync(join(__dirname, '../src/renderer/settings/main.ts'), 'utf8')
    expect(painter).toContain('decideOptionsGet')
    expect(painter).toContain('decideOptionsSave')
    expect(painter).toMatch(/decideAddForm[\s\S]{0,280}commitDecideOptions/)
    expect(painter).toMatch(/decideResetBtn[\s\S]{0,220}commitDecideOptions/)
    expect(painter).toMatch(/decideClearBtn[\s\S]{0,220}commitDecideOptions/)
    expect(painter).toMatch(/remove\.addEventListener\('click'[\s\S]{0,280}commitDecideOptions/)
    expect(painter).toContain('wheelConicGradient')
    expect(painter).toContain('wheelLabelLayout')
    expect(painter).toContain('wheelSpinDelta')
  })

  it('renderer uses the shared gradient and label layout', () => {
    const painter = readFileSync(join(__dirname, '../src/renderer/settings/main.ts'), 'utf8')
    expect(painter).toContain('wheelConicGradient')
    expect(painter).toContain('wheelLabelLayout')
    expect(painter).not.toContain('from -90deg')
    expect(painter).not.toContain('translateY(-38%')
  })
})
