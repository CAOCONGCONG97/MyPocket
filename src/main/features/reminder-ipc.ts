/**
 * 休息提醒 / 关机 / 设置相关 IPC 仍由 main/index 注册。
 * vault / notes 已各自在 window controller 内注册；backup / home 已拆到同级 features。
 * 后续将 settings:save、rest:*、shutdown:* 整段迁入本模块。
 */
export const REMINDER_FEATURE = 'reminder' as const
