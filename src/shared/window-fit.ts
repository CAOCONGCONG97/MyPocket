/** 主窗口按首页内容高度适配工作区，避免默认出现侧边滚动条。 */

export type FitWindowHeightInput = {
  /** 当前窗口外框高度 */
  currentHeight: number
  /** 渲染内容需要的高度（含页边距） */
  contentHeight: number
  /** 窗口非客户区高度（标题栏等） */
  chromeHeight: number
  /** 显示器工作区高度 */
  workAreaHeight: number
  /** 距工作区上下保留的边距 */
  workMargin?: number
  minHeight?: number
  maxHeight?: number
}

/**
 * 计算应设置的窗口外框高度。
 * - 默认抬高到刚好装下内容
 * - 不超过工作区（小屏时留给滚动兜底）
 * - 若用户已拉得更高，则保留
 */
export function fitWindowHeight(input: FitWindowHeightInput): number {
  const workMargin = input.workMargin ?? 24
  const minHeight = input.minHeight ?? 480
  const maxHeight = input.maxHeight ?? 1400
  const chrome = Math.max(0, Math.round(input.chromeHeight))
  const needed = Math.ceil(input.contentHeight) + chrome
  const screenCap = Math.max(minHeight, Math.floor(input.workAreaHeight - workMargin))
  const fitted = Math.min(needed, screenCap, maxHeight)
  const kept = Math.max(input.currentHeight, fitted)
  return Math.min(Math.max(kept, minHeight), screenCap, maxHeight)
}

export function defaultHomeWindowHeight(): number {
  // 通栏时钟 + 下左倒计时/右日历 + 4 列工具瓷砖，默认一屏展全
  return 780
}
