import {
  VaultDecryptError,
  VaultFormatError,
  type VaultEntry,
  type VaultGroup
} from './vault-types'

/** 筛选「全部」时不做分组过滤。空字符串表示只看未分组。 */
export const VAULT_FILTER_ALL = 'all'

export type VaultPayload = {
  entries: VaultEntry[]
  groups: VaultGroup[]
}

export const DEFAULT_IDLE_LOCK_MINUTES = 5
export const MIN_IDLE_LOCK_MINUTES = 1
export const MAX_IDLE_LOCK_MINUTES = 240

const COPY_FIELDS = ['siteName', 'url', 'account', 'password'] as const

export function clampIdleLockMinutes(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return DEFAULT_IDLE_LOCK_MINUTES
  }
  const whole = Math.floor(numeric)
  if (whole < MIN_IDLE_LOCK_MINUTES) {
    return MIN_IDLE_LOCK_MINUTES
  }
  if (whole > MAX_IDLE_LOCK_MINUTES) {
    return MAX_IDLE_LOCK_MINUTES
  }
  return whole
}

/** 系统空闲秒数达到设定分钟数才锁。未解锁时由调用方自行跳过。 */
export function shouldAutoLock(idleSeconds: number, idleLockMinutes: number): boolean {
  if (!Number.isFinite(idleSeconds) || idleSeconds < 0) {
    return false
  }
  return idleSeconds >= clampIdleLockMinutes(idleLockMinutes) * 60
}

/** 复制进剪贴板的密码，只有剪贴板仍是这次写入的内容时才清空。 */
export function shouldClearOwnedClipboard(currentText: string, ownedText: string | null): boolean {
  return typeof ownedText === 'string' && ownedText.length > 0 && currentText === ownedText
}

/** 可选端口。空值合法；有值时必须是 1–65535 的整数。 */
export function normalizePort(value: unknown): string {
  if (value === undefined || value === null) {
    return ''
  }
  const text = String(value).trim()
  if (!text) {
    return ''
  }
  if (!/^\d+$/.test(text)) {
    throw new VaultFormatError('端口号须为 1 到 65535 的整数')
  }
  const numeric = Number(text)
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 65535) {
    throw new VaultFormatError('端口号须为 1 到 65535 的整数')
  }
  return String(numeric)
}

/** 只允许 http/https。没写协议时补 https，避免把 file: 或 javascript: 交给系统浏览器。 */
export function toBrowserUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2000) {
    return null
  }
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }
  if (!parsed.hostname) {
    return null
  }
  return parsed.toString()
}

export function findDuplicateLogin(
  entries: VaultEntry[],
  candidate: { id?: string; url: string; account: string }
): VaultEntry | undefined {
  const wanted = loginKey(candidate.url, candidate.account)
  if (!wanted.url && !wanted.account) {
    return undefined
  }
  return entries.find((entry) => {
    if (candidate.id && entry.id === candidate.id) {
      return false
    }
    const existing = loginKey(entry.url, entry.account)
    return existing.url === wanted.url && existing.account === wanted.account
  })
}

function loginKey(url: string, account: string): { url: string; account: string } {
  return {
    url: url.trim().toLowerCase().replace(/\/+$/, ''),
    account: account.trim().toLowerCase()
  }
}

/** 旧备份可以没有 groupId / port，读入后端口为空、分组为未分组。 */
export function readVaultEntry(value: unknown): VaultEntry {
  if (!value || typeof value !== 'object') {
    throw new VaultFormatError('保险库条目无效')
  }
  const entry = value as Record<string, unknown>
  if (typeof entry.id !== 'string' || entry.id.length === 0) {
    throw new VaultFormatError('保险库条目无效')
  }
  if (
    typeof entry.siteName !== 'string' ||
    typeof entry.url !== 'string' ||
    typeof entry.account !== 'string' ||
    typeof entry.password !== 'string' ||
    typeof entry.note !== 'string' ||
    typeof entry.createdAt !== 'number' ||
    typeof entry.updatedAt !== 'number'
  ) {
    throw new VaultFormatError('保险库条目无效')
  }
  if (entry.groupId !== undefined && typeof entry.groupId !== 'string') {
    throw new VaultFormatError('保险库条目无效')
  }
  return {
    id: entry.id,
    siteName: entry.siteName,
    url: entry.url,
    account: entry.account,
    password: entry.password,
    note: entry.note,
    port: normalizePort(entry.port),
    groupId: typeof entry.groupId === 'string' ? entry.groupId : '',
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt
  }
}

export function readVaultGroup(value: unknown): VaultGroup {
  if (!value || typeof value !== 'object') {
    throw new VaultFormatError('保险库分组无效')
  }
  const group = value as Record<string, unknown>
  if (typeof group.id !== 'string' || group.id.length === 0 || typeof group.name !== 'string') {
    throw new VaultFormatError('保险库分组无效')
  }
  const name = group.name.trim()
  if (!name || typeof group.createdAt !== 'number' || typeof group.updatedAt !== 'number') {
    throw new VaultFormatError('保险库分组无效')
  }
  return {
    id: group.id,
    name,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt
  }
}

/**
 * 只搜网站名、网址、端口、说明、账号，不搜密码。
 * groupFilter 为 all 时包含全部分组；空字符串只留未分组。
 */
export function filterVaultEntries(entries: VaultEntry[], query: string, groupFilter = VAULT_FILTER_ALL): VaultEntry[] {
  const inGroup =
    groupFilter === VAULT_FILTER_ALL
      ? entries
      : entries.filter((entry) => (entry.groupId || '') === groupFilter)
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return inGroup.slice()
  }
  return inGroup.filter((entry) => {
    const haystack = [entry.siteName, entry.url, entry.port, entry.note, entry.account].join('\n').toLowerCase()
    return haystack.includes(needle)
  })
}

/** 分组被删后，原来的条目留在库里，只是不再指向该分组。 */
export function releaseEntriesFromGroup(entries: VaultEntry[], groupId: string): VaultEntry[] {
  return entries.map((entry) => (entry.groupId === groupId ? { ...entry, groupId: '' } : { ...entry }))
}

export function clearDanglingGroupIds(entries: VaultEntry[], groups: VaultGroup[]): VaultEntry[] {
  const known = new Set(groups.map((group) => group.id))
  return entries.map((entry) => (entry.groupId && !known.has(entry.groupId) ? { ...entry, groupId: '' } : entry))
}

export function mergeVaultEntries(
  current: VaultEntry[],
  incoming: VaultEntry[]
): { entries: VaultEntry[]; added: number; updated: number } {
  const next = current.map((entry) => ({ ...entry }))
  let added = 0
  let updated = 0
  for (const entry of incoming) {
    const index = next.findIndex((item) => item.id === entry.id)
    if (index >= 0) {
      next[index] = { ...entry }
      updated += 1
    } else {
      next.push({ ...entry })
      added += 1
    }
  }
  return { entries: next, added, updated }
}

export function mergeVaultGroups(
  current: VaultGroup[],
  incoming: VaultGroup[]
): { groups: VaultGroup[]; added: number; updated: number } {
  const next = current.map((group) => ({ ...group }))
  let added = 0
  let updated = 0
  for (const group of incoming) {
    const index = next.findIndex((item) => item.id === group.id)
    if (index >= 0) {
      next[index] = { ...group }
      updated += 1
    } else {
      next.push({ ...group })
      added += 1
    }
  }
  return { groups: next, added, updated }
}

export function serializeVaultPayload(payload: VaultPayload): string {
  return JSON.stringify({ entries: payload.entries, groups: payload.groups })
}

/** 兼容只有 entries、没有 groups / groupId 的旧备份。 */
export function deserializeVaultPayload(json: string): VaultPayload {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new VaultFormatError('保险库内容无效')
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { entries?: unknown }).entries)) {
    throw new VaultFormatError('保险库内容无效')
  }
  const record = parsed as { entries: unknown[]; groups?: unknown }
  if (record.groups !== undefined && !Array.isArray(record.groups)) {
    throw new VaultFormatError('保险库分组无效')
  }
  const groups = Array.isArray(record.groups) ? record.groups.map((item) => readVaultGroup(item)) : []
  const entries = clearDanglingGroupIds(
    record.entries.map((item) => readVaultEntry(item)),
    groups
  )
  return { entries, groups }
}

export function isVaultCopyField(value: unknown): value is (typeof COPY_FIELDS)[number] {
  return typeof value === 'string' && (COPY_FIELDS as readonly string[]).includes(value)
}

export { VaultDecryptError, VaultFormatError }
