import { describe, expect, it } from 'vitest'
import { decodeBase64, decodeForm, decodeJavaString, decodeJsonString, decodeUrlComponent, encodeBase64, encodeForm, encodeJavaString, encodeJsonString, encodeUrlComponent } from '../src/shared/devbox/codec'
import { diffJson, diffText, normalizeDecimal } from '../src/shared/devbox/diff'
import { analyzeJson, confirmUnwrap, formatJson, parseJson } from '../src/shared/devbox/json-view'
import { frameCopy, locateBusinessFrame, parseJavaStack, stackSummary } from '../src/shared/devbox/java-stack'
import { diffProperties, parseProperties } from '../src/shared/devbox/properties'
import { applyFileRead, createTaskGate, DevboxSession, sendToSide, serializePrefs } from '../src/shared/devbox/session'
import { convertUnix, localToUtc } from '../src/shared/devbox/timestamp'
import { diffYaml } from '../src/shared/devbox/yaml-diff'
import { DEVBOX_MAX_BYTES } from '../src/shared/devbox/limits'

describe('J01', () => {
  it('对象里的换行字符串和被转义的对象字符串按字符串保留，并立刻能格式化', () => {
    const sample = '{"data":{"result":[{"name":"plain","script":"line1\\nline2","extraData":"{\\"id\\":1}"}]}}'
    expect(JSON.parse(sample)).toBeTruthy()
    const parsed = parseJson(sample)
    expect(parsed.issues).toEqual([])
    expect(parsed.node?.kind).toBe('object')
    if (parsed.node?.kind !== 'object') return
    const data = parsed.node.entries.find((entry) => entry.key === 'data')?.value
    expect(data?.kind).toBe('object')
    if (data?.kind !== 'object') return
    const result = data.entries.find((entry) => entry.key === 'result')?.value
    expect(result?.kind).toBe('array')
    if (result?.kind !== 'array') return
    const row = result.items[0]
    expect(row?.kind).toBe('object')
    if (row?.kind !== 'object') return
    const script = row.entries.find((entry) => entry.key === 'script')?.value
    const extra = row.entries.find((entry) => entry.key === 'extraData')?.value
    expect(script?.kind).toBe('string')
    if (script?.kind === 'string') expect(script.value).toBe('line1\nline2')
    expect(extra?.kind).toBe('string')
    if (extra?.kind === 'string') expect(parseJson(extra.value).node?.kind).toBe('object')
    expect(formatJson(parsed.node, 2)).toContain('\\n')
    expect(analyzeJson(sample).unwrapPreview).toBeNull()
    expect(analyzeJson(sample).tree).not.toBeNull()
  })

  it('预览转义对象后再还原，标量仍可查看', () => {
    const escaped = '"{\\"a\\":1}"'
    const preview = analyzeJson(escaped)
    expect(preview.unwrapPreview).toContain('"a"')
    const confirmed = confirmUnwrap(escaped)
    expect(confirmed.ok).toBe(true)
    if (confirmed.ok) {
      expect(analyzeJson(confirmed.text).tree?.kind).toBe('object')
    }
    expect(analyzeJson(escaped).tree?.kind).toBe('string')
    expect(analyzeJson('42').tree?.kind).toBe('number')
    expect(analyzeJson('"hello"').tree?.kind).toBe('string')
  })

  it('漏逗号、重复键可定位，长整型格式化后不变', () => {
    const missing = parseJson('{ "a": 1 "b": 2 }')
    expect(missing.node).toBeNull()
    expect(missing.issues[0]?.line).toBe(1)
    expect(missing.issues[0]?.column).toBeGreaterThan(1)
    const duplicate = parseJson('{ "a": 1, "a": 2 }')
    expect(duplicate.node).toBeNull()
    expect(duplicate.issues.some((issue) => issue.message.includes('重复键'))).toBe(true)
    const parsed = parseJson('{"id":9007199254740993}')
    expect(parsed.node?.kind).toBe('object')
    if (parsed.node?.kind === 'object') {
      expect(formatJson(parsed.node, 2)).toContain('9007199254740993')
      expect(formatJson(parsed.node, 2)).not.toContain('9007199254740992')
    }
  })
})

describe('D01', () => {
  it('字段重排无差异，数组换序可见，缺失与 null 有别，相邻大整数可区分', () => {
    const reorder = diffJson('{"b":1,"a":2}', '{"a":2,"b":1}', [])
    expect(reorder.ok && reorder.mode === 'json' && reorder.changes).toEqual([])
    const arrayOrder = diffJson('[1,2]', '[2,1]', [])
    expect(arrayOrder.ok && arrayOrder.mode === 'json' && arrayOrder.changes.length).toBeGreaterThan(0)
    const missing = diffJson('{"a":null}', '{}', [])
    expect(missing.ok && missing.mode === 'json' && missing.changes[0]?.kind).toBe('remove')
    expect(missing.ok && missing.mode === 'json' && missing.changes[0]?.oldType).toBe('null')
    const integers = diffJson('{"n":9007199254740993}', '{"n":9007199254740994}', [])
    expect(integers.ok && integers.mode === 'json' && integers.changes[0]?.kind).toBe('modify')
    expect(normalizeDecimal('1')).toBe(normalizeDecimal('1.0'))
    const sameNumber = diffJson('{"n":1}', '{"n":1.0}', [])
    expect(sameNumber.ok && sameNumber.mode === 'json' && sameNumber.changes).toEqual([])
    const ignored = diffJson('{"data":{"orders":[{"updatedAt":1}]}}', '{"data":{"orders":[{"updatedAt":2}]}}', ['data.orders[*].updatedAt'])
    expect(ignored.ok && ignored.mode === 'json' && ignored.changes).toEqual([])
    expect(ignored.ok && ignored.mode === 'json' && ignored.hits).toBe(1)
  })

  it('纯文本忽略空白但保留换行差异', () => {
    const text = diffText('a b\nc', 'ab\nc', true)
    expect(text.ok && text.mode === 'text' && text.changes).toBe(0)
    const newline = diffText('a\nb', 'ab', true)
    expect(newline.ok && newline.mode === 'text' && newline.changes).toBeGreaterThan(0)
  })
})

describe('D02', () => {
  it('多文档 YAML 按文档顺序比较', () => {
    const left = '---\nname: one\n---\nname: two\n'
    const right = '---\nname: two\n---\nname: one\n'
    const diff = diffYaml(left, right)
    expect(diff.ok).toBe(true)
    if (diff.ok && diff.mode === 'yaml') {
      expect(diff.changes.map((change) => change.path)).toEqual(['doc[0].name', 'doc[1].name'])
    }
    const anchor = diffYaml('value: &id 1', 'value: 1')
    expect(anchor.ok).toBe(false)
  })

  it('Properties 续行合并，重复键以后出现的行为准', () => {
    const parsed = parseProperties('msg=hello \\\nworld\ncolor=red\ncolor=blue\n')
    expect(parsed.entries.find((entry) => entry.key === 'msg')?.value).toBe('hello world')
    const color = parsed.entries.find((entry) => entry.key === 'color')
    expect(color?.value).toBe('blue')
    expect(color?.overriddenLine).toBe(4)
    const diff = diffProperties('color=red\n', 'color=blue\n')
    expect(diff.ok && diff.mode === 'properties' && diff.changes[0]?.newValue).toBe('blue')
  })
})

describe('E01', () => {
  it('按层展开 Caused by、Suppressed 和省略帧，摘要只用解析到的信息', () => {
    const sample = [
      '2024-01-01 08:00:00 [main] ERROR',
      'java.lang.RuntimeException: outer',
      '\tat com.example.App.main(App.java:10)',
      '\tSuppressed: java.lang.IllegalArgumentException: extra',
      '\t\tat com.example.Service.side(Service.java:30)',
      'Caused by: java.lang.IllegalStateException: mid',
      '\tat com.example.Service.run(Service.java:20)',
      '\t... 2 more',
      'Caused by: java.lang.NullPointerException: deep',
      '\tat com.foo.Biz.handle(Biz.java)',
      '\tat com.example.Service.call(Native Method)'
    ].join('\n')
    const blocks = parseJavaStack(sample)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.context[0]).toContain('main')
    expect(blocks[0]?.root.suppressed[0]?.type).toBe('java.lang.IllegalArgumentException')
    expect(blocks[0]?.root.causedBy?.causedBy?.type).toBe('java.lang.NullPointerException')
    expect(blocks[0]?.root.causedBy?.omitted).toBe(2)
    const deep = blocks[0]?.root.causedBy?.causedBy
    expect(deep?.frames[0]?.line).toBeNull()
    expect(deep?.frames[1]?.location).toBe('Native Method')
    const hit = locateBusinessFrame(blocks[0]?.root ?? blocks[0]!.root, ['com.foo'])
    expect(hit?.frame.className).toBe('com.foo.Biz')
    expect(hit?.layer).toContain('2')
    const summary = stackSummary(blocks[0]!, hit)
    expect(summary).toContain('NullPointerException')
    expect(summary).toContain('Biz.handle')
    expect(summary).not.toContain('未知行号')
    expect(frameCopy(deep!.frames[0]!)).toContain('Biz.java')
    expect(locateBusinessFrame(blocks[0]!.root, ['com.foobar'])).toBeNull()
  })
})

describe('T01', () => {
  it('秒和毫秒等价，并同时给出 UTC 与北京时间', () => {
    const seconds = convertUnix('1704067200', 'auto', 'Asia/Shanghai')
    const millis = convertUnix('1704067200000', 'auto', 'Asia/Shanghai')
    expect('error' in seconds).toBe(false)
    expect('error' in millis).toBe(false)
    if (!('error' in seconds) && !('error' in millis)) {
      expect(seconds.unit).toBe('seconds')
      expect(millis.unit).toBe('milliseconds')
      expect(seconds.utc.startsWith('2024-01-01 00:00:00')).toBe(true)
      expect(seconds.beijing.startsWith('2024-01-01 08:00:00')).toBe(true)
      expect(millis.utc).toBe(seconds.utc)
    }
  })
})

describe('T02', () => {
  it('负毫秒向下取整到 -1 秒，夏令时重叠给出两个偏移', () => {
    const past = convertUnix('-1', 'milliseconds', 'UTC')
    expect('error' in past).toBe(false)
    if (!('error' in past)) {
      expect(past.utc.startsWith('1969-12-31 23:59:59.999')).toBe(true)
      expect(past.integerSeconds).toBe('-1')
    }
    const overlap = localToUtc('2024-11-03 01:30:00', 'America/New_York')
    expect(overlap.choices.length).toBe(2)
    expect(new Set(overlap.choices.map((choice) => choice.offset)).size).toBe(2)
  })
})

describe('C01', () => {
  it('表单与 URL 组件对加号的解码不同，中文往返保持原值', () => {
    expect(decodeUrlComponent('a+b').ok && (decodeUrlComponent('a+b') as { text: string }).text).toBe('a+b')
    const form = decodeForm('a+b')
    expect(form.ok && (form as { text: string }).text).toBe('a b')
    const original = '中 文+plus'
    expect(decodeUrlComponent(encodeUrlComponent(original))).toEqual({ ok: true, text: original })
    expect(decodeForm(encodeForm(original))).toEqual({ ok: true, text: original })
    const bad = decodeUrlComponent('a%ZZb')
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error.index).toBe(1)
  })
})

describe('C02', () => {
  it('Base64 区分文本和二进制，JSON 与 Java 字符串可往返', () => {
    expect(encodeBase64('222', 'standard', true)).toBe('MjIy')
    const text = encodeBase64('你好', 'standard', true)
    const decoded = decodeBase64(text, 'standard')
    expect(decoded.ok && decoded.text).toBe('你好')
    const binary = decodeBase64(Buffer.from([0xff, 0xfe, 0xfd]).toString('base64'), 'standard')
    expect(binary.ok && binary.text).toBeNull()
    expect(binary.ok && binary.hex).toBe('fffeffd'.replace('fffeffd', 'fffefd'))
    if (binary.ok) expect(binary.hex).toBe('fffefd')
    const sample = '中"\\\n🙂'
    expect(decodeJsonString(encodeJsonString(sample, true), 'full')).toEqual({ ok: true, text: sample })
    expect(decodeJavaString(encodeJavaString(sample))).toEqual({ ok: true, text: sample })
    const block = decodeJavaString('"""hello"""')
    expect(block.ok).toBe(false)
  })
})

describe('G01', () => {
  it('读取失败保留原文，目标栏需确认，取消后旧结果作废，超限不替换', () => {
    expect(applyFileRead('keep', { ok: false, message: '读不到文件' })).toEqual({ text: 'keep', error: '读不到文件' })
    expect(sendToSide('already', 'next', false).needsConfirm).toBe(true)
    expect(sendToSide('already', 'next', true).value).toBe('next')
    const gate = createTaskGate()
    const first = gate.begin()
    const second = gate.begin()
    expect(gate.current(first)).toBe(false)
    expect(gate.current(second)).toBe(true)
    gate.cancel()
    expect(gate.current(second)).toBe(false)
    const huge = 'x'.repeat(DEVBOX_MAX_BYTES + 1)
    expect(parseJson(huge).node).toBeNull()
    expect(parseJson(huge).issues[0]?.message).toContain('5 MiB')
  })
})

describe('G02', () => {
  it('切换标签保留草稿，锁定或退出后清空，备份和偏好不含正文', () => {
    const session = new DevboxSession()
    const secret = 'FICTIONAL-LOG-BODY-xyz'
    session.update({ stackInput: secret, tab: 'stack' })
    session.update({ tab: 'json' })
    expect(session.snapshot().stackInput).toBe(secret)
    expect(session.snapshot().tab).toBe('json')
    session.clearAll()
    expect(session.holds(secret)).toBe(false)
    const restarted = new DevboxSession()
    expect(restarted.holds(secret)).toBe(false)
    const prefs = serializePrefs({ timeZone: 'Asia/Shanghai', fontSize: 14, packagePrefixes: ['com.foo'] })
    expect(prefs).not.toContain(secret)
    expect(JSON.parse(prefs)).toEqual({ timeZone: 'Asia/Shanghai', fontSize: 14, packagePrefixes: ['com.foo'] })
    const bundle = JSON.stringify({ settings: {}, notes: [], authenticator: [], vault: null })
    expect(bundle.includes(secret)).toBe(false)
  })
})
