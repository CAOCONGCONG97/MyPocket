import { describe, expect, it } from 'vitest'
import { backupEndpoint, openCloudBundle, sealCloudBundle, type PocketCloudBundle } from '../src/shared/cloud-backup'
import { DEFAULT_SETTINGS } from '../src/core/types'

const bundle: PocketCloudBundle = {
  app: 'remind-pocket',
  format: 1,
  settings: { ...DEFAULT_SETTINGS, workMinutes: 45 },
  notes: [],
  authenticator: [
    {
      id: 'acct',
      issuer: '示例',
      label: '账号',
      secret: 'PLAINTEXTSECRET',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      createdAt: 1,
      updatedAt: 1
    }
  ],
  vault: null
}

describe('cloud backup', () => {
  it('encrypts the bundle so the server file has no plaintext secret', () => {
    const cipher = sealCloudBundle(bundle, 'backup-pass-与紧急密码不同')
    const serialized = JSON.stringify(cipher)
    expect(cipher.app).toBe('remind-pocket-cloud')
    expect(serialized.includes('PLAINTEXTSECRET')).toBe(false)
    expect(serialized.includes('backup-pass')).toBe(false)
    const opened = openCloudBundle(cipher, 'backup-pass-与紧急密码不同')
    expect(opened.settings.workMinutes).toBe(45)
    expect(opened.authenticator[0]?.secret).toBe('PLAINTEXTSECRET')
  })

  it('rejects a wrong backup password', () => {
    const cipher = sealCloudBundle(bundle, 'correct-backup')
    expect(() => openCloudBundle(cipher, 'wrong-backup')).toThrow()
  })

  it('builds the fixed https backup path and rejects http', () => {
    expect(backupEndpoint('https://backup.example.com')).toBe('https://backup.example.com/pocket/backup')
    expect(backupEndpoint('https://backup.example.com/pocket/backup')).toBe(
      'https://backup.example.com/pocket/backup'
    )
    expect(() => backupEndpoint('http://backup.example.com')).toThrow(/HTTPS/)
    expect(() => backupEndpoint('https://user:secret@backup.example.com')).toThrow(/不要把/)
  })
})
