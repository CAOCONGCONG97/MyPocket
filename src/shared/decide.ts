/** 「做个决定」转盘：选项规范化与落点计算。 */

export const DEFAULT_DECIDE_OPTIONS = ['火锅', '烧烤', '日料', '自己做', '点外卖', '再等等'] as const

/** 转盘选项落在 userData 下这个文件，关页面和重启后还在。 */
export const DECIDE_OPTIONS_FILE = 'decide-options.json'

export type DecideOptionsState = {
  options: string[]
}

export function defaultDecideOptionsState(): DecideOptionsState {
  return { options: [...DEFAULT_DECIDE_OPTIONS] }
}

/** 加入、删除、恢复默认、清空都先规范成当前列表再落盘，少于 2 项时仍回到默认。 */
export function normalizeDecideOptionsState(raw: unknown): DecideOptionsState {
  const record = raw && typeof raw === 'object' ? (raw as { options?: unknown }) : {}
  return { options: normalizeDecideOptions(record.options) }
}

export const DECIDE_OPTION_MAX = 12
export const DECIDE_OPTION_MIN = 2
export const DECIDE_LABEL_MAX = 12

export function normalizeDecideOptions(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of list) {
    const label = String(item ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, DECIDE_LABEL_MAX)
    if (!label || seen.has(label)) continue
    seen.add(label)
    out.push(label)
    if (out.length >= DECIDE_OPTION_MAX) break
  }
  if (out.length >= DECIDE_OPTION_MIN) return out
  return [...DEFAULT_DECIDE_OPTIONS]
}

export function pickDecideIndex(count: number, random: () => number = Math.random): number {
  const n = Math.max(0, Math.floor(count))
  if (n <= 0) return 0
  const r = Number(random())
  const unit = Number.isFinite(r) ? Math.min(Math.max(r, 0), 0.999999) : 0
  return Math.min(n - 1, Math.floor(unit * n))
}

/**
 * CSS `conic-gradient` 的 0deg 在 12 点，角度顺时针增大。
 * -90deg 是 9 点。扇区从指针处起笔，停点才会对准扇区正中。
 */
export const WHEEL_GRADIENT_FROM = 0

/** 选项名中心距圆心的距离，占转盘边长的百分比。圆心按钮大约盖住内侧 10%，外沿在 50%。 */
const LABEL_RADIUS_PERCENT = 30

function sectorCount(count: number): number {
  return Math.max(1, Math.floor(count))
}

function sectorIndex(index: number, count: number): number {
  const n = sectorCount(count)
  return ((Math.floor(index) % n) + n) % n
}

function mod360(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/** 第 index 扇区中心，相对 12 点顺时针的角度（未旋转时）。 */
export function wheelSectorCenter(index: number, count: number): number {
  const n = sectorCount(count)
  const segment = 360 / n
  return WHEEL_GRADIENT_FROM + sectorIndex(index, count) * segment + segment / 2
}

/** 指针在正上方。返回把第 index 扇区中心转到指针下的目标角（0–360，不含整圈）。 */
export function wheelTargetRotation(index: number, count: number): number {
  return mod360(360 - wheelSectorCenter(index, count))
}

/** 与停点共用起点的扇区色带。色标角度相对 from，第 0 扇从 12 点顺时针铺开。 */
export function wheelConicGradient(count: number, colors: readonly string[]): string {
  const n = sectorCount(count)
  const slice = 360 / n
  const palette = colors.length > 0 ? colors : ['#e7eef4']
  const stops: string[] = []
  for (let i = 0; i < n; i += 1) {
    const color = palette[i % palette.length] ?? '#e7eef4'
    stops.push(`${color} ${i * slice}deg ${(i + 1) * slice}deg`)
  }
  return `conic-gradient(from ${WHEEL_GRADIENT_FROM}deg, ${stops.join(', ')})`
}

/**
 * 扇区文字的位置。left/top 是文字中心，相对转盘宽高的百分比。
 * textDeg 抵消转盘旋转，停稳后每个选项名都是水平正向。
 */
export function wheelLabelLayout(
  index: number,
  count: number,
  wheelRotation = 0
): { left: number; top: number; textDeg: number; maxWidthPercent: number } {
  const n = sectorCount(count)
  const center = wheelSectorCenter(index, count)
  const rad = (center * Math.PI) / 180
  const left = 50 + Math.sin(rad) * LABEL_RADIUS_PERCENT
  const top = 50 - Math.cos(rad) * LABEL_RADIUS_PERCENT
  const textDeg = -wheelRotation
  const slice = 360 / n
  const chord = 2 * LABEL_RADIUS_PERCENT * Math.sin((slice * Math.PI) / 360)
  const maxWidthPercent = Math.min(34, Math.max(14, chord * 0.9))
  return { left, top, textDeg, maxWidthPercent }
}

/**
 * 从当前累计旋转角转到目标扇区中心所需的增量（含整圈）。
 * 落点是扇区中心相对 12 点的角度，不是扇区边界，连续转也不会改到缝上。
 */
export function wheelSpinDelta(
  index: number,
  count: number,
  currentRotation: number,
  extraTurns = 5
): number {
  const target = wheelTargetRotation(index, count)
  const current = ((currentRotation % 360) + 360) % 360
  let delta = target - current
  if (delta <= 0) delta += 360
  const turns = Math.max(1, Math.floor(extraTurns))
  return turns * 360 + delta
}

/** @deprecated 等价于从 0° 起转；新代码请用 wheelSpinDelta */
export function wheelRotationForIndex(index: number, count: number, extraTurns = 5): number {
  return wheelSpinDelta(index, count, 0, extraTurns)
}
