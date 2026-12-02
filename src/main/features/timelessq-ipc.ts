import { ipcMain } from 'electron'
import type { TimelessqCache } from '../timelessq-cache'

export type TimelessqIpcDeps = {
  getTimelessqCache: () => TimelessqCache | null
}

export function registerTimelessqIpc(deps: TimelessqIpcDeps): void {
  ipcMain.handle('timelessq:holidays', async (_event, year: number) => {
    const cache = deps.getTimelessqCache()
    if (!cache) {
      return { ok: false, marks: {}, fromCache: false, message: '服务未初始化' }
    }
    return cache.getHolidayMarks(Number(year) || new Date().getFullYear())
  })

  ipcMain.handle('timelessq:history', async (_event, dateKey: string) => {
    const cache = deps.getTimelessqCache()
    if (!cache) {
      return { ok: false, items: [], fromCache: false, message: '服务未初始化' }
    }
    return cache.getHistory(String(dateKey ?? ''))
  })

  ipcMain.handle(
    'timelessq:nutrition',
    async (_event, input: { keyword?: string; page?: number }) => {
      const cache = deps.getTimelessqCache()
      if (!cache) {
        return {
          ok: false,
          page: { count: 0, totalPages: 0, pageSize: 10, currentPage: 1, items: [] },
          fromCache: false,
          message: '服务未初始化'
        }
      }
      return cache.searchNutrition(String(input?.keyword ?? ''), Number(input?.page) || 1)
    }
  )

  ipcMain.handle(
    'timelessq:recipe',
    async (_event, input: { keyword?: string; page?: number }) => {
      const cache = deps.getTimelessqCache()
      if (!cache) {
        return {
          ok: false,
          page: { count: 0, totalPages: 0, pageSize: 10, currentPage: 1, items: [] },
          fromCache: false,
          message: '服务未初始化'
        }
      }
      return cache.searchRecipe(String(input?.keyword ?? ''), Number(input?.page) || 1)
    }
  )
}
