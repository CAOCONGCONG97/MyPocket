import { ipcMain } from 'electron'
import type { AlmanacDayCache } from '../almanac-cache'

export type AlmanacIpcDeps = {
  getAlmanacCache: () => AlmanacDayCache | null
}

export function registerAlmanacIpc(deps: AlmanacIpcDeps): void {
  ipcMain.handle('almanac:getDay', async (_event, dateKey: string, options?: { force?: boolean }) => {
    const cache = deps.getAlmanacCache()
    if (!cache) {
      return {
        ok: false,
        dateKey: String(dateKey ?? ''),
        remote: null,
        fromCache: false,
        message: '黄历服务尚未初始化'
      }
    }
    return cache.getDay(String(dateKey ?? ''), options)
  })
}
