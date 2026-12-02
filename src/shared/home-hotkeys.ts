import { HOME_TOOL_DEFS, type HomeToolId } from './home-tools'
import { formatHotkeyLabel, normalizeHotkey } from './haxun-autofill'

export const HOME_HOTKEYS_FILE = 'home-hotkeys.json'

export type HomeHotkeysState = {
  hotkeys: Partial<Record<HomeToolId, string>>
}

export function defaultHomeHotkeysState(): HomeHotkeysState {
  return { hotkeys: {} }
}

export function normalizeHomeHotkeysState(raw: unknown): HomeHotkeysState {
  const fallback = defaultHomeHotkeysState()
  if (!raw || typeof raw !== 'object') {
    return fallback
  }
  const record = raw as { hotkeys?: unknown }
  const map =
    record.hotkeys && typeof record.hotkeys === 'object'
      ? (record.hotkeys as Record<string, unknown>)
      : (raw as Record<string, unknown>)
  const hotkeys: HomeHotkeysState['hotkeys'] = {}
  for (const def of HOME_TOOL_DEFS) {
    const value = map[def.id]
    if (typeof value !== 'string' || !value.trim()) {
      continue
    }
    hotkeys[def.id] = normalizeHotkey(value)
  }
  return { hotkeys }
}

export function homeHotkeyLabel(accelerator: string | undefined): string {
  if (!accelerator) {
    return '未设置'
  }
  return formatHotkeyLabel(accelerator)
}

export type HotkeyConflict = {
  accelerator: string
  owners: string[]
}

/** 检测工具快捷键彼此冲突，以及与额外占用（如助手）冲突。 */
export function findHotkeyConflicts(
  hotkeys: Partial<Record<HomeToolId, string>>,
  extras: Array<{ id: string; label: string; accelerator: string }> = []
): HotkeyConflict[] {
  const buckets = new Map<string, string[]>()
  for (const def of HOME_TOOL_DEFS) {
    const accel = hotkeys[def.id]
    if (!accel) {
      continue
    }
    const key = accel.toLowerCase()
    const list = buckets.get(key) ?? []
    list.push(def.label)
    buckets.set(key, list)
  }
  for (const extra of extras) {
    if (!extra.accelerator) {
      continue
    }
    const key = extra.accelerator.toLowerCase()
    const list = buckets.get(key) ?? []
    list.push(extra.label)
    buckets.set(key, list)
  }
  return [...buckets.entries()]
    .filter(([, owners]) => owners.length > 1)
    .map(([accelerator, owners]) => ({ accelerator, owners }))
}
