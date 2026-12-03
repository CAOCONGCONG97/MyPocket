import { join } from 'node:path'
import { app } from 'electron'
import { JsonFileStore } from './json-file-store'
import {
  DECIDE_OPTIONS_FILE,
  defaultDecideOptionsState,
  normalizeDecideOptionsState,
  type DecideOptionsState
} from '../shared/decide'

/** 做个决定的选项单独落盘，不跟转盘角度和首页布局混在一起。 */
export class DecideOptionsStore {
  private readonly store: JsonFileStore<DecideOptionsState>

  constructor(filePath?: string) {
    this.store = new JsonFileStore<DecideOptionsState>({
      filePath: filePath ?? join(app.getPath('userData'), DECIDE_OPTIONS_FILE),
      version: 1,
      createDefault: defaultDecideOptionsState,
      migrate: (raw) => normalizeDecideOptionsState(raw)
    })
  }

  get(): DecideOptionsState {
    return this.store.get()
  }

  /** 保存按钮当时规范后的列表：加入、删除、恢复默认、清空都走这里。 */
  save(options: unknown): DecideOptionsState {
    return this.store.set(normalizeDecideOptionsState({ options }))
  }
}
