/** 每次进入一次休息前进一张，到末尾再从第一张开始。 */
export function nextRestSceneIndex(current: number, count: number): number {
  const total = Math.floor(count)
  if (total <= 0) {
    return 0
  }
  const normalized = Number.isFinite(current) ? Math.floor(current) : -1
  return (normalized + 1) % total
}
