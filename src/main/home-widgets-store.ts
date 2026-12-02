import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import {
  DEFAULT_COUNTDOWN_TITLE,
  DEFAULT_OFFWORK_TIME,
  HOME_WIDGETS_FILE,
  MAX_COUNTDOWNS,
  createCountdownId,
  defaultHomeWidgets,
  normalizeHomeWidgets,
  type CountdownItem,
  type CountdownKind,
  type HomeWidgetsState
} from '../shared/home-widgets'

export class HomeWidgetsStore {
  private readonly filePath: string
  private state: HomeWidgetsState

  constructor(filePath?: string) {
    const dir = app.getPath('userData')
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    this.filePath = filePath ?? join(dir, HOME_WIDGETS_FILE)
    this.state = this.read()
  }

  get(): HomeWidgetsState {
    return this.state
  }

  saveCountdowns(
    items: Array<{
      id?: string
      kind?: CountdownKind | string
      title?: string
      dailyTime?: string
      anniversaryDate?: string
      targetIso?: string
    }>
  ): HomeWidgetsState {
    const next = items.slice(0, MAX_COUNTDOWNS).map((item, index) => ({
      id: String(item.id ?? '').trim() || createCountdownId() || `cd-${index}`,
      kind: item.kind,
      title: String(item.title ?? '').trim(),
      dailyTime: item.dailyTime,
      anniversaryDate: item.anniversaryDate,
      targetIso: item.targetIso
    }))
    this.state = normalizeHomeWidgets({
      countdowns: next.length > 0 ? next : defaultHomeWidgets().countdowns
    })
    this.write()
    return this.state
  }

  /** 兼容旧 IPC：有 targetIso 则按普通倒计时改写第一条 */
  saveCountdown(input: { title?: string; targetIso?: string }): HomeWidgetsState {
    const current = this.state.countdowns[0]
    const title = input.title ?? current?.title ?? DEFAULT_COUNTDOWN_TITLE
    if (input.targetIso) {
      return this.saveCountdowns([
        {
          id: current?.id ?? createCountdownId(),
          kind: 'countdown',
          title,
          targetIso: input.targetIso
        },
        ...this.state.countdowns.slice(1)
      ])
    }
    const item: CountdownItem =
      current?.kind === 'offwork'
        ? {
            id: current.id,
            kind: 'offwork',
            title,
            dailyTime: current.dailyTime ?? DEFAULT_OFFWORK_TIME
          }
        : {
            id: current?.id ?? createCountdownId(),
            kind: current?.kind ?? 'offwork',
            title,
            dailyTime: current?.dailyTime ?? DEFAULT_OFFWORK_TIME,
            anniversaryDate: current?.anniversaryDate,
            targetIso: current?.targetIso
          }
    return this.saveCountdowns([item, ...this.state.countdowns.slice(1)])
  }

  private read(): HomeWidgetsState {
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown
      return normalizeHomeWidgets(raw)
    } catch {
      const initial = defaultHomeWidgets()
      this.state = initial
      this.write()
      return initial
    }
  }

  private write(): void {
    writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8')
  }
}

export type { CountdownItem, HomeWidgetsState }
