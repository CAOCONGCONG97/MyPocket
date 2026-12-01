import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { LEGACY_USER_DATA_DIR_NAMES } from './legacy-names'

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
