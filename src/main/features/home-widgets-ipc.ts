import { ipcMain } from 'electron'
import type { HomeWidgetsStore } from '../home-widgets-store'

export type HomeWidgetsIpcDeps = {
  getHomeWidgets: () => HomeWidgetsStore | null
}

/** 首页倒计时组件 IPC。 */
export function registerHomeWidgetsIpc(deps: HomeWidgetsIpcDeps): void {
  ipcMain.handle('homeWidgets:get', () => deps.getHomeWidgets()?.get() ?? { countdowns: [] })
  ipcMain.handle(
    'homeWidgets:saveCountdowns',
    (_event, items: Array<{ id?: string; title?: string; targetIso?: string }>) => {
      const homeWidgets = deps.getHomeWidgets()
      if (!homeWidgets) {
        throw new Error('首页组件尚未初始化')
      }
      return homeWidgets.saveCountdowns(items)
    }
  )
  ipcMain.handle('homeWidgets:saveCountdown', (_event, input: { title?: string; targetIso?: string }) => {
    const homeWidgets = deps.getHomeWidgets()
    if (!homeWidgets) {
      throw new Error('首页组件尚未初始化')
    }
    return homeWidgets.saveCountdown(input)
  })
}
