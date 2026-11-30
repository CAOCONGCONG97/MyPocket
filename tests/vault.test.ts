import { describe, expect, it } from 'vitest'
import { openVault, parseVaultBackup, sealVault } from '../src/shared/vault-crypto'
import {
  clampIdleLockMinutes,
  deserializeVaultEntries,
  filterVaultEntries,
  mergeVaultEntries,
  serializeVaultEntries,
  shouldAutoLock
} from '../src/shared/vault-entries'
import { VaultDecryptError, type VaultEntry } from '../src/shared/vault-types'

function sample(id: string, password = 'super-secret-密码'): VaultEntry {
  return {
    id,
    siteName: '示例站点',
    url: 'https://example.com/login',
    account: 'user@example.com',
    password,
    note: '备用说明',
    createdAt: 1,
    updatedAt: 2
  }
}

describe('vault crypto', () => {
  it('roundtrips entries and keeps the password out of the backup file', () => {
    const entries = [sample('a')]
    const cipher = sealVault(serializeVaultEntries(entries), '紧急口令-测试')
    const serialized = JSON.stringify(cipher)
    expect(serialized.includes('super-secret')).toBe(false)
    expect(serialized.includes('紧急口令')).toBe(false)
    expect(cipher.app).toBe('remind-vault')
    expect(cipher.format).toBe(1)
    const opened = deserializeVaultEntries(openVault(cipher, '紧急口令-测试'))
    expect(opened).toEqual(entries)
  })

  it('rejects a wrong password', () => {
    const cipher = sealVault('{"entries":[]}', 'correct-horse')
    expect(() => openVault(cipher, 'wrong-battery')).toThrow(VaultDecryptError)
  })

  it('rejects a tampered ciphertext', () => {
    const cipher = sealVault('{"entries":[]}', 'correct-horse')
    const flipped = cipher.ciphertext.endsWith('A')
      ? `${cipher.ciphertext.slice(0, -1)}B`
      : `${cipher.ciphertext.slice(0, -1)}A`
    expect(() => openVault({ ...cipher, ciphertext: flipped }, 'correct-horse')).toThrow(VaultDecryptError)
  })

  it('rejects authenticator-style plaintext exports', () => {
    expect(() =>
      parseVaultBackup(
        JSON.stringify({
          app: 'remind-authenticator',
          format: 1,
          kdf: 'scrypt',
          N: 16384,
          r: 8,
          p: 1,
          salt: '00'.repeat(16),
          iv: '00'.repeat(12),
          tag: '00'.repeat(16),
          ciphertext: 'AAAA',
          accounts: [{ secret: 'PLAIN' }]
        })
      )
    ).toThrow(/密码工具箱/)
  })
})

describe('vault search and idle lock', () => {
  const entries = [
    sample('a', 'not-in-search'),
    {
      ...sample('b', 'other-secret'),
      siteName: '内网门户',
      url: 'https://intra.local',
      account: 'zhangsan',
      note: '门禁卡在抽屉'
    }
  ]

  it('matches site, url, note and account, not the password', () => {
    expect(filterVaultEntries(entries, '示例').map((entry) => entry.id)).toEqual(['a'])
    expect(filterVaultEntries(entries, 'EXAMPLE.COM').map((entry) => entry.id)).toEqual(['a'])
    expect(filterVaultEntries(entries, '抽屉').map((entry) => entry.id)).toEqual(['b'])
    expect(filterVaultEntries(entries, 'zhang').map((entry) => entry.id)).toEqual(['b'])
    expect(filterVaultEntries(entries, 'not-in-search')).toEqual([])
    expect(filterVaultEntries(entries, '  ').map((entry) => entry.id)).toEqual(['a', 'b'])
  })

  it('locks after the configured idle minutes', () => {
    expect(clampIdleLockMinutes(undefined)).toBe(5)
    expect(clampIdleLockMinutes(0)).toBe(1)
    expect(clampIdleLockMinutes(999)).toBe(240)
    expect(shouldAutoLock(299, 5)).toBe(false)
    expect(shouldAutoLock(300, 5)).toBe(true)
    expect(shouldAutoLock(59, 1)).toBe(false)
    expect(shouldAutoLock(60, 1)).toBe(true)
  })

  it('merges import by id', () => {
    const current = [sample('a', 'old'), sample('keep', 'stay')]
    const incoming = [sample('a', 'new'), sample('added', 'fresh')]
    const merged = mergeVaultEntries(current, incoming)
    expect(merged.added).toBe(1)
    expect(merged.updated).toBe(1)
    expect(merged.entries.find((entry) => entry.id === 'a')?.password).toBe('new')
    expect(merged.entries.find((entry) => entry.id === 'keep')?.password).toBe('stay')
    expect(merged.entries.find((entry) => entry.id === 'added')?.password).toBe('fresh')
  })
})
