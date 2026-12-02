/** 触发模式：固定间隔或累计会话时长 */
export type TriggerMode = 'fixed' | 'cumulative'

/** 引擎阶段 */
export type EnginePhase = 'working' | 'resting' | 'awaitContinue'

export interface EngineConfig {
  triggerMode: TriggerMode
  /** 工作间隔 / 累计阈值（分钟） */
  workMinutes: number
  /** 休息时长（分钟） */
  restMinutes: number
  /** 休息前提醒提前量（分钟），默认 2 */
  preRestWarnMinutes: number
}

export interface EngineSnapshot {
  phase: EnginePhase
  /** 当前工作已累计毫秒 */
  workElapsedMs: number
  /** 距触发休息剩余毫秒；非 working 为 0 */
  workRemainingMs: number
  /** 休息剩余毫秒；非休息阶段为 0 */
  restRemainingMs: number
  /** 是否处于休息前提醒窗口（仍在 working） */
  preRestWarning: boolean
  /** 本段已叠加的延长毫秒 */
  workBonusMs: number
  /** 是否因锁屏/睡眠暂停累计 */
  sessionPaused: boolean
  config: EngineConfig
}

export type EngineListener = (snapshot: EngineSnapshot) => void

export type CancelShutdownScope = 'once' | 'today'

export interface AppSettings {
  triggerMode: TriggerMode
  workMinutes: number
  restMinutes: number
  /** 休息前提醒提前分钟数 */
  preRestWarnMinutes: number
  /** 休息提醒总开关。关闭后不弹休息提醒，也不锁屏。每日关机另算。 */
  restEnabled: boolean
  /** scrypt 哈希串；空表示尚未设置 */
  passwordHash: string
  autoStart: boolean
  dailyShutdownEnabled: boolean
  /** HH:mm */
  shutdownTime: string
  /** 关机前提醒提前分钟数 */
  shutdownWarnMinutes: number
  /** 「当天」取消关机所覆盖的本地日期 YYYY-MM-DD；空表示无 */
  shutdownCancelledDate: string
  /** 是否已取消「下一次」计划关机 */
  shutdownSkipNext: boolean
  /** 被「仅本次取消」覆盖的档期，YYYY-MM-DD@HH:mm；空表示未标记 */
  shutdownSkippedSlot: string
  /**
   * 本机已进入提前提醒窗口、允许到点真正关机的档期 key。
   * 持久化避免安装/重启后丢失「武装」导致到点变成 missedSlot。
   */
  shutdownArmedSlot: string
  /** 推迟关机至该时间戳（ms）；0 表示无推迟 */
  shutdownDeferredUntil: number
}

export const DEFAULT_SETTINGS: AppSettings = {
  triggerMode: 'fixed',
  workMinutes: 60,
  restMinutes: 5,
  preRestWarnMinutes: 2,
  restEnabled: true,
  passwordHash: '',
  autoStart: true,
  dailyShutdownEnabled: false,
  shutdownTime: '23:30',
  shutdownWarnMinutes: 5,
  shutdownCancelledDate: '',
  shutdownSkipNext: false,
  shutdownSkippedSlot: '',
  shutdownArmedSlot: '',
  shutdownDeferredUntil: 0
}

export function settingsToEngineConfig(
  settings: Pick<AppSettings, 'triggerMode' | 'workMinutes' | 'restMinutes' | 'preRestWarnMinutes'>
): EngineConfig {
  return {
    triggerMode: settings.triggerMode,
    workMinutes: Math.max(1, settings.workMinutes),
    restMinutes: Math.max(1, settings.restMinutes),
    preRestWarnMinutes: Math.max(1, settings.preRestWarnMinutes ?? 2)
  }
}

/** 首页休息卡片上的一行状态。 */
export function restHomeLabel(
  snapshot: Pick<EngineSnapshot, 'phase' | 'workRemainingMs' | 'restRemainingMs' | 'sessionPaused'> | null
): string {
  if (!snapshot) {
    return '休息计时未开始'
  }
  if (snapshot.phase === 'resting') {
    return `休息中 · 还剩 ${formatDurationZh(snapshot.restRemainingMs)}`
  }
  if (snapshot.phase === 'awaitContinue') {
    return '休息结束，等待继续工作'
  }
  if (snapshot.sessionPaused) {
    return '计时已暂停'
  }
  return `距下次休息 ${formatDurationZh(snapshot.workRemainingMs)}`
}

export function formatDurationZh(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSec / 60)
  const seconds = totalSec % 60
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60)
    const remainMin = minutes % 60
    return `${hours} 小时 ${remainMin} 分`
  }
  if (minutes > 0) {
    return `${minutes} 分 ${String(seconds).padStart(2, '0')} 秒`
  }
  return `${seconds} 秒`
}
