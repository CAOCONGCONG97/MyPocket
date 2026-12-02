import { join } from 'node:path'
import { app } from 'electron'
import { JsonFileStore } from './json-file-store'
import {
  HOME_FEED_FILE,
  defaultHomeFeedPrefs,
  normalizeHomeFeedPrefs,
  type HomeFeedPrefs,
  type HotSourceId,
  type HotSourcePref
} from '../shared/home-feed'

export class HomeFeedStore {
  private readonly store: JsonFileStore<HomeFeedPrefs>

  constructor(filePath?: string) {
    this.store = new JsonFileStore<HomeFeedPrefs>({
      filePath: filePath ?? join(app.getPath('userData'), HOME_FEED_FILE),
      version: 1,
      createDefault: defaultHomeFeedPrefs,
      migrate: (raw) => normalizeHomeFeedPrefs(raw)
    })
  }

  get(): HomeFeedPrefs {
    return this.store.get()
  }

  setWeatherCity(city: string): HomeFeedPrefs {
    return this.store.set(
      normalizeHomeFeedPrefs({
        ...this.store.get(),
        weatherCity: String(city ?? '').trim()
      })
    )
  }

  saveHotPrefs(input: {
    hotSources?: HotSourcePref[]
    activeHotSource?: HotSourceId | string
  }): HomeFeedPrefs {
    return this.store.set(
      normalizeHomeFeedPrefs({
        ...this.store.get(),
        hotSources: input.hotSources ?? this.store.get().hotSources,
        activeHotSource: input.activeHotSource ?? this.store.get().activeHotSource
      })
    )
  }
}
