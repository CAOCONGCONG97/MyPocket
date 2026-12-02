import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { app, safeStorage } from 'electron'
import { JsonFileStore } from './json-file-store'
import {
  VAULT_PREFS_FILE,
  defaultVaultPrefs,
  normalizeVaultPrefs,
  type VaultPrefs
} from '../shared/vault-prefs'

const SECRET_FILE = 'vault-unlock.secret'

export class VaultPrefsStore {
  private readonly prefs: JsonFileStore<VaultPrefs>
  private readonly secretPath: string

  constructor(userDataPath?: string) {
    const dir = userDataPath ?? app.getPath('userData')
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    this.prefs = new JsonFileStore<VaultPrefs>({
      filePath: join(dir, VAULT_PREFS_FILE),
      version: 1,
      createDefault: defaultVaultPrefs,
      migrate: (raw) => normalizeVaultPrefs(raw)
    })
    this.secretPath = join(dir, SECRET_FILE)
  }

  get(): VaultPrefs {
    return this.prefs.get()
  }

  setRequireUnlockPassword(required: boolean): VaultPrefs {
    const next = this.prefs.set({ requireUnlockPassword: required })
    if (required) {
      this.clearRememberedPassword()
    }
    return next
  }

  rememberPassword(password: string): boolean {
    if (!password || !safeStorage.isEncryptionAvailable()) {
      return false
    }
    try {
      const encrypted = safeStorage.encryptString(password)
      writeFileSync(this.secretPath, encrypted)
      return true
    } catch {
      return false
    }
  }

  readRememberedPassword(): string | null {
    if (!safeStorage.isEncryptionAvailable() || !existsSync(this.secretPath)) {
      return null
    }
    try {
      const encrypted = readFileSync(this.secretPath)
      return safeStorage.decryptString(encrypted)
    } catch {
      return null
    }
  }

  clearRememberedPassword(): void {
    try {
      writeFileSync(this.secretPath, '')
    } catch {
      // ignore
    }
  }
}
