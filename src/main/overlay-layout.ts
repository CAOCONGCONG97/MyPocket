export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayLike {
  id: number
  bounds: Rect
}

export interface OverlayPlan {
  create: number[]
  keep: number[]
  remove: number[]
}

/** 每块屏一个遮罩：算出要新建、复用、销毁的显示器 id */
export function planOverlays(displayIds: number[], existingIds: number[]): OverlayPlan {
  const wanted = new Set(displayIds)
  const existing = new Set(existingIds)
  return {
    create: displayIds.filter((id) => !existing.has(id)),
    keep: displayIds.filter((id) => existing.has(id)),
    remove: existingIds.filter((id) => !wanted.has(id))
  }
}

export function coversDisplay(win: Rect, display: Rect): boolean {
  return (
    win.x <= display.x &&
    win.y <= display.y &&
    win.x + win.width >= display.x + display.width &&
    win.y + win.height >= display.y + display.height
  )
}

function contains(rect: Rect, point: { x: number; y: number }): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height
}

/** 鼠标所在的屏拿键盘焦点（用户就在看那块屏），找不到时退回主屏 */
export function pickFocusDisplayId(
  displays: DisplayLike[],
  cursor: { x: number; y: number } | null,
  primaryId: number
): number | null {
  if (displays.length === 0) {
    return null
  }
  const underCursor = cursor ? displays.find((display) => contains(display.bounds, cursor)) : undefined
  if (underCursor) {
    return underCursor.id
  }
  return displays.find((display) => display.id === primaryId)?.id ?? displays[0].id
}

export type OverlayLevel = 'screen-saver' | 'pop-up-menu'

export function overlayLevel(belowShutdownToast: boolean): OverlayLevel {
  return belowShutdownToast ? 'pop-up-menu' : 'screen-saver'
}

/**
 * 遮罩窗口的构造参数。
 * Windows 会把构造时的尺寸裁到工作区（任务栏以上），所以创建后还要 setBounds + setFullScreen 铺满整块屏；
 * thickFrame 关掉，避免系统按可调整大小的窗口重新约束尺寸。
 */
export function overlayWindowOptions(bounds: Rect): Record<string, unknown> {
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    thickFrame: false,
    transparent: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: true,
    fullscreenable: true,
    enableLargerThanScreen: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#0b1220'
  }
}

/** 休息期间每隔这么久重新确认一次置顶、铺满和前台焦点 */
export const OVERLAY_GUARD_INTERVAL_MS = 1000
