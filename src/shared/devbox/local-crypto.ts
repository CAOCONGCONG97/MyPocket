import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import des from 'des.js'

/** 只给主进程和测试用。密钥只出现在这次调用的参数里，不写入备份或日志。 */
export function md5Hex(text: string): string {
  return createHash('md5').update(text, 'utf8').digest('hex')
}

export function bcryptHash(password: string, rounds = 10): string {
  return bcrypt.hashSync(password, rounds)
}

export function bcryptVerify(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash)
}

const desCbc = des.CBC.instantiate(des.DES)

export function encryptLocal(algorithm: 'aes' | 'des', text: string, key: string): { cipher: string } | { error: string } {
  if (!key) return { error: '请填写密钥。密钥只在这次计算里使用。' }
  const aes = algorithm === 'aes'
  const secret = createHash('sha256').update(key, 'utf8').digest().subarray(0, aes ? 32 : 8)
  const iv = randomBytes(aes ? 16 : 8)
  if (aes) {
    const cipher = createCipheriv('aes-256-cbc', secret, iv)
    return { cipher: Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final()]).toString('base64') }
  }
  const encoder = desCbc.create({ type: 'encrypt', key: secret, iv })
  const encoded = Buffer.from(encoder.update(Buffer.from(text, 'utf8')).concat(encoder.final()))
  return { cipher: Buffer.concat([iv, encoded]).toString('base64') }
}

export function decryptLocal(algorithm: 'aes' | 'des', cipherText: string, key: string): { text: string } | { error: string } {
  if (!key) return { error: '请填写密钥。密钥只在这次计算里使用。' }
  try {
    const aes = algorithm === 'aes'
    const packed = Buffer.from(cipherText, 'base64')
    const ivLength = aes ? 16 : 8
    const secret = createHash('sha256').update(key, 'utf8').digest().subarray(0, aes ? 32 : 8)
    const iv = packed.subarray(0, ivLength)
    const body = packed.subarray(ivLength)
    if (aes) {
      const decipher = createDecipheriv('aes-256-cbc', secret, iv)
      return { text: Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8') }
    }
    const decoder = desCbc.create({ type: 'decrypt', key: secret, iv })
    return { text: Buffer.from(decoder.update(body).concat(decoder.final())).toString('utf8') }
  } catch {
    return { error: '解不开。请核对密钥和密文。' }
  }
}
