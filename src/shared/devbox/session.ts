export type DevboxTab = 'json' | 'jwt' | 'diff' | 'stack' | 'time' | 'codec' | 'secret'
export type JsonTool = 'parse' | 'escape' | 'edit' | 'sort' | 'json5' | 'view' | 'java' | 'jwt'

export type DevboxDrafts = {
  tab: DevboxTab
  jsonTool: JsonTool
  jsonInput: string
  jsonOriginal: string
  jwtInput: string
  diffLeft: string
  diffRight: string
  diffMode: 'text' | 'code' | 'json' | 'yaml' | 'properties' | 'yaml-edit' | 'props-yaml'
  diffIgnore: string
  ignoreWhitespace: boolean
  onlyChanges: boolean
  stackInput: string
  timeInput: string
  timeUnit: 'auto' | 'seconds' | 'milliseconds'
  codecInput: string
  codecKind: 'url' | 'form' | 'base64' | 'json' | 'java'
}

export const EMPTY_DRAFTS: DevboxDrafts = {
  tab: 'json',
  jsonTool: 'parse',
  jsonInput: '',
  jsonOriginal: '',
  jwtInput: '',
  diffLeft: '',
  diffRight: '',
  diffMode: 'text',
  diffIgnore: '',
  ignoreWhitespace: false,
  onlyChanges: false,
  stackInput: '',
  timeInput: '',
  timeUnit: 'auto',
  codecInput: '',
  codecKind: 'url'
}

export class DevboxSession {
  private drafts: DevboxDrafts = { ...EMPTY_DRAFTS }
  private undo: Partial<DevboxDrafts> | null = null

  snapshot(): DevboxDrafts {
    return { ...this.drafts }
  }

  update(patch: Partial<DevboxDrafts>): DevboxDrafts {
    this.drafts = { ...this.drafts, ...patch }
    return this.snapshot()
  }

  clearField(field: keyof DevboxDrafts): DevboxDrafts {
    this.undo = { [field]: this.drafts[field] } as Partial<DevboxDrafts>
    return this.update({ [field]: EMPTY_DRAFTS[field] } as Partial<DevboxDrafts>)
  }

  undoClear(): DevboxDrafts {
    if (this.undo) this.drafts = { ...this.drafts, ...this.undo }
    this.undo = null
    return this.snapshot()
  }

  clearAll(): DevboxDrafts {
    this.drafts = { ...EMPTY_DRAFTS }
    this.undo = null
    return this.snapshot()
  }

  holds(secret: string): boolean {
    return JSON.stringify(this.drafts).includes(secret)
  }
}

export type DevboxPrefs = {
  timeZone: string
  fontSize: number
  packagePrefixes: string[]
}

export const DEFAULT_PREFS: DevboxPrefs = {
  timeZone: 'Asia/Shanghai',
  fontSize: 13,
  packagePrefixes: []
}

export function sanitizePrefs(input: unknown): DevboxPrefs {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const fontSize = Number(record.fontSize)
  const prefixes = Array.isArray(record.packagePrefixes) ? record.packagePrefixes.filter((item): item is string => typeof item === 'string') : []
  return {
    timeZone: typeof record.timeZone === 'string' && record.timeZone.trim() ? record.timeZone.trim() : DEFAULT_PREFS.timeZone,
    fontSize: Number.isFinite(fontSize) ? Math.min(22, Math.max(12, Math.round(fontSize))) : DEFAULT_PREFS.fontSize,
    packagePrefixes: prefixes.map((item) => item.trim()).filter(Boolean)
  }
}

export function serializePrefs(prefs: DevboxPrefs): string {
  const clean = sanitizePrefs(prefs)
  return JSON.stringify({ timeZone: clean.timeZone, fontSize: clean.fontSize, packagePrefixes: clean.packagePrefixes })
}

export type TaskGate = { token: number; current: (token: number) => boolean; cancel: () => void }

export function createTaskGate(): { begin: () => number; current: (token: number) => boolean; cancel: () => void } {
  let generation = 0
  return {
    begin: () => {
      generation += 1
      return generation
    },
    current: (token: number) => token === generation,
    cancel: () => {
      generation += 1
    }
  }
}

export function applyFileRead(current: string, read: { ok: true; text: string } | { ok: false; message: string }): { text: string; error: string | null } {
  if (!read.ok) return { text: current, error: read.message }
  return { text: read.text, error: null }
}

export function sendToSide(current: string, incoming: string, confirmed: boolean): { needsConfirm: boolean; value: string } {
  if (current.trim() && !confirmed) return { needsConfirm: true, value: current }
  return { needsConfirm: false, value: incoming }
}

export function devboxMeta(tool: string, errorType: string | null, elapsedMs: number): { tool: string; errorType: string | null; elapsedMs: number } {
  return { tool, errorType, elapsedMs }
}
