import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openVault, parseVaultBackup, sealVault } from '../src/shared/vault-crypto'
import {
  clampIdleLockMinutes,
  deserializeVaultPayload,
  filterVaultEntries,
  mergeVaultEntries,
  mergeVaultGroups,
  findDuplicateLogin,
  normalizePort,
  releaseEntriesFromGroup,
  serializeVaultPayload,
  shouldAutoLock,
  shouldClearOwnedClipboard,
  toBrowserUrl
} from '../src/shared/vault-entries'
import { clampPasswordLength, generateVaultPassword } from '../src/shared/vault-password'
import { VaultDecryptError, type VaultEntry } from '../src/shared/vault-types'

function sample(id: string, password = 'super-secret-密码'): VaultEntry {
  return {
    id,
    siteName: '示例站点',
    url: 'https://example.com/login',
    account: 'user@example.com',
    password,
    note: '备用说明',
    port: '',
    groupId: '',
    createdAt: 1,
    updatedAt: 2
  }
}

describe('vault crypto', () => {
  it('roundtrips entries and keeps the password out of the backup file', () => {
    const entries = [sample('a')]
    const groups = [{ id: 'work', name: '机密分组', createdAt: 1, updatedAt: 2 }]
    const cipher = sealVault(serializeVaultPayload({ entries, groups }), '紧急口令-测试')
    const serialized = JSON.stringify(cipher)
    expect(serialized.includes('super-secret')).toBe(false)
    expect(serialized.includes('紧急口令')).toBe(false)
    expect(serialized.includes('机密分组')).toBe(false)
    expect(cipher.app).toBe('mypocket-vault')
    expect(cipher.format).toBe(1)
    const opened = deserializeVaultPayload(openVault(cipher, '紧急口令-测试'))
    expect(opened.entries).toEqual(entries)
    expect(opened.groups).toEqual(groups)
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
          app: 'mypocket-authenticator',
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

  it('filters by group and keeps ungrouped entries when the group is removed', () => {
    const work = { ...sample('work-item'), groupId: 'work' }
    const home = { ...sample('home-item'), groupId: 'home' }
    const loose = sample('loose')
    expect(filterVaultEntries([work, home, loose], '', 'work').map((entry) => entry.id)).toEqual(['work-item'])
    expect(filterVaultEntries([work, home, loose], '', '').map((entry) => entry.id)).toEqual(['loose'])
    expect(filterVaultEntries([work, home, loose], '示例', 'all')).toHaveLength(3)
    const released = releaseEntriesFromGroup([work, home, loose], 'work')
    expect(released).toHaveLength(3)
    expect(released.find((entry) => entry.id === 'work-item')?.groupId).toBe('')
    expect(released.find((entry) => entry.id === 'work-item')?.password).toBe(work.password)
    expect(released.find((entry) => entry.id === 'home-item')?.groupId).toBe('home')
  })

  it('reads old backups without groups and merges group lists', () => {
    const legacy = deserializeVaultPayload(
      JSON.stringify({
        entries: [
          {
            id: 'old',
            siteName: '旧站点',
            url: '',
            account: 'a',
            password: 'legacy-secret',
            note: '',
            createdAt: 1,
            updatedAt: 2
          }
        ]
      })
    )
    expect(legacy.groups).toEqual([])
    expect(legacy.entries[0]?.groupId).toBe('')
    const dangling = deserializeVaultPayload(
      JSON.stringify({
        groups: [],
        entries: [{ ...sample('dangling'), groupId: 'missing' }]
      })
    )
    expect(dangling.entries[0]?.groupId).toBe('')
    const merged = mergeVaultGroups(
      [{ id: 'work', name: '工作', createdAt: 1, updatedAt: 1 }],
      [{ id: 'work', name: '公司', createdAt: 1, updatedAt: 3 }, { id: 'home', name: '个人', createdAt: 2, updatedAt: 2 }]
    )
    expect(merged.added).toBe(1)
    expect(merged.updated).toBe(1)
    expect(merged.groups.find((group) => group.id === 'work')?.name).toBe('公司')
    expect(merged.groups.find((group) => group.id === 'home')?.name).toBe('个人')
  })

  it('searches port, warns on the same url and account, and opens only http(s)', () => {
    const withPort = { ...sample('p'), port: '8443', url: 'https://example.com/login', account: 'User@Example.com' }
    expect(filterVaultEntries([withPort], '8443').map((entry) => entry.id)).toEqual(['p'])
    expect(normalizePort('')).toBe('')
    expect(normalizePort('443')).toBe('443')
    expect(() => normalizePort('0')).toThrow(/65535/)
    expect(findDuplicateLogin([withPort], { url: 'https://example.com/login/', account: 'user@example.com' })?.id).toBe('p')
    expect(findDuplicateLogin([withPort], { id: 'p', url: 'https://example.com/login', account: 'user@example.com' })).toBeUndefined()
    expect(findDuplicateLogin([withPort], { url: '', account: '' })).toBeUndefined()
    expect(toBrowserUrl('example.com/a')).toBe('https://example.com/a')
    expect(toBrowserUrl('javascript:alert(1)')).toBeNull()
    expect(toBrowserUrl('file:///C:/secret')).toBeNull()
    expect(shouldClearOwnedClipboard('secret', 'secret')).toBe(true)
    expect(shouldClearOwnedClipboard('other', 'secret')).toBe(false)
    expect(shouldClearOwnedClipboard('secret', null)).toBe(false)
  })
})

describe('vault toolbox unlock', () => {
  it('auto-unlocks when the embedded toolbox asks for status and verification is off', () => {
    const vaultWindow = readFileSync(join(__dirname, '../src/main/vault-window.ts'), 'utf8')
    expect(vaultWindow).toMatch(
      /handle\('vault:status'[\s\S]{0,500}?tryAutoUnlock\(\)[\s\S]{0,200}?currentStatus\(\)/
    )
    expect(vaultWindow).toMatch(/handle\('vault:copy'[\s\S]{0,400}?tryAutoUnlock\(\)[\s\S]{0,200}?copyText\(/)
    expect(vaultWindow).toMatch(/handle\('vault:save'[\s\S]{0,300}?tryAutoUnlock\(\)/)
    expect(vaultWindow).toMatch(/handle\('vault:remove'[\s\S]{0,200}?tryAutoUnlock\(\)/)
    expect(vaultWindow).toMatch(/handle\('vault:open-url'[\s\S]{0,400}?tryAutoUnlock\(\)/)
    expect(vaultWindow).toMatch(/handle\('vault:export'[\s\S]{0,250}?tryAutoUnlock\(\)[\s\S]{0,1600}?exportCipher\(/)
  })
})

describe('vault password generator', () => {
  it('builds a password of the requested length and charset', () => {
    expect(clampPasswordLength(3)).toBe(8)
    expect(clampPasswordLength(99)).toBe(64)
    const plain = generateVaultPassword(12, false)
    expect(plain).toHaveLength(12)
    expect(plain).toMatch(/[a-z]/)
    expect(plain).toMatch(/[A-Z]/)
    expect(plain).toMatch(/[0-9]/)
    expect(plain).toMatch(/^[a-zA-Z0-9]+$/)
    const withSymbols = generateVaultPassword(16, true)
    expect(withSymbols).toHaveLength(16)
    expect(withSymbols).toMatch(/[!@#$%^&*()\-_=+[\]{}:,.?]/)
  })
})
