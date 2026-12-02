export const HOME_TOOLS_FILE = 'home-tools.json'

export type HomeToolId =
  | 'authenticator'
  | 'haxun'
  | 'vault'
  | 'notes'
  | 'clipboard'
  | 'devbox'
  | 'backup'
  | 'rest'
  | 'food'
  | 'kinship'
  | 'mortgage'
  | 'decide'

export type HomeToolDef = {
  id: HomeToolId
  label: string
  elementId: string
}

export type HomeToolPref = {
  id: HomeToolId
  pinned: boolean
  hidden: boolean
}

export type HomeToolsState = {
  tools: HomeToolPref[]
}

export const HOME_TOOL_DEFS: HomeToolDef[] = [
  { id: 'authenticator', label: '认证器', elementId: 'openAuthenticator' },
  { id: 'haxun', label: '助手', elementId: 'openHaxun' },
  { id: 'vault', label: '密码', elementId: 'openVault' },
  { id: 'notes', label: '备忘录', elementId: 'openNotes' },
  { id: 'clipboard', label: '剪贴板', elementId: 'openClipboard' },
  { id: 'devbox', label: '开发', elementId: 'openDevbox' },
  { id: 'backup', label: '备份', elementId: 'openBackup' },
  { id: 'rest', label: '提醒', elementId: 'openRestSettings' },
  { id: 'food', label: '食谱', elementId: 'openFood' },
  { id: 'kinship', label: '称呼', elementId: 'openKinship' },
  { id: 'mortgage', label: '房贷', elementId: 'openMortgage' },
  { id: 'decide', label: '决定', elementId: 'openDecide' }
]

export function defaultHomeToolsState(): HomeToolsState {
  return {
    tools: HOME_TOOL_DEFS.map((item) => ({ id: item.id, pinned: false, hidden: false }))
  }
}

export function normalizeHomeToolsState(raw: unknown): HomeToolsState {
  const fallback = defaultHomeToolsState()
  if (!raw || typeof raw !== 'object') {
    return fallback
  }
  const record = raw as { tools?: unknown }
  const list = Array.isArray(record.tools) ? record.tools : []
  const seen = new Set<HomeToolId>()
  const tools: HomeToolPref[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const row = item as Record<string, unknown>
    const id = String(row.id ?? '') as HomeToolId
    if (!HOME_TOOL_DEFS.some((def) => def.id === id) || seen.has(id)) {
      continue
    }
    seen.add(id)
    tools.push({
      id,
      pinned: Boolean(row.pinned),
      hidden: Boolean(row.hidden)
    })
  }
  for (const def of HOME_TOOL_DEFS) {
    if (!seen.has(def.id)) {
      tools.push({ id: def.id, pinned: false, hidden: false })
    }
  }
  // 置顶项保持相对顺序，但整体排在非置顶之前
  const pinned = tools.filter((item) => item.pinned)
  const rest = tools.filter((item) => !item.pinned)
  return { tools: [...pinned, ...rest] }
}

export function visibleHomeTools(state: HomeToolsState): HomeToolPref[] {
  return normalizeHomeToolsState(state).tools.filter((item) => !item.hidden)
}
