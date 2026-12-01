import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { readVaultCipher, type VaultCipher } from './vault-crypto'
import type { AccountRecord } from './authenticator-types'
import type { NoteRecord } from './notes'
import type { AppSettings } from '../core/types'
import { LEGACY_BUNDLE_APP, LEGACY_CLOUD_APP } from './legacy-names'
import { VaultDecryptError, VaultFormatError } from './vault-types'

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1

export const CLOUD_APP = 'mypocket-cloud'
export const CLOUD_FORMAT = 1

/** 上传到服务器的只有这一层密文。服务器看不到备份密码和业务明文。 */
export type CloudCipher = {
  app: typeof CLOUD_APP
  format: typeof CLOUD_FORMAT
  kdf: 'scrypt'
  N: number
  r: number
  p: number
  salt: string
  iv: string
  tag: string
  ciphertext: string
}

export type PocketCloudBundle = {
  app: 'mypocket'
  format: 1
  settings?: AppSettings
  notes?: NoteRecord[]
  authenticator?: AccountRecord[]
  vault?: VaultCipher | null
  /** 某一类在备份里不存在时，恢复不能把本机这一类清掉。 */
  present: {
    settings: boolean
    notes: boolean
    authenticator: boolean
    vault: boolean
  }
}

export function backupEndpoint(serverUrl: string): string {
  const trimmed = serverUrl.trim()
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new Error('服务器地址无效')
  }
  if (url.protocol !== 'https:') {
    throw new Error('服务器地址必须是 HTTPS')
  }
  if (url.username || url.password) {
    throw new Error('不要把令牌或密码写在服务器地址里')
  }
  const path = url.pathname.replace(/\/+$/, '')
  if (path.endsWith('/pocket/backup')) {
    return `${url.origin}${path}`
  }
  return `${url.origin}/pocket/backup`
}

export function sealCloudBundle(bundle: PocketCloudBundle, backupPassword: string): CloudCipher {
  if (!backupPassword) {
    throw new Error('请先设置备份密码')
  }
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(backupPassword, salt, 32, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(bundle), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    app: CLOUD_APP,
    format: CLOUD_FORMAT,
    kdf: 'scrypt',
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: encrypted.toString('base64')
  }
}

export function openCloudBundle(cipher: CloudCipher, backupPassword: string): PocketCloudBundle {
  if (!backupPassword || cipher.app !== CLOUD_APP || cipher.format !== CLOUD_FORMAT || cipher.kdf !== 'scrypt') {
    throw new VaultDecryptError()
  }
  if (cipher.N !== SCRYPT_N || cipher.r !== SCRYPT_R || cipher.p !== SCRYPT_P) {
    throw new VaultFormatError('云端备份的密钥参数不受支持')
  }
  try {
    const key = scryptSync(backupPassword, Buffer.from(cipher.salt, 'hex'), 32, {
      N: cipher.N,
      r: cipher.r,
      p: cipher.p
    })
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(cipher.iv, 'hex'))
    decipher.setAuthTag(Buffer.from(cipher.tag, 'hex'))
    const plain = Buffer.concat([
      decipher.update(Buffer.from(cipher.ciphertext, 'base64')),
      decipher.final()
    ]).toString('utf8')
    return parsePocketBundle(JSON.parse(plain) as unknown)
  } catch (error) {
    if (error instanceof VaultFormatError) {
      throw error
    }
    throw new VaultDecryptError()
  }
}

export function parseCloudCipher(value: unknown): CloudCipher {
  if (!value || typeof value !== 'object') {
    throw new VaultFormatError('云端响应不是备份文件')
  }
  const record = value as Record<string, unknown>
  if ((record.app !== CLOUD_APP && record.app !== LEGACY_CLOUD_APP) || record.format !== CLOUD_FORMAT) {
    throw new VaultFormatError('不是私人口袋云端备份')
  }
  return {
    app: CLOUD_APP,
    format: CLOUD_FORMAT,
    kdf: 'scrypt',
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    salt: String(record.salt),
    iv: String(record.iv),
    tag: String(record.tag),
    ciphertext: String(record.ciphertext)
  }
}

function parsePocketBundle(value: unknown): PocketCloudBundle {
  if (!value || typeof value !== 'object') {
    throw new VaultFormatError('云端备份内容无效')
  }
  const record = value as Record<string, unknown>
  if ((record.app !== 'mypocket' && record.app !== LEGACY_BUNDLE_APP) || record.format !== 1) {
    throw new VaultFormatError('云端备份内容无效')
  }
  const hasSettings = Object.prototype.hasOwnProperty.call(record, 'settings')
  const hasNotes = Object.prototype.hasOwnProperty.call(record, 'notes')
  const hasAuthenticator = Object.prototype.hasOwnProperty.call(record, 'authenticator')
  const hasVault = Object.prototype.hasOwnProperty.call(record, 'vault')
  if (hasSettings && (!record.settings || typeof record.settings !== 'object')) {
    throw new VaultFormatError('云端备份里的休息设置无效')
  }
  if (hasNotes && !Array.isArray(record.notes)) {
    throw new VaultFormatError('云端备份里的备忘录无效')
  }
  if (hasAuthenticator && !Array.isArray(record.authenticator)) {
    throw new VaultFormatError('云端备份里的认证器无效')
  }
  return {
    app: 'mypocket',
    format: 1,
    settings: hasSettings ? (record.settings as AppSettings) : undefined,
    notes: hasNotes ? (record.notes as NoteRecord[]) : undefined,
    authenticator: hasAuthenticator ? (record.authenticator as AccountRecord[]) : undefined,
    vault: !hasVault || record.vault == null ? null : readVaultCipher(record.vault),
    present: {
      settings: hasSettings,
      notes: hasNotes,
      authenticator: hasAuthenticator,
      vault: hasVault
    }
  }
}
