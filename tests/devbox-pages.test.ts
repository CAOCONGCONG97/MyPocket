import { describe, expect, it } from 'vitest'
import { encodeBase64 } from '../src/shared/devbox/codec'
import { diffJson, diffText } from '../src/shared/devbox/diff'
import { escapeJsonLayer, formatJson, minifyJson, parseJson, searchJsonHits, sortJson } from '../src/shared/devbox/json-view'
import { parseJavaStack } from '../src/shared/devbox/java-stack'
import { convertUnix } from '../src/shared/devbox/timestamp'
import { generateVaultPassword } from '../src/shared/vault-password'

describe('toolbox page actions', () => {
  const sample = '{"b":"ada","a":1}'

  it('JSON format, compress, escape, sort, and search jump', () => {
    const parsed = parseJson(sample)
    expect(parsed.issues).toEqual([])
    expect(parsed.node).not.toBeNull()
    if (!parsed.node) return
    expect(formatJson(parsed.node, 2)).toContain('\n')
    expect(minifyJson(parsed.node)).toBe(sample)
    const escaped = escapeJsonLayer(sample)
    expect(escaped.ok && escaped.text.startsWith('"')).toBe(true)
    const sorted = formatJson(sortJson(parsed.node), 2)
    expect(sorted.indexOf('"a"')).toBeLessThan(sorted.indexOf('"b"'))
    const hits = searchJsonHits(sample, 'ada')
    expect(hits.length).toBe(1)
    expect(sample.slice(hits[0]?.start, hits[0]?.end).toLowerCase()).toBe('ada')
    expect(searchJsonHits('', 'ada')).toEqual([])
    expect(parseJson('').issues[0]?.message).toBe('没有内容')
  })

  it('diff, base64, password, time, and stack samples', () => {
    const text = diffText('left', 'right', false)
    expect(text.ok && text.mode === 'text' && text.changes).toBeGreaterThan(0)
    const json = diffJson('{"a":1}', '{"a":2}', [])
    expect(json.ok && json.mode === 'json' && json.changes[0]?.kind).toBe('modify')
    expect(encodeBase64('222', 'standard', true)).toBe('MjIy')
    expect(generateVaultPassword(8, false)).toHaveLength(8)
    const time = convertUnix('1704067200', 'auto', 'Asia/Shanghai')
    expect('error' in time).toBe(false)
    const blocks = parseJavaStack('java.lang.IllegalStateException: boom\n\tat com.example.App.main(App.java:3)')
    expect(blocks[0]?.root.type).toBe('java.lang.IllegalStateException')
  })
})
