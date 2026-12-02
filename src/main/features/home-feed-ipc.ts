import { ipcMain } from 'electron'
import type { HomeFeedCache } from '../home-feed-cache'
import type { HomeFeedStore } from '../home-feed-store'
import type { HomeToolsStore } from '../home-tools-store'
import { openExternalLink } from '../navigation-guard'
import type { HotSourceId, HotSourcePref } from '../../shared/home-feed'
import type { HomeToolPref } from '../../shared/home-tools'

export type HomeFeedIpcDeps = {
  getHomeFeed: () => HomeFeedStore | null
  getHomeFeedCache: () => HomeFeedCache | null
  getHomeTools: () => HomeToolsStore | null
}

/** 首页订阅 / 缓存 / 工具偏好 IPC，按 feature 从 index 拆出。 */
export function registerHomeFeedIpc(deps: HomeFeedIpcDeps): void {
  ipcMain.handle('homeFeed:getPrefs', () => deps.getHomeFeed()?.get() ?? null)
  ipcMain.handle('homeFeed:setWeatherCity', async (_event, city: string) => {
    const homeFeed = deps.getHomeFeed()
    const cache = deps.getHomeFeedCache()
    if (!homeFeed || !cache) {
      throw new Error('首页订阅尚未初始化')
    }
    const prefs = homeFeed.setWeatherCity(city)
    const weather = await cache.getWeather(prefs.weatherCity, { force: true })
    return { prefs, weather }
  })
  ipcMain.handle('homeFeed:weather', async () => {
    const homeFeed = deps.getHomeFeed()
    const cache = deps.getHomeFeedCache()
    if (!cache) {
      throw new Error('首页订阅尚未初始化')
    }
    const city = homeFeed?.get().weatherCity ?? '北京'
    return cache.getWeather(city)
  })
  ipcMain.handle(
    'homeFeed:saveHotPrefs',
    (_event, input: { hotSources?: HotSourcePref[]; activeHotSource?: HotSourceId | string }) => {
      const homeFeed = deps.getHomeFeed()
      if (!homeFeed) {
        throw new Error('首页订阅尚未初始化')
      }
      return homeFeed.saveHotPrefs(input)
    }
  )
  ipcMain.handle('homeFeed:hotList', async (_event, source?: HotSourceId | string) => {
    const homeFeed = deps.getHomeFeed()
    const cache = deps.getHomeFeedCache()
    if (!homeFeed || !cache) {
      throw new Error('首页订阅尚未初始化')
    }
    const prefs = homeFeed.get()
    const id = (String(source ?? prefs.activeHotSource) || prefs.activeHotSource) as HotSourceId
    const enabled = prefs.hotSources.some((item) => item.id === id && item.enabled)
    if (!enabled) {
      return {
        ok: false as const,
        source: id,
        items: [],
        message: '该热搜源未启用，请先在订阅里勾选',
        meta: {
          source: id,
          provider: id,
          fetchedAt: 0,
          fromCache: false,
          stale: false,
          error: 'disabled'
        }
      }
    }
    return cache.getHotList(id)
  })
  ipcMain.handle('homeFeed:openLink', (_event, href: unknown) => openExternalLink(href))

  ipcMain.handle('homeTools:get', () => deps.getHomeTools()?.get() ?? null)
  ipcMain.handle('homeTools:save', (_event, tools: HomeToolPref[]) => {
    const store = deps.getHomeTools()
    if (!store) {
      throw new Error('工具偏好尚未初始化')
    }
    return store.save(tools)
  })
}
