import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import {
  HOME_WIDGETS_FILE,
  defaultHomeWidgets,
  normalizeHomeWidgets,
  type CountdownConfig,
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

  saveCountdown(input: { title?: string; targetIso?: string }): HomeWidgetsState {
    this.state = normalizeHomeWidgets({
      countdown: {
        title: input.title ?? this.state.countdown.title,
        targetIso: input.targetIso ?? this.state.countdown.targetIso
      }
    })
    this.write()
    return this.state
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

export type { CountdownConfig, HomeWidgetsState }
