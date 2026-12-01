import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { LEGACY_USER_DATA_DIR_NAMES } from './legacy-names'

export const LOCAL_STATE_FILE = 'Local State'
/** 新目录里已经生成过的主密钥，只留在新目录，避免盖掉后无法回看。 */
export const GENERATED_LOCAL_STATE_BACKUP = 'Local State.generated-by-mypocket'

/** 只补这些用户文件。不复制缓存，也不覆盖新目录里已经存在的文件。 */
export const USER_DATA_FILES = [
  'settings.json',
  'pocket-window.json',
  'devbox/prefs.json',
  'authenticator/accounts.enc.json',
  'vault/vault.enc.json',
  'notes/notes.json',
  'cloud/config.enc.json',
  'clipboard/history.json'
]

const DATA_MARKERS = ['settings.json', 'vault', 'notes', 'authenticator', 'cloud', 'devbox', 'clipboard']

export function directoryHasPocketData(dir: string): boolean {
  return DATA_MARKERS.some((name) => existsSync(join(dir, name)))
}

/** 新目录还没有数据时，选用第一份有内容的旧目录。已有数据则不动。 */
export function chooseLegacyUserData(appDataDir: string, newDir: string): string | null {
  if (directoryHasPocketData(newDir)) {
    return null
  }
  for (const name of LEGACY_USER_DATA_DIR_NAMES) {
    const candidate = join(appDataDir, name)
    if (candidate.toLowerCase() === newDir.toLowerCase()) {
      continue
    }
    if (directoryHasPocketData(candidate)) {
      return candidate
    }
  }
  return null
}

export function installLocationsDiffer(legacyLocation: string, currentDir: string): boolean {
  const normalize = (value: string): string => value.trim().replace(/[\\/]+$/g, '').toLowerCase()
  if (!normalize(legacyLocation) || !normalize(currentDir)) {
    return false
  }
  return normalize(legacyLocation) !== normalize(currentDir)
}

export function copyUserDataTree(fromDir: string, toDir: string): void {
  mkdirSync(toDir, { recursive: true })
  cpSync(fromDir, toDir, { recursive: true })
}

export function readOsCryptEncryptedKey(localStateText: string): string | null {
  try {
    const parsed = JSON.parse(localStateText) as { os_crypt?: { encrypted_key?: unknown } }
    const key = parsed.os_crypt?.encrypted_key
    return typeof key === 'string' && key.length > 0 ? key : null
  } catch {
    return null
  }
}

/** 旧目录有主密钥，且新目录缺失或不是同一把时，启动前改用旧密钥。 */
export function shouldAdoptLegacyOsCryptKey(legacyKey: string | null, currentKey: string | null): boolean {
  if (!legacyKey) {
    return false
  }
  return legacyKey !== currentKey
}

export function findLegacyUserDataDir(appDataDir: string, newDir: string): string | null {
  for (const name of LEGACY_USER_DATA_DIR_NAMES) {
    const candidate = join(appDataDir, name)
    if (candidate.toLowerCase() === newDir.toLowerCase()) {
      continue
    }
    if (directoryHasPocketData(candidate) || existsSync(join(candidate, LOCAL_STATE_FILE))) {
      return candidate
    }
  }
  return null
}

export function planMissingUserFiles(legacyDir: string, newDir: string): Array<{ from: string; to: string }> {
  const planned: Array<{ from: string; to: string }> = []
  for (const relativePath of USER_DATA_FILES) {
    const from = join(legacyDir, relativePath)
    const to = join(newDir, relativePath)
    if (existsSync(from) && !existsSync(to)) {
      planned.push({ from, to })
    }
  }
  return planned
}

/**
 * 在 Chromium 读取 Local State 之前调用。只写新目录：先把新生成的 Local State 改名留底，再复制旧文件。
 * 不修改、不删除旧目录。
 */
export function adoptLegacyLocalState(legacyDir: string, newDir: string): 'adopted' | 'kept' | 'no-legacy' {
  const legacyFile = join(legacyDir, LOCAL_STATE_FILE)
  if (!existsSync(legacyFile)) {
    return 'no-legacy'
  }
  const legacyKey = readOsCryptEncryptedKey(readFileSync(legacyFile, 'utf8'))
  const currentFile = join(newDir, LOCAL_STATE_FILE)
  const currentKey = existsSync(currentFile) ? readOsCryptEncryptedKey(readFileSync(currentFile, 'utf8')) : null
  if (!shouldAdoptLegacyOsCryptKey(legacyKey, currentKey)) {
    return 'kept'
  }
  mkdirSync(newDir, { recursive: true })
  if (existsSync(currentFile)) {
    const backup = join(newDir, GENERATED_LOCAL_STATE_BACKUP)
    if (!existsSync(backup)) {
      copyFileSync(currentFile, backup)
    }
  }
  copyFileSync(legacyFile, currentFile)
  return 'adopted'
}

export function copyMissingUserFiles(legacyDir: string, newDir: string): number {
  const planned = planMissingUserFiles(legacyDir, newDir)
  for (const item of planned) {
    mkdirSync(dirname(item.to), { recursive: true })
    copyFileSync(item.from, item.to)
  }
  return planned.length
}
