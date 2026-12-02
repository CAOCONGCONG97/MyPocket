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

/** 指针在正上方（-90°）。返回最终需要旋转的角度（度，顺时针为正）。 */
export function wheelRotationForIndex(index: number, count: number, extraTurns = 5): number {
  const n = Math.max(1, Math.floor(count))
  const i = ((Math.floor(index) % n) + n) % n
  const segment = 360 / n
  const centerFromTop = i * segment + segment / 2
  const turns = Math.max(1, Math.floor(extraTurns))
  return turns * 360 + (360 - centerFromTop)
}
