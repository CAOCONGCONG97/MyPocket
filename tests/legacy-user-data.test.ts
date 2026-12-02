import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LEGACY_USER_DATA_DIR_NAMES, LEGACY_VAULT_APP } from '../src/shared/legacy-names'
import {
  adoptLegacyLocalState,
  chooseLegacyUserData,
  copyMissingUserFiles,
  copyUserDataTree,
  installLocationsDiffer
} from '../src/shared/legacy-user-data'
import { openVault, sealVault, type VaultCipher } from '../src/shared/vault-crypto'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('legacy user data', () => {
  it('copies the old directory only when the new one is empty', () => {
    const root = mkdtempSync(join(tmpdir(), 'mypocket-'))
    roots.push(root)
    const appData = join(root, 'appdata')
    const oldDir = join(appData, LEGACY_USER_DATA_DIR_NAMES[0] ?? '')
    const nextDir = join(appData, 'mypocket')
    mkdirSync(join(oldDir, 'notes'), { recursive: true })
    writeFileSync(join(oldDir, 'settings.json'), '{"workMinutes":60}')
    mkdirSync(nextDir, { recursive: true })
    expect(chooseLegacyUserData(appData, nextDir)).toBe(oldDir)
    copyUserDataTree(oldDir, nextDir)
    expect(readFileSync(join(nextDir, 'settings.json'), 'utf8')).toContain('workMinutes')
    writeFileSync(join(nextDir, 'settings.json'), '{"workMinutes":1}')
    expect(chooseLegacyUserData(appData, nextDir)).toBeNull()
  })

  it('adopts the old Local State without changing the old directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'mypocket-'))
    roots.push(root)
    const legacy = join(root, 'legacy')
    const next = join(root, 'next')
    mkdirSync(legacy)
    mkdirSync(next)
    writeFileSync(join(legacy, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: 'old-key' } }))
    writeFileSync(join(next, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: 'new-key' } }))
    writeFileSync(join(legacy, 'settings.json'), '{"workMinutes":60}')
    expect(adoptLegacyLocalState(legacy, next)).toBe('adopted')
    expect(readFileSync(join(legacy, 'Local State'), 'utf8')).toContain('old-key')
    expect(readFileSync(join(next, 'Local State'), 'utf8')).toContain('old-key')
    expect(readFileSync(join(next, 'Local State.generated-by-mypocket'), 'utf8')).toContain('new-key')
    expect(copyMissingUserFiles(legacy, next)).toBe(1)
    expect(copyMissingUserFiles(legacy, next)).toBe(0)
    expect(adoptLegacyLocalState(legacy, next)).toBe('kept')
  })

  it('does not retire an install that lives in the same folder', () => {
    expect(installLocationsDiffer('C:\\Apps\\私人口袋\\', 'C:\\Apps\\私人口袋')).toBe(false)
    expect(installLocationsDiffer('C:\\Apps\\old', 'C:\\Apps\\new')).toBe(true)
  })

  it('still opens a vault file written with the previous app id', () => {
    const cipher = sealVault('{"entries":[]}', 'pw')
    const opened = openVault({ ...cipher, app: LEGACY_VAULT_APP } as unknown as VaultCipher, 'pw')
    expect(opened).toBe('{"entries":[]}')
  })
})
