import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import {
  HOME_WIDGETS_FILE,
  MAX_COUNTDOWNS,
  createCountdownId,
  defaultHomeWidgets,
  normalizeHomeWidgets,
  type CountdownItem,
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

  saveCountdowns(items: Array<{ id?: string; title?: string; targetIso?: string }>): HomeWidgetsState {
    const next = items
      .map((item, index) => ({
        id: String(item.id ?? '').trim() || createCountdownId(),
        title: String(item.title ?? '').trim(),
        targetIso: String(item.targetIso ?? '').trim()
      }))
      .filter((item) => item.title && Number.isFinite(Date.parse(item.targetIso)))
      .slice(0, MAX_COUNTDOWNS)
      .map((item, index) => ({
        ...item,
        title: item.title.slice(0, 40),
        id: item.id || `cd-${index}`
      }))
    this.state = normalizeHomeWidgets({ countdowns: next.length > 0 ? next : defaultHomeWidgets().countdowns })
    this.write()
    return this.state
  }

  /** 兼容旧 IPC：改写第一条或新建 */
  saveCountdown(input: { title?: string; targetIso?: string }): HomeWidgetsState {
    const current = this.state.countdowns[0]
    const item: CountdownItem = {
      id: current?.id ?? createCountdownId(),
      title: input.title ?? current?.title ?? '距离下班还有',
      targetIso: input.targetIso ?? current?.targetIso ?? defaultHomeWidgets().countdowns[0]!.targetIso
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
