/** 「做个决定」转盘：选项规范化与落点计算。 */

export const DEFAULT_DECIDE_OPTIONS = ['火锅', '烧烤', '日料', '自己做', '点外卖', '再等等'] as const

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

/** 指针在正上方。返回把第 index 扇区中心转到指针下的目标角（0–360，不含整圈）。 */
export function wheelTargetRotation(index: number, count: number): number {
  const n = Math.max(1, Math.floor(count))
  const i = ((Math.floor(index) % n) + n) % n
  const segment = 360 / n
  const centerFromTop = i * segment + segment / 2
  return (360 - centerFromTop + 360) % 360
}

/**
 * 从当前累计旋转角转到目标扇区中心所需的增量（含整圈）。
 * 旧实现把「相对 0° 的目标角」直接累加，连续转动后会停在扇区缝上。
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
