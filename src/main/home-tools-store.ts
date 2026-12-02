import { join } from 'node:path'
import { app } from 'electron'
import { JsonFileStore } from './json-file-store'
import {
  HOME_TOOLS_FILE,
  defaultHomeToolsState,
  normalizeHomeToolsState,
  type HomeToolPref,
  type HomeToolsState
} from '../shared/home-tools'

export class HomeToolsStore {
  private readonly store: JsonFileStore<HomeToolsState>

  constructor(filePath?: string) {
    this.store = new JsonFileStore<HomeToolsState>({
      filePath: filePath ?? join(app.getPath('userData'), HOME_TOOLS_FILE),
      version: 1,
      createDefault: defaultHomeToolsState,
      migrate: (raw) => normalizeHomeToolsState(raw)
    })
  }

  get(): HomeToolsState {
    return this.store.get()
  }

  save(tools: HomeToolPref[]): HomeToolsState {
    return this.store.set(normalizeHomeToolsState({ tools }))
  }
}
