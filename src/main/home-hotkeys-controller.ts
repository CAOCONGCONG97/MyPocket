import { app, globalShortcut } from 'electron'
import { join } from 'node:path'
import { JsonFileStore } from './json-file-store'
import {
  defaultHomeHotkeysState,
  findHotkeyConflicts,
  homeHotkeyLabel,
  normalizeHomeHotkeysState,
  HOME_HOTKEYS_FILE,
  type HomeHotkeysState
} from '../shared/home-hotkeys'
import { HOME_TOOL_DEFS, type HomeToolId } from '../shared/home-tools'
import { formatHotkeyLabel, normalizeHotkey } from '../shared/haxun-autofill'

export type HomeHotkeyActions = {
  openAuthenticator: () => void
  openHaxun: () => void
  openVault: () => void
  openNotes: () => void
  openClipboard: () => void
  openDevbox: () => void
  openBackup: () => void
  openRest: () => void
  openFood: () => void
  openKinship: () => void
  openMortgage: () => void
  openDecide: () => void
  getExtraAccelerators?: () => Array<{ id: string; label: string; accelerator: string }>
}

export class HomeHotkeysController {
  private readonly store: JsonFileStore<HomeHotkeysState>
  private readonly registered = new Map<HomeToolId, string>()
  private actions: HomeHotkeyActions | null = null

  constructor(filePath?: string) {
    this.store = new JsonFileStore<HomeHotkeysState>({
      filePath: filePath ?? join(app.getPath('userData'), HOME_HOTKEYS_FILE),
      version: 1,
      createDefault: defaultHomeHotkeysState,
      migrate: (raw) => normalizeHomeHotkeysState(raw)
    })
  }

  bind(actions: HomeHotkeyActions): void {
    this.actions = actions
    this.syncRegistrations()
  }

  get(): HomeHotkeysState & {
    labels: Partial<Record<HomeToolId, string>>
    conflicts: Array<{ accelerator: string; owners: string[] }>
  } {
    const state = this.store.get()
    const extras = this.actions?.getExtraAccelerators?.() ?? []
    const labels: Partial<Record<HomeToolId, string>> = {}
    for (const def of HOME_TOOL_DEFS) {
      labels[def.id] = homeHotkeyLabel(state.hotkeys[def.id])
    }
    return {
      ...state,
      labels,
      conflicts: findHotkeyConflicts(state.hotkeys, extras)
    }
  }

  save(hotkeys: Partial<Record<HomeToolId, string>>): ReturnType<HomeHotkeysController['get']> {
    const normalized: HomeHotkeysState['hotkeys'] = {}
    for (const def of HOME_TOOL_DEFS) {
      const raw = hotkeys[def.id]
      if (!raw || !String(raw).trim()) {
        continue
      }
      normalized[def.id] = normalizeHotkey(raw)
    }
    const extras = this.actions?.getExtraAccelerators?.() ?? []
    const conflicts = findHotkeyConflicts(normalized, extras)
    if (conflicts.length > 0) {
      const detail = conflicts
        .map((item) => `${formatHotkeyLabel(item.accelerator)}：${item.owners.join(' / ')}`)
        .join('；')
      throw new Error(`快捷键冲突：${detail}`)
    }
    this.store.set({ hotkeys: normalized })
    this.syncRegistrations()
    return this.get()
  }

  dispose(): void {
    this.unregisterAll()
  }

  private syncRegistrations(): void {
    this.unregisterAll()
    if (!this.actions) {
      return
    }
    const state = this.store.get()
    for (const def of HOME_TOOL_DEFS) {
      const accel = state.hotkeys[def.id]
      if (!accel) {
        continue
      }
      try {
        const ok = globalShortcut.register(accel, () => this.invoke(def.id))
        if (ok) {
          this.registered.set(def.id, accel)
        }
      } catch {
        // skip invalid
      }
    }
  }

  private invoke(id: HomeToolId): void {
    const actions = this.actions
    if (!actions) {
      return
    }
    switch (id) {
      case 'authenticator':
        actions.openAuthenticator()
        break
      case 'haxun':
        actions.openHaxun()
        break
      case 'vault':
        actions.openVault()
        break
      case 'notes':
        actions.openNotes()
        break
      case 'clipboard':
        actions.openClipboard()
        break
      case 'devbox':
        actions.openDevbox()
        break
      case 'backup':
        actions.openBackup()
        break
      case 'rest':
        actions.openRest()
        break
      case 'food':
        actions.openFood()
        break
      case 'kinship':
        actions.openKinship()
        break
      case 'mortgage':
        actions.openMortgage()
        break
      case 'decide':
        actions.openDecide()
        break
      default:
        break
    }
  }

  private unregisterAll(): void {
    for (const accel of this.registered.values()) {
      try {
        globalShortcut.unregister(accel)
      } catch {
        // ignore
      }
    }
    this.registered.clear()
  }
}
