import {
  VaultDecryptError,
  VaultFormatError,
  type VaultEntry
} from './vault-types'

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

export function isVaultEntry(value: unknown): value is VaultEntry {
  if (!value || typeof value !== 'object') {
    return false
  }
  const entry = value as Record<string, unknown>
  return (
    typeof entry.id === 'string' &&
    entry.id.length > 0 &&
    typeof entry.siteName === 'string' &&
    typeof entry.url === 'string' &&
    typeof entry.account === 'string' &&
    typeof entry.password === 'string' &&
    typeof entry.note === 'string' &&
    typeof entry.createdAt === 'number' &&
    typeof entry.updatedAt === 'number'
  )
}

/** 只搜网站名、网址、说明、账号，不搜密码本身。 */
export function filterVaultEntries(entries: VaultEntry[], query: string): VaultEntry[] {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return entries.slice()
  }
  return entries.filter((entry) => {
    const haystack = [entry.siteName, entry.url, entry.note, entry.account].join('\n').toLowerCase()
    return haystack.includes(needle)
  })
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

export function serializeVaultEntries(entries: VaultEntry[]): string {
  return JSON.stringify({ entries })
}

export function deserializeVaultEntries(json: string): VaultEntry[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new VaultFormatError('保险库内容无效')
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { entries?: unknown }).entries)) {
    throw new VaultFormatError('保险库内容无效')
  }
  const result: VaultEntry[] = []
  for (const item of (parsed as { entries: unknown[] }).entries) {
    if (!isVaultEntry(item)) {
      throw new VaultFormatError('保险库条目无效')
    }
    result.push(item)
  }
  return result
}

export function isVaultCopyField(value: unknown): value is (typeof COPY_FIELDS)[number] {
  return typeof value === 'string' && (COPY_FIELDS as readonly string[]).includes(value)
}

export { VaultDecryptError, VaultFormatError }
