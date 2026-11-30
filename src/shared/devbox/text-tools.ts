import { parseProperties } from './properties'
import { parseYamlDocuments } from './yaml-diff'

const MORSE: Record<string, string> = {
  a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---',
  k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-',
  u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....',
  '6': '-....', '7': '--...', '8': '---..', '9': '----.'
}

export function toUnicodeEscapes(text: string): string {
  return Array.from(text).map((char) => {
    const point = char.codePointAt(0) ?? 0
    if (point < 128) return char
    if (point <= 0xffff) return `\\u${point.toString(16).padStart(4, '0')}`
    const high = Math.floor((point - 0x10000) / 0x400) + 0xd800
    const low = ((point - 0x10000) % 0x400) + 0xdc00
    return `\\u${high.toString(16).padStart(4, '0')}\\u${low.toString(16).padStart(4, '0')}`
  }).join('')
}

export function fromUnicodeEscapes(text: string): string {
  return text.replace(/\\u([0-9a-fA-F]{4})/g, (_all, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
}

export function camelToSnake(text: string): string {
  return text.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[-\s]+/g, '_').toLowerCase()
}

export function snakeToCamel(text: string): string {
  return text.replace(/[_-]([a-zA-Z0-9])/g, (_all, char: string) => char.toUpperCase())
}

export function newUuid(): string {
  return crypto.randomUUID()
}

export function newGuid(): string {
  return `{${crypto.randomUUID().toUpperCase()}}`
}

export function toMorse(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word) => [...word].map((char) => MORSE[char] ?? char).join(' '))
    .join(' / ')
}

export function fromMorse(text: string): string {
  const reversed = new Map(Object.entries(MORSE).map(([char, code]) => [code, char]))
  return text
    .trim()
    .split(/\s*\/\s*/)
    .map((word) => word.split(/\s+/).map((code) => reversed.get(code) ?? code).join(''))
    .join(' ')
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function encodeBase32(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bits = ''
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0')
  let output = ''
  for (let index = 0; index < bits.length; index += 5) {
    output += BASE32[Number.parseInt(bits.slice(index, index + 5).padEnd(5, '0'), 2)] ?? ''
  }
  return output + '='.repeat((8 - (output.length % 8)) % 8)
}

export function decodeBase32(text: string): { ok: true; text: string } | { ok: false; message: string } {
  const compact = text.replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase()
  if (!/^[A-Z2-7]*$/.test(compact)) return { ok: false, message: '含有 Base32 字母表之外的字符' }
  let bits = ''
  for (const char of compact) bits += (BASE32.indexOf(char) >>> 0).toString(2).padStart(5, '0')
  const bytes: number[] = []
  for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(Number.parseInt(bits.slice(index, index + 8), 2))
  return { ok: true, text: new TextDecoder().decode(Uint8Array.from(bytes)) }
}

export function propertiesToYaml(text: string): string {
  const parsed = parseProperties(text)
  return parsed.entries
    .map((entry) => `${yamlKey(entry.key)}: ${yamlScalar(entry.value)}`)
    .join('\n')
}

function yamlKey(key: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key) ? key : JSON.stringify(key)
}

function yamlScalar(value: string): string {
  if (value === '' || /[:#\n]/.test(value) || value !== value.trim()) return JSON.stringify(value)
  return value
}

export function yamlEditorReport(text: string): { ok: boolean; message: string } {
  const parsed = parseYamlDocuments(text)
  const blocking = parsed.issues.filter((issue) => /锚点|标签|合并键|无法按 YAML/.test(issue.message))
  if (blocking[0]) return { ok: false, message: `第 ${blocking[0].line} 行：${blocking[0].message}` }
  return { ok: true, message: `已按现有 YAML 规则读入 ${parsed.docs.length} 段文档` }
}
