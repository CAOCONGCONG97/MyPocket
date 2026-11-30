import type { DiffOutcome, StructuredChange } from './diff'
import { limitMessage } from './limits'

type YamlNode =
  | { kind: 'map'; entries: Array<{ key: string; value: YamlNode; line: number }>; line: number }
  | { kind: 'seq'; items: YamlNode[]; line: number }
  | { kind: 'scalar'; literal: string; scalarType: 'string' | 'number' | 'bool' | 'null'; line: number }

type YamlIssue = { message: string; line: number }

type YamlDoc = { node: YamlNode; line: number }

function scalarOf(raw: string, line: number): YamlNode {
  const text = raw.trim()
  if (text === '' || text === '~' || text === 'null' || text === 'Null' || text === 'NULL') {
    return { kind: 'scalar', literal: text === '' ? 'null' : text, scalarType: 'null', line }
  }
  if (text === 'true' || text === 'false' || text === 'True' || text === 'False') {
    return { kind: 'scalar', literal: text, scalarType: 'bool', line }
  }
  if (/^[+-]?(?:\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) {
    return { kind: 'scalar', literal: text, scalarType: 'number', line }
  }
  const quoted = /^"(.*)"$|^'(.*)'$/.exec(text)
  if (quoted) {
    return { kind: 'scalar', literal: quoted[1] ?? quoted[2] ?? '', scalarType: 'string', line }
  }
  return { kind: 'scalar', literal: text, scalarType: 'string', line }
}

function complexity(line: string, lineNo: number): YamlIssue | null {
  const code = line.replace(/"[^"]*"|'[^']*'/g, '')
  if (code.includes('<<')) return { message: '遇到合并键，可改用纯文本', line: lineNo }
  if (/![\w-]+/.test(code)) return { message: '遇到自定义标签，可改用纯文本', line: lineNo }
  if (/[&*][A-Za-z0-9_-]+/.test(code)) return { message: '遇到锚点或别名，可改用纯文本', line: lineNo }
  return null
}

function parseBlock(lines: string[], startLine: number): { node: YamlNode; issues: YamlIssue[] } {
  const issues: YamlIssue[] = []
  const root: YamlNode = { kind: 'map', entries: [], line: startLine }
  const stack: Array<{ indent: number; node: YamlNode }> = [{ indent: -1, node: root }]

  const attach = (indent: number, node: YamlNode, key?: { name: string; line: number }): void => {
    while (stack.length > 1 && indent <= (stack[stack.length - 1]?.indent ?? -1)) {
      stack.pop()
    }
    const parent = stack[stack.length - 1]?.node
    if (!parent) return
    if (parent.kind === 'map' && key) {
      if (parent.entries.some((entry) => entry.key === key.name)) {
        issues.push({ message: `重复键「${key.name}」`, line: key.line })
      }
      parent.entries.push({ key: key.name, value: node, line: key.line })
    } else if (parent.kind === 'seq') {
      parent.items.push(node)
    }
    if (node.kind !== 'scalar') {
      stack.push({ indent, node })
    }
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? ''
    if (!raw.trim() || /^\s*#/.test(raw)) continue
    const lineNo = startLine + index
    const complex = complexity(raw, lineNo)
    if (complex) issues.push(complex)
    const indent = raw.match(/^\s*/)?.[0].length ?? 0
    const body = raw.trim()
    const sequence = /^-\s*(.*)$/.exec(body)
    if (sequence) {
      const rest = sequence[1] ?? ''
      if (!rest) {
        attach(indent, { kind: 'map', entries: [], line: lineNo })
        continue
      }
      const nested = /^([^:#]+):\s*(.*)$/.exec(rest)
      if (nested) {
        const item: YamlNode = { kind: 'map', entries: [], line: lineNo }
        attach(indent, item)
        const value = scalarOf(nested[2] ?? '', lineNo)
        item.entries.push({ key: (nested[1] ?? '').trim(), value, line: lineNo })
        continue
      }
      attach(indent, scalarOf(rest, lineNo))
      continue
    }
    const mapped = /^([^:#]+):\s*(.*)$/.exec(body)
    if (!mapped) {
      issues.push({ message: '无法按 YAML 结构解析，可改用纯文本', line: lineNo })
      continue
    }
    const key = (mapped[1] ?? '').trim()
    const rest = mapped[2] ?? ''
    if (!rest) {
      const next = lines[index + 1] ?? ''
      const nextIndent = next.match(/^\s*/)?.[0].length ?? 0
      const child: YamlNode = next.trim().startsWith('-')
        ? { kind: 'seq', items: [], line: lineNo }
        : { kind: 'map', entries: [], line: lineNo }
      attach(indent, child, { name: key, line: lineNo })
      if (nextIndent <= indent && next.trim()) {
        issues.push({ message: `键「${key}」没有值`, line: lineNo })
      }
      continue
    }
    attach(indent, scalarOf(rest, lineNo), { name: key, line: lineNo })
  }
  const node = root.entries.length === 1 && root.entries[0] ? root : root
  return { node: root.entries.length === 0 ? { kind: 'scalar', literal: '', scalarType: 'null', line: startLine } : node, issues }
}

export function parseYamlDocuments(text: string): { docs: YamlDoc[]; issues: YamlIssue[] } {
  const limited = limitMessage(text)
  if (limited) return { docs: [], issues: [{ message: limited, line: 1 }] }
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const chunks: Array<{ line: number; lines: string[] }> = []
  let current: string[] = []
  let currentLine = 1
  lines.forEach((line, index) => {
    if (/^(---|\.\.\.)\s*$/.test(line.trim()) && (current.length > 0 || chunks.length > 0)) {
      if (current.some((item) => item.trim())) chunks.push({ line: currentLine, lines: current })
      current = []
      currentLine = index + 2
      return
    }
    if (/^---\s*$/.test(line.trim()) && current.length === 0) {
      currentLine = index + 2
      return
    }
    current.push(line)
  })
  if (current.some((item) => item.trim())) chunks.push({ line: currentLine, lines: current })
  const issues: YamlIssue[] = []
  const docs = chunks.map((chunk) => {
    const parsed = parseBlock(chunk.lines, chunk.line)
    issues.push(...parsed.issues)
    return { node: parsed.node, line: chunk.line }
  })
  return { docs, issues }
}

function typeOf(node: YamlNode): string {
  if (node.kind === 'scalar') return node.scalarType
  return node.kind
}

function textOf(node: YamlNode): string {
  if (node.kind === 'scalar') return node.literal
  if (node.kind === 'seq') return `序列(${node.items.length})`
  return `映射(${node.entries.length})`
}

function compareYaml(left: YamlNode | undefined, right: YamlNode | undefined, path: string, changes: StructuredChange[]): void {
  if (!left && right) {
    changes.push({ path, kind: 'add', oldValue: '', newValue: textOf(right), oldType: '缺失', newType: typeOf(right) })
    return
  }
  if (left && !right) {
    changes.push({ path, kind: 'remove', oldValue: textOf(left), newValue: '', oldType: typeOf(left), newType: '缺失' })
    return
  }
  if (!left || !right) return
  if (left.kind !== right.kind || (left.kind === 'scalar' && right.kind === 'scalar' && left.scalarType !== right.scalarType)) {
    changes.push({ path, kind: 'type', oldValue: textOf(left), newValue: textOf(right), oldType: typeOf(left), newType: typeOf(right) })
    return
  }
  if (left.kind === 'scalar' && right.kind === 'scalar') {
    if (left.literal !== right.literal) {
      changes.push({ path, kind: 'modify', oldValue: left.literal, newValue: right.literal, oldType: left.scalarType, newType: right.scalarType })
    }
    return
  }
  if (left.kind === 'seq' && right.kind === 'seq') {
    const length = Math.max(left.items.length, right.items.length)
    for (let index = 0; index < length; index += 1) {
      compareYaml(left.items[index], right.items[index], `${path}[${index}]`, changes)
    }
    return
  }
  if (left.kind === 'map' && right.kind === 'map') {
    const keys = [...new Set([...left.entries.map((entry) => entry.key), ...right.entries.map((entry) => entry.key)])]
    for (const key of keys) {
      compareYaml(
        left.entries.find((entry) => entry.key === key)?.value,
        right.entries.find((entry) => entry.key === key)?.value,
        `${path}${path ? '.' : ''}${key}`,
        changes
      )
    }
  }
}

export function diffYaml(leftText: string, rightText: string): DiffOutcome {
  const left = parseYamlDocuments(leftText)
  const right = parseYamlDocuments(rightText)
  const blocking = [...left.issues, ...right.issues].filter((issue) => /锚点|标签|合并键|无法按 YAML/.test(issue.message))
  if (blocking.length > 0) {
    const issue = blocking[0]
    return { ok: false, side: 'both', message: `第 ${issue?.line ?? 1} 行：${issue?.message ?? ''}` }
  }
  const changes: StructuredChange[] = []
  const length = Math.max(left.docs.length, right.docs.length)
  for (let index = 0; index < length; index += 1) {
    compareYaml(left.docs[index]?.node, right.docs[index]?.node, `doc[${index}]`, changes)
  }
  return { ok: true, mode: 'yaml', changes, appliedRules: [], hits: 0 }
}
