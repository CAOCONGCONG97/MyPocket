import { randomInt } from 'node:crypto'

const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const DIGITS = '0123456789'
const SYMBOLS = '!@#$%^&*()-_=+[]{}:,.?'

export const DEFAULT_PASSWORD_LENGTH = 16
export const MIN_PASSWORD_LENGTH = 8
export const MAX_PASSWORD_LENGTH = 64

export function clampPasswordLength(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return DEFAULT_PASSWORD_LENGTH
  }
  const whole = Math.floor(numeric)
  if (whole < MIN_PASSWORD_LENGTH) {
    return MIN_PASSWORD_LENGTH
  }
  if (whole > MAX_PASSWORD_LENGTH) {
    return MAX_PASSWORD_LENGTH
  }
  return whole
}

/** 至少含大小写和数字；勾选符号时再加一套。长度不够时优先保证种类。 */
export function generateVaultPassword(length: unknown, includeSymbols: boolean): string {
  const size = clampPasswordLength(length)
  const pools = [LOWER, UPPER, DIGITS]
  if (includeSymbols) {
    pools.push(SYMBOLS)
  }
  const alphabet = pools.join('')
  const chars = pools.map((pool) => pool[randomInt(pool.length)] ?? '')
  while (chars.length < size) {
    chars.push(alphabet[randomInt(alphabet.length)] ?? '')
  }
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1)
    const current = chars[index] ?? ''
    chars[index] = chars[swapIndex] ?? ''
    chars[swapIndex] = current
  }
  return chars.slice(0, size).join('')
}
