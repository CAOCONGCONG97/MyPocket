import { join } from 'node:path'
import { app } from 'electron'
import { JsonFileStore } from './json-file-store'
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
  private readonly store: JsonFileStore<HomeWidgetsState>

  constructor(filePath?: string) {
    this.store = new JsonFileStore<HomeWidgetsState>({
      filePath: filePath ?? join(app.getPath('userData'), HOME_WIDGETS_FILE),
      version: 1,
      createDefault: defaultHomeWidgets,
      migrate: (raw) => normalizeHomeWidgets(raw)
    })
  }

  get(): HomeWidgetsState {
    return this.store.get()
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
    return this.store.set(
      normalizeHomeWidgets({
        countdowns: next.length > 0 ? next : defaultHomeWidgets().countdowns
      })
    )
  }

  /** 兼容旧 IPC：有 targetIso 则按普通倒计时改写第一条 */
  saveCountdown(input: { title?: string; targetIso?: string }): HomeWidgetsState {
    const current = this.store.get().countdowns[0]
    const title = input.title ?? current?.title ?? DEFAULT_COUNTDOWN_TITLE
    if (input.targetIso) {
      return this.saveCountdowns([
        {
          id: current?.id ?? createCountdownId(),
          kind: 'countdown',
          title,
          targetIso: input.targetIso
        },
        ...this.store.get().countdowns.slice(1)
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
    return this.saveCountdowns([item, ...this.store.get().countdowns.slice(1)])
  }
}

export type { CountdownItem, HomeWidgetsState }
