import type { DiffOutcome, StructuredChange } from './diff'
import { limitMessage } from './limits'

export type PropertyEntry = { key: string; value: string; line: number; overriddenLine: number | null }

export function parseProperties(text: string): { entries: PropertyEntry[]; issues: Array<{ message: string; line: number }> } {
  const limited = limitMessage(text)
  if (limited) return { entries: [], issues: [{ message: limited, line: 1 }] }
  const physical = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const logical: Array<{ text: string; line: number }> = []
  let buffer = ''
  let startLine = 1
  let pending = false
  for (let index = 0; index < physical.length; index += 1) {
    const line = physical[index] ?? ''
    if (!pending) startLine = index + 1
    const continues = /(?:^|[^\\])(?:\\\\)*\\$/.test(line)
    const piece = continues ? line.slice(0, -1) : line
    buffer += pending ? piece.replace(/^\s+/, '') : piece
    if (continues) {
      pending = true
      continue
    }
    logical.push({ text: buffer, line: startLine })
    buffer = ''
    pending = false
  }
  if (buffer) logical.push({ text: buffer, line: startLine })
  const entries: PropertyEntry[] = []
  const issues: Array<{ message: string; line: number }> = []
  for (const row of logical) {
    const trimmed = row.text.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue
    const split = splitProperty(row.text)
    if (!split) {
      issues.push({ message: '无法识别的配置行', line: row.line })
      continue
    }
    const previous = entries.find((entry) => entry.key === split.key)
    if (previous) {
      previous.value = split.value
      previous.overriddenLine = row.line
      issues.push({ message: `重复键「${split.key}」以后出现的第 ${row.line} 行为准`, line: row.line })
      continue
    }
    entries.push({ key: split.key, value: split.value, line: row.line, overriddenLine: null })
  }
  return { entries, issues }
}

function splitProperty(line: string): { key: string; value: string } | null {
  let key = ''
  let index = 0
  let escaping = false
  for (; index < line.length; index += 1) {
    const char = line[index] ?? ''
    if (escaping) {
      key += char
      escaping = false
      continue
    }
    if (char === '\\') {
      escaping = true
      continue
    }
    if (char === '=' || char === ':' || char === ' ' || char === '\t') break
    key += char
  }
  if (!key) return null
  let value = line.slice(index).replace(/^[ \t]*[=:]?[ \t]*/, '')
  value = decodeProperty(value)
  return { key: decodeProperty(key), value }
}

function decodeProperty(text: string): string {
  let result = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? ''
    if (char !== '\\') {
      result += char
      continue
    }
    const next = text[index + 1] ?? ''
    const mapped: Record<string, string> = { n: '\n', r: '\r', t: '\t', '\\': '\\', ' ': ' ', '=': '=', ':': ':' }
    if (next in mapped) {
      result += mapped[next]
      index += 1
      continue
    }
    if (next === 'u') {
      const hex = text.slice(index + 2, index + 6)
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        result += String.fromCharCode(Number.parseInt(hex, 16))
        index += 5
        continue
      }
    }
    result += next
    index += 1
  }
  return result
}

export function diffProperties(leftText: string, rightText: string): DiffOutcome {
  const left = parseProperties(leftText)
  const right = parseProperties(rightText)
  const changes: StructuredChange[] = []
  const keys = [...new Set([...left.entries.map((entry) => entry.key), ...right.entries.map((entry) => entry.key)])]
  for (const key of keys) {
    const leftEntry = left.entries.find((entry) => entry.key === key)
    const rightEntry = right.entries.find((entry) => entry.key === key)
    if (leftEntry && rightEntry && leftEntry.value === rightEntry.value) continue
    if (!leftEntry && rightEntry) {
      changes.push({ path: key, kind: 'add', oldValue: '', newValue: rightEntry.value, oldType: '缺失', newType: 'string' })
      continue
    }
    if (leftEntry && !rightEntry) {
      changes.push({ path: key, kind: 'remove', oldValue: leftEntry.value, newValue: '', oldType: 'string', newType: '缺失' })
      continue
    }
    changes.push({
      path: key,
      kind: 'modify',
      oldValue: leftEntry?.value ?? '',
      newValue: rightEntry?.value ?? '',
      oldType: 'string',
      newType: 'string'
    })
  }
  return { ok: true, mode: 'properties', changes, appliedRules: [], hits: 0 }
}

export function decodeFileBuffer(bytes: Buffer, encoding: 'utf8' | 'latin1'): string {
  return bytes.toString(encoding === 'latin1' ? 'latin1' : 'utf8')
}
