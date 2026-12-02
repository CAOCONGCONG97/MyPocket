import { formatDurationZh } from '../core/types'
import {
  COUNTDOWN_KIND_LABEL,
  anniversaryElapsedDays,
  formatCountdownItem,
  formatDurationParts,
  nextOffworkAt,
  normalizeAnniversaryDate,
  normalizeDailyTime,
  type CountdownItem,
  type CountdownKind
} from './home-widgets'

export type HomeNextActionKind = 'rest' | CountdownKind

export type HomeNextAction = {
  kind: HomeNextActionKind
  title: string
  timeLabel: string
  remainingLabel: string
  remainingMs: number
  countdownId?: string
}

export type CalendarDayMark = {
  dateKey: string
  kinds: CountdownKind[]
  count: number
  hasRestHint: boolean
}

function anniversaryDateKeyThisYear(anniversaryDate: string, now: Date): string | null {
  const normalized = normalizeAnniversaryDate(anniversaryDate)
  if (!normalized) {
    return null
  }
  const [, m, d] = normalized.split('-').map(Number)
  return `${now.getFullYear()}-${m}-${d}`
}

function countdownTargetDateKey(targetIso: string): string | null {
  const at = Date.parse(targetIso)
  if (!Number.isFinite(at)) {
    return null
  }
  const date = new Date(at)
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

/** 今日下一件事：在休息提醒与各类倒计时中选剩余时间最短且仍未到的一项。 */
export function pickTodayNextAction(input: {
  restEnabled: boolean
  phase?: string | null
  workRemainingMs?: number | null
  restRemainingMs?: number | null
  countdowns: CountdownItem[]
  now?: Date
}): HomeNextAction | null {
  const now = input.now ?? new Date()
  const candidates: HomeNextAction[] = []

  if (input.restEnabled) {
    if (input.phase === 'resting' && Number(input.restRemainingMs) > 0) {
      candidates.push({
        kind: 'rest',
        title: '休息中',
        timeLabel: '当前',
        remainingLabel: formatDurationZh(Number(input.restRemainingMs)),
        remainingMs: Number(input.restRemainingMs)
      })
    } else if (input.phase === 'working' && Number(input.workRemainingMs) > 0) {
      const ms = Number(input.workRemainingMs)
      const at = new Date(now.getTime() + ms)
      const hh = String(at.getHours()).padStart(2, '0')
      const mm = String(at.getMinutes()).padStart(2, '0')
      candidates.push({
        kind: 'rest',
        title: '下次休息',
        timeLabel: `${hh}:${mm}`,
        remainingLabel: formatDurationZh(ms),
        remainingMs: ms
      })
    }
  }

  for (const item of input.countdowns) {
    if (item.kind === 'offwork') {
      const dailyTime = normalizeDailyTime(item.dailyTime ?? '')
      const { nextAt, passedToday, todayAt } = nextOffworkAt(dailyTime, now)
      const target = passedToday ? nextAt : todayAt
      const remainingMs = target.getTime() - now.getTime()
      if (remainingMs <= 0) {
        continue
      }
      const display = formatCountdownItem(item, now)
      candidates.push({
        kind: 'offwork',
        title: display.title,
        timeLabel: dailyTime,
        remainingLabel: display.value,
        remainingMs,
        countdownId: item.id
      })
      continue
    }
    if (item.kind === 'countdown') {
      const at = Date.parse(item.targetIso ?? '')
      if (!Number.isFinite(at)) {
        continue
      }
      const remainingMs = at - now.getTime()
      if (remainingMs <= 0) {
        continue
      }
      const display = formatCountdownItem(item, now)
      const date = new Date(at)
      const hh = String(date.getHours()).padStart(2, '0')
      const mm = String(date.getMinutes()).padStart(2, '0')
      candidates.push({
        kind: 'countdown',
        title: display.title,
        timeLabel: `${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`,
        remainingLabel: display.value,
        remainingMs,
        countdownId: item.id
      })
      continue
    }
    const days = anniversaryElapsedDays(item.anniversaryDate ?? '', now)
    if (days === null) {
      continue
    }
    // 纪念日：当天或未来周年日优先
    const dateKey = anniversaryDateKeyThisYear(item.anniversaryDate ?? '', now)
    if (!dateKey) {
      continue
    }
    const [y, m, d] = dateKey.split('-').map(Number)
    let anniversaryAt = new Date(y!, m! - 1, d!, 9, 0, 0, 0)
    if (anniversaryAt.getTime() < startOfDayMs(now)) {
      anniversaryAt = new Date(y! + 1, m! - 1, d!, 9, 0, 0, 0)
    }
    const remainingMs = Math.max(0, anniversaryAt.getTime() - now.getTime())
    const display = formatCountdownItem(item, now)
    candidates.push({
      kind: 'anniversary',
      title: display.title,
      timeLabel: item.anniversaryDate ?? COUNTDOWN_KIND_LABEL.anniversary,
      remainingLabel: days === 0 ? '今天' : formatDurationParts(remainingMs),
      remainingMs: days === 0 ? 0 : remainingMs,
      countdownId: item.id
    })
  }

  if (candidates.length === 0) {
    return null
  }
  return candidates.sort((a, b) => a.remainingMs - b.remainingMs)[0] ?? null
}

function startOfDayMs(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

export function marksForDateKey(
  dateKey: string,
  countdowns: CountdownItem[],
  options?: { todayKey?: string; hasRestToday?: boolean }
): CalendarDayMark {
  const kinds = new Set<CountdownKind>()
  for (const item of countdowns) {
    if (item.kind === 'offwork') {
      // 下班每天都有；只在当月格子上轻标「有日课」会太吵，仅标今天
      if (options?.todayKey && dateKey === options.todayKey) {
        kinds.add('offwork')
      }
      continue
    }
    if (item.kind === 'countdown') {
      const key = countdownTargetDateKey(item.targetIso ?? '')
      if (key === dateKey) {
        kinds.add('countdown')
      }
      continue
    }
    const normalized = normalizeAnniversaryDate(item.anniversaryDate ?? '')
    if (normalized) {
      const [, m, d] = normalized.split('-').map(Number)
      const [, km, kd] = dateKey.split('-').map(Number)
      if (m === km && d === kd) {
        kinds.add('anniversary')
      }
    }
  }
  const hasRestHint = Boolean(options?.hasRestToday && options.todayKey === dateKey)
  const count = kinds.size + (hasRestHint ? 1 : 0)
  return {
    dateKey,
    kinds: [...kinds],
    count,
    hasRestHint
  }
}

export function kindMarkClass(kind: CountdownKind | 'rest'): string {
  if (kind === 'rest') return 'mark-rest'
  if (kind === 'anniversary') return 'mark-anniversary'
  if (kind === 'countdown') return 'mark-countdown'
  return 'mark-offwork'
}
