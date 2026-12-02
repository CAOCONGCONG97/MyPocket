import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import {
  HOME_FEED_FILE,
  defaultHomeFeedPrefs,
  normalizeHomeFeedPrefs,
  type HomeFeedPrefs,
  type HotSourceId,
  type HotSourcePref
} from '../shared/home-feed'

export class HomeFeedStore {
  private readonly filePath: string
  private prefs: HomeFeedPrefs

  constructor(filePath?: string) {
    const dir = app.getPath('userData')
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    this.filePath = filePath ?? join(dir, HOME_FEED_FILE)
    this.prefs = this.read()
  }

  get(): HomeFeedPrefs {
    return this.prefs
  }

  setWeatherCity(city: string): HomeFeedPrefs {
    const next = normalizeHomeFeedPrefs({
      ...this.prefs,
      weatherCity: String(city ?? '').trim()
    })
    this.prefs = next
    this.write()
    return this.prefs
  }

  saveHotPrefs(input: {
    hotSources?: HotSourcePref[]
    activeHotSource?: HotSourceId | string
  }): HomeFeedPrefs {
    this.prefs = normalizeHomeFeedPrefs({
      ...this.prefs,
      hotSources: input.hotSources ?? this.prefs.hotSources,
      activeHotSource: input.activeHotSource ?? this.prefs.activeHotSource
    })
    this.write()
    return this.prefs
  }

  private read(): HomeFeedPrefs {
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown
      return normalizeHomeFeedPrefs(raw)
    } catch {
      const initial = defaultHomeFeedPrefs()
      this.prefs = initial
      this.write()
      return initial
    }
  }

  private write(): void {
    writeFileSync(this.filePath, JSON.stringify(this.prefs, null, 2), 'utf8')
  }
}
