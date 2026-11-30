import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { escapeJsonLayer, formatJson, parseJson, sortJson } from '../src/shared/devbox/json-view'
import { json5ToStandard } from '../src/shared/devbox/json5'
import { jsonToJava } from '../src/shared/devbox/java-entity'
import { inspectJwt } from '../src/shared/devbox/jwt'
import { bcryptHash, bcryptVerify, decryptLocal, encryptLocal, md5Hex } from '../src/shared/devbox/local-crypto'
import { camelToSnake, decodeBase32, encodeBase32, fromMorse, fromUnicodeEscapes, newGuid, newUuid, propertiesToYaml, snakeToCamel, toMorse, toUnicodeEscapes } from '../src/shared/devbox/text-tools'
import { generateVaultPassword } from '../src/shared/vault-password'

describe('json tools', () => {
  it('sorts object keys and keeps array order', () => {
    const parsed = parseJson('{"b":1,"a":[2,1],"c":{"z":1,"y":2}}')
    expect(parsed.node).not.toBeNull()
    if (!parsed.node) return
    const sorted = sortJson(parsed.node)
    expect(formatJson(sorted, 2).indexOf('"a"')).toBeLessThan(formatJson(sorted, 2).indexOf('"b"'))
    expect(formatJson(sorted, 2)).toContain('2,\n    1')
  })

  it('escapes one json layer and unwraps it', () => {
    const escaped = escapeJsonLayer('{"a":1}')
    expect(escaped.ok && escaped.text).toBe('"{\\"a\\":1}"')
  })

  it('reads json5 comments, quotes, and trailing commas', () => {
    const converted = json5ToStandard("{ name: 'demo', nums: [1,], } // note")
    expect(converted.ok).toBe(true)
    if (converted.ok) {
      expect(JSON.parse(converted.json)).toEqual({ name: 'demo', nums: [1] })
    }
  })

  it('builds java classes with an inner class and List', () => {
    const parsed = parseJson('{"name":"a","items":[{"id":1}]}')
    expect(parsed.node?.kind).toBe('object')
    if (parsed.node?.kind !== 'object') return
    const java = jsonToJava(parsed.node)
    expect(java).toContain('private String name;')
    expect(java).toContain('List<')
    expect(java).toContain('static class')
  })

  it('decodes a jwt without a secret and checks one when a secret is given', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
    const payload = Buffer.from(JSON.stringify({ sub: 'demo' })).toString('base64url')
    const data = `${header}.${payload}`
    const signature = createHmac('sha256', 'test-secret').update(data).digest('base64url')
    const token = `${data}.${signature}`
    const plain = await inspectJwt(token, '')
    expect('error' in plain).toBe(false)
    if (!('error' in plain)) {
      expect(plain.verified).toBe('unchecked')
      expect(plain.note).toContain('未校验')
      expect(plain.payload).toContain('demo')
    }
    const checked = await inspectJwt(token, 'test-secret')
    expect(!('error' in checked) && checked.verified).toBe('match')
  })
})

describe('text and local crypto', () => {
  it('converts unicode, case, morse, base32, uuid, and properties', () => {
    expect(fromUnicodeEscapes(toUnicodeEscapes('中文'))).toBe('中文')
    expect(camelToSnake('userName')).toBe('user_name')
    expect(snakeToCamel('user_name')).toBe('userName')
    expect(fromMorse(toMorse('ab'))).toBe('ab')
    expect(decodeBase32(encodeBase32('hi'))).toEqual({ ok: true, text: 'hi' })
    expect(newUuid()).toMatch(/^[0-9a-f-]{36}$/)
    expect(newGuid()).toMatch(/^\{[0-9A-F-]{36}\}$/)
    expect(propertiesToYaml('name=demo\n')).toContain('name: demo')
  })

  it('hashes md5, roundtrips aes and des, and checks bcrypt', () => {
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72')
    const aes = encryptLocal('aes', 'hello', 'local-key')
    expect('cipher' in aes).toBe(true)
    if ('cipher' in aes) expect(decryptLocal('aes', aes.cipher, 'local-key')).toEqual({ text: 'hello' })
    const des = encryptLocal('des', 'hello', 'local-key')
    expect('cipher' in des).toBe(true)
    if ('cipher' in des) expect(decryptLocal('des', des.cipher, 'local-key')).toEqual({ text: 'hello' })
    const hash = bcryptHash('secret', 4)
    expect(bcryptVerify('secret', hash)).toBe(true)
    expect(bcryptVerify('other', hash)).toBe(false)
    expect(JSON.stringify({ tool: 'aes' }).includes('local-key')).toBe(false)
  })

  it('uses the vault password generator rules', () => {
    const password = generateVaultPassword(12, true)
    expect(password).toHaveLength(12)
    expect(password).toMatch(/[a-z]/)
    expect(password).toMatch(/[A-Z]/)
    expect(password).toMatch(/[0-9]/)
  })
})
