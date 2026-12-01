import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { LEGACY_VAULT_APP } from './legacy-names'
import { VaultDecryptError, VaultFormatError } from './vault-types'

/** 与紧急密码哈希同一档 scrypt，避免解锁时再引入另一套无法说明的参数。 */
const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const KEY_LEN = 32
const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BYTES = 16

export const VAULT_APP = 'mypocket-vault'
export const VAULT_FORMAT = 1

/**
 * 密码工具箱 v1 备份。
 * 密文由紧急密码派生密钥做 AES-256-GCM，文件里没有口令、没有明文密码。
 * 导入时必须用导出时的同一套紧急密码。
 */
export type VaultCipher = {
  app: typeof VAULT_APP
  format: typeof VAULT_FORMAT
  kdf: 'scrypt'
  N: number
  r: number
  p: number
  salt: string
  iv: string
  tag: string
  ciphertext: string
}

function requireHex(value: unknown, byteLength: number): string {
  if (typeof value !== 'string' || !/^[0-9a-f]+$/i.test(value) || value.length !== byteLength * 2) {
    throw new VaultFormatError('备份字段无效')
  }
  return value.toLowerCase()
}

function requireBase64(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 5_000_000) {
    throw new VaultFormatError('备份密文无效')
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new VaultFormatError('备份密文无效')
  }
  return value
}

/** 只接受本应用写出的 v1 参数，拒绝被改大的 scrypt 以免导入时被拖死。 */
export function readVaultCipher(value: unknown): VaultCipher {
  if (!value || typeof value !== 'object') {
    throw new VaultFormatError('备份不是 JSON 对象')
  }
  const record = value as Record<string, unknown>
  if ((record.app !== VAULT_APP && record.app !== LEGACY_VAULT_APP) || record.format !== VAULT_FORMAT || record.kdf !== 'scrypt') {
    throw new VaultFormatError('不是密码工具箱 v1 备份')
  }
  if (record.N !== SCRYPT_N || record.r !== SCRYPT_R || record.p !== SCRYPT_P) {
    throw new VaultFormatError('备份的密钥参数不受支持')
  }
  return {
    app: VAULT_APP,
    format: VAULT_FORMAT,
    kdf: 'scrypt',
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    salt: requireHex(record.salt, SALT_BYTES),
    iv: requireHex(record.iv, IV_BYTES),
    tag: requireHex(record.tag, TAG_BYTES),
    ciphertext: requireBase64(record.ciphertext)
  }
}

export function parseVaultBackup(raw: string): VaultCipher {
  if (raw.length > 8_000_000) {
    throw new VaultFormatError('备份文件过大')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new VaultFormatError('备份不是有效 JSON')
  }
  return readVaultCipher(parsed)
}

export function sealVault(plainUtf8: string, password: string): VaultCipher {
  if (!password) {
    throw new VaultFormatError('密码不能为空')
  }
  const salt = randomBytes(SALT_BYTES)
  const iv = randomBytes(IV_BYTES)
  const key = scryptSync(password, salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plainUtf8, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    app: VAULT_APP,
    format: VAULT_FORMAT,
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

export function openVault(cipher: VaultCipher, password: string): string {
  const checked = readVaultCipher(cipher)
  if (!password) {
    throw new VaultDecryptError()
  }
  try {
    const key = scryptSync(password, Buffer.from(checked.salt, 'hex'), KEY_LEN, {
      N: checked.N,
      r: checked.r,
      p: checked.p
    })
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(checked.iv, 'hex'))
    decipher.setAuthTag(Buffer.from(checked.tag, 'hex'))
    const plain = Buffer.concat([
      decipher.update(Buffer.from(checked.ciphertext, 'base64')),
      decipher.final()
    ])
    return plain.toString('utf8')
  } catch (error) {
    if (error instanceof VaultFormatError) {
      throw error
    }
    throw new VaultDecryptError()
  }
}
