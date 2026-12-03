import { ipcMain } from 'electron'
import type { DecideOptionsStore } from '../decide-options-store'
import { defaultDecideOptionsState } from '../../shared/decide'

export type DecideIpcDeps = {
  getDecideOptions: () => DecideOptionsStore | null
}

/** 转盘选项的读写。页面关掉或进程重启后从同一份文件读回。 */
export function registerDecideIpc(deps: DecideIpcDeps): void {
  ipcMain.handle('decide:get', () => deps.getDecideOptions()?.get() ?? defaultDecideOptionsState())
  ipcMain.handle('decide:save', (_event, options: unknown) => {
    const store = deps.getDecideOptions()
    if (!store) {
      throw new Error('做个决定选项尚未初始化')
    }
    return store.save(options)
  })
}
