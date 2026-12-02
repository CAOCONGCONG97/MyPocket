export const VAULT_PREFS_FILE = 'vault-prefs.json'

export type VaultPrefs = {
  /** 为 false 时，用本机安全存储记住的口令自动解锁，不再每次输入。 */
  requireUnlockPassword: boolean
}

export function defaultVaultPrefs(): VaultPrefs {
  return { requireUnlockPassword: true }
}

export function normalizeVaultPrefs(raw: unknown): VaultPrefs {
  const fallback = defaultVaultPrefs()
  if (!raw || typeof raw !== 'object') {
    return fallback
  }
  const record = raw as { requireUnlockPassword?: unknown }
  return {
    requireUnlockPassword: record.requireUnlockPassword !== false
  }
}
