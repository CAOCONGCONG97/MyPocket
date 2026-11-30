import { DEVBOX_MAX_DEPTH, DEVBOX_MAX_NODES, limitMessage } from './limits'

export type JsonSpan = { line: number; column: number; index: number }

export type JsonNode =
  | { kind: 'object'; entries: JsonEntry[]; span: JsonSpan }
  | { kind: 'array'; items: JsonNode[]; span: JsonSpan }
  | { kind: 'string'; value: string; raw: string; span: JsonSpan }
  | { kind: 'number'; literal: string; span: JsonSpan }
  | { kind: 'boolean'; value: boolean; span: JsonSpan }
  | { kind: 'null'; span: JsonSpan }

export type JsonEntry = { key: string; keyRaw: string; keySpan: JsonSpan; value: JsonNode }

export type JsonIssue = { message: string; line: number; column: number; index: number }

export type JsonCandidate = { start: number; end: number; preview: string }

export type JsonAnalysis = {
  tree: JsonNode | null
  issues: JsonIssue[]
  unwrapPreview: string | null
  candidates: JsonCandidate[]
}

type ParseResult = { node: JsonNode | null; issues: JsonIssue[] }

class Cursor {
  index = 0
  line = 1
  column = 1
  nodes = 0
  depth = 0

  constructor(readonly text: string) {}

  get done(): boolean {
    return this.index >= this.text.length
  }

  span(): JsonSpan {
    return { line: this.line, column: this.column, index: this.index }
  }

  peek(): string {
    return this.text[this.index] ?? ''
  }

  bump(): string {
    const char = this.text[this.index] ?? ''
    this.index += 1
    if (char === '\n') {
      this.line += 1
      this.column = 1
    } else {
      this.column += 1
    }
    return char
  }

  issue(message: string, at?: JsonSpan): JsonIssue {
    const span = at ?? this.span()
    return { message, line: span.line, column: span.column, index: span.index }
  }
}

function skipSpace(cursor: Cursor): void {
  while (!cursor.done && /\s/.test(cursor.peek())) {
    cursor.bump()
  }
}

function parseString(cursor: Cursor): { value: string; raw: string; span: JsonSpan } | JsonIssue {
  const span = cursor.span()
  if (cursor.bump() !== '"') {
    return cursor.issue('字符串应以双引号开始', span)
  }
  let value = ''
  while (!cursor.done) {
    const char = cursor.bump()
    if (char === '"') {
      return { value, raw: cursor.text.slice(span.index, cursor.index), span }
    }
    if (char === '\\') {
      const escaped = cursor.bump()
      const mapped: Record<string, string> = {
        '"': '"',
        '\\': '\\',
        '/': '/',
        b: '\b',
        f: '\f',
        n: '\n',
        r: '\r',
        t: '\t'
      }
      if (escaped in mapped) {
        value += mapped[escaped]
        continue
      }
      if (escaped === 'u') {
        const hex = cursor.text.slice(cursor.index, cursor.index + 4)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          return cursor.issue('Unicode 转义不完整', cursor.span())
        }
        for (let step = 0; step < 4; step += 1) {
          cursor.bump()
        }
        value += String.fromCharCode(Number.parseInt(hex, 16))
        continue
      }
      return cursor.issue('无法识别的转义', cursor.span())
    }
    if (char === '\n') {
      return cursor.issue('字符串没有结束', span)
    }
    value += char
  }
  return cursor.issue('字符串没有结束', span)
}

function isIssue(value: { value: string; raw: string; span: JsonSpan } | JsonIssue): value is JsonIssue {
  return 'message' in value
}

function parseNumber(cursor: Cursor): JsonNode | JsonIssue {
  const span = cursor.span()
  const start = cursor.index
  if (cursor.peek() === '-') {
    cursor.bump()
  }
  if (cursor.peek() === '0') {
    cursor.bump()
  } else if (/[1-9]/.test(cursor.peek())) {
    while (/[0-9]/.test(cursor.peek())) {
      cursor.bump()
    }
  } else {
    return cursor.issue('数字不完整', span)
  }
  if (cursor.peek() === '.') {
    cursor.bump()
    if (!/[0-9]/.test(cursor.peek())) {
      return cursor.issue('小数不完整', span)
    }
    while (/[0-9]/.test(cursor.peek())) {
      cursor.bump()
    }
  }
  if (cursor.peek() === 'e' || cursor.peek() === 'E') {
    cursor.bump()
    if (cursor.peek() === '+' || cursor.peek() === '-') {
      cursor.bump()
    }
    if (!/[0-9]/.test(cursor.peek())) {
      return cursor.issue('指数不完整', span)
    }
    while (/[0-9]/.test(cursor.peek())) {
      cursor.bump()
    }
  }
  cursor.nodes += 1
  return { kind: 'number', literal: cursor.text.slice(start, cursor.index), span }
}

function parseValue(cursor: Cursor, issues: JsonIssue[]): JsonNode | null {
  skipSpace(cursor)
  if (cursor.nodes > DEVBOX_MAX_NODES) {
    issues.push(cursor.issue(`节点超过 ${DEVBOX_MAX_NODES} 个。请缩小输入。`))
    return null
  }
  const char = cursor.peek()
  if (char === '{') {
    return parseObject(cursor, issues)
  }
  if (char === '[') {
    return parseArray(cursor, issues)
  }
  if (char === '"') {
    const parsed = parseString(cursor)
    if (isIssue(parsed)) {
      issues.push(parsed)
      return null
    }
    cursor.nodes += 1
    return { kind: 'string', value: parsed.value, raw: parsed.raw, span: parsed.span }
  }
  if (char === '-' || /[0-9]/.test(char)) {
    const parsed = parseNumber(cursor)
    if ('message' in parsed && parsed.kind === undefined) {
      issues.push(parsed as JsonIssue)
      return null
    }
    if ('message' in parsed) {
      issues.push(parsed as JsonIssue)
      return null
    }
    return parsed
  }
  const span = cursor.span()
  if (cursor.text.startsWith('true', cursor.index)) {
    for (let step = 0; step < 4; step += 1) cursor.bump()
    cursor.nodes += 1
    return { kind: 'boolean', value: true, span }
  }
  if (cursor.text.startsWith('false', cursor.index)) {
    for (let step = 0; step < 5; step += 1) cursor.bump()
    cursor.nodes += 1
    return { kind: 'boolean', value: false, span }
  }
  if (cursor.text.startsWith('null', cursor.index)) {
    for (let step = 0; step < 4; step += 1) cursor.bump()
    cursor.nodes += 1
    return { kind: 'null', span }
  }
  issues.push(cursor.issue(char ? '这里不是合法的 JSON 值' : '内容不完整', span))
  return null
}

function parseObject(cursor: Cursor, issues: JsonIssue[]): JsonNode | null {
  const span = cursor.span()
  cursor.bump()
  cursor.depth += 1
  if (cursor.depth > DEVBOX_MAX_DEPTH) {
    issues.push(cursor.issue(`嵌套超过 ${DEVBOX_MAX_DEPTH} 层。请缩小输入。`, span))
    return null
  }
  const entries: JsonEntry[] = []
  const seen = new Map<string, JsonSpan>()
  skipSpace(cursor)
  if (cursor.peek() === '}') {
    cursor.bump()
    cursor.depth -= 1
    cursor.nodes += 1
    return { kind: 'object', entries, span }
  }
  while (!cursor.done) {
    skipSpace(cursor)
    const keyParsed = parseString(cursor)
    if (isIssue(keyParsed)) {
      issues.push(keyParsed)
      return null
    }
    if (seen.has(keyParsed.value)) {
      issues.push(cursor.issue(`重复键「${keyParsed.value}」`, keyParsed.span))
    } else {
      seen.set(keyParsed.value, keyParsed.span)
    }
    skipSpace(cursor)
    if (cursor.peek() !== ':') {
      issues.push(cursor.issue('键后面缺少冒号'))
      return null
    }
    cursor.bump()
    const value = parseValue(cursor, issues)
    if (!value || issues.length > 0) {
      return null
    }
    entries.push({ key: keyParsed.value, keyRaw: keyParsed.raw, keySpan: keyParsed.span, value })
    skipSpace(cursor)
    if (cursor.peek() === ',') {
      cursor.bump()
      skipSpace(cursor)
      if (cursor.peek() === '}') {
        issues.push(cursor.issue('多余的逗号'))
        return null
      }
      continue
    }
    if (cursor.peek() === '}') {
      cursor.bump()
      cursor.depth -= 1
      cursor.nodes += 1
      if (issues.length > 0) {
        return null
      }
      return { kind: 'object', entries, span }
    }
    issues.push(cursor.issue('缺少逗号或右花括号'))
    return null
  }
  issues.push(cursor.issue('对象没有结束', span))
  return null
}

function parseArray(cursor: Cursor, issues: JsonIssue[]): JsonNode | null {
  const span = cursor.span()
  cursor.bump()
  cursor.depth += 1
  if (cursor.depth > DEVBOX_MAX_DEPTH) {
    issues.push(cursor.issue(`嵌套超过 ${DEVBOX_MAX_DEPTH} 层。请缩小输入。`, span))
    return null
  }
  const items: JsonNode[] = []
  skipSpace(cursor)
  if (cursor.peek() === ']') {
    cursor.bump()
    cursor.depth -= 1
    cursor.nodes += 1
    return { kind: 'array', items, span }
  }
  while (!cursor.done) {
    const value = parseValue(cursor, issues)
    if (!value || issues.length > 0) {
      return null
    }
    items.push(value)
    skipSpace(cursor)
    if (cursor.peek() === ',') {
      cursor.bump()
      skipSpace(cursor)
      if (cursor.peek() === ']') {
        issues.push(cursor.issue('多余的逗号'))
        return null
      }
      continue
    }
    if (cursor.peek() === ']') {
      cursor.bump()
      cursor.depth -= 1
      cursor.nodes += 1
      return { kind: 'array', items, span }
    }
    issues.push(cursor.issue('缺少逗号或右方括号'))
    return null
  }
  issues.push(cursor.issue('数组没有结束', span))
  return null
}

export type JsonHit = { path: string; start: number; end: number }

/** 在原文里找关键词，供高亮和上一个/下一个跳转。空关键词没有命中。 */
export function searchJsonHits(text: string, query: string): JsonHit[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const parsed = parseJson(text)
  const hits: JsonHit[] = []
  const lower = text.toLowerCase()
  let from = 0
  while (from < lower.length) {
    const at = lower.indexOf(needle, from)
    if (at < 0) break
    hits.push({ path: pathCovering(parsed.node, at), start: at, end: at + needle.length })
    from = at + needle.length
  }
  return hits
}

function pathCovering(node: JsonNode | null, index: number): string {
  if (!node) return '$'
  let bestPath = '$'
  let bestStart = -1
  const visit = (current: JsonNode, path: string): void => {
    if (current.span.index <= index && current.span.index >= bestStart) {
      bestStart = current.span.index
      bestPath = path || '$'
    }
    if (current.kind === 'object') {
      for (const entry of current.entries) {
        const child = `${path}${pathKey(entry.key)}`.replace(/^\./, '')
        if (entry.keySpan.index <= index && entry.keySpan.index >= bestStart) {
          bestStart = entry.keySpan.index
          bestPath = child
        }
        visit(entry.value, child)
      }
    }
    if (current.kind === 'array') {
      current.items.forEach((item, itemIndex) => visit(item, `${path}[${itemIndex}]`))
    }
  }
  visit(node, '')
  return bestPath
}

export function parseJson(text: string): ParseResult {
  const limited = limitMessage(text)
  if (limited) {
    return { node: null, issues: [{ message: limited, line: 1, column: 1, index: 0 }] }
  }
  const cursor = new Cursor(text)
  const issues: JsonIssue[] = []
  skipSpace(cursor)
  if (cursor.done) {
    return { node: null, issues: [cursor.issue('没有内容')] }
  }
  const node = parseValue(cursor, issues)
  skipSpace(cursor)
  if (issues.length === 0 && !cursor.done) {
    issues.push(cursor.issue('结尾还有多余内容'))
  }
  if (issues.length > 0) {
    return { node: null, issues }
  }
  return { node, issues }
}

function pathKey(key: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
    return `.${key}`
  }
  return `["${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`
}

export function formatJson(node: JsonNode, spaces: 2 | 4, keepEscapes = false): string {
  const gap = ' '.repeat(spaces)
  const write = (current: JsonNode, depth: number): string => {
    if (current.kind === 'object') {
      if (current.entries.length === 0) {
        return '{}'
      }
      const body = current.entries
        .map((entry) => `${gap.repeat(depth + 1)}${keepEscapes ? entry.keyRaw : JSON.stringify(entry.key)}: ${write(entry.value, depth + 1)}`)
        .join(',\n')
      return `{\n${body}\n${gap.repeat(depth)}}`
    }
    if (current.kind === 'array') {
      if (current.items.length === 0) {
        return '[]'
      }
      const body = current.items.map((item) => `${gap.repeat(depth + 1)}${write(item, depth + 1)}`).join(',\n')
      return `[\n${body}\n${gap.repeat(depth)}]`
    }
    if (current.kind === 'string') {
      return keepEscapes ? current.raw : JSON.stringify(current.value)
    }
    if (current.kind === 'number') {
      return current.literal
    }
    if (current.kind === 'boolean') {
      return current.value ? 'true' : 'false'
    }
    return 'null'
  }
  return write(node, 0)
}

export function minifyJson(node: JsonNode, keepEscapes = false): string {
  const write = (current: JsonNode): string => {
    if (current.kind === 'object') {
      return `{${current.entries.map((entry) => `${keepEscapes ? entry.keyRaw : JSON.stringify(entry.key)}:${write(entry.value)}`).join(',')}}`
    }
    if (current.kind === 'array') {
      return `[${current.items.map((item) => write(item)).join(',')}]`
    }
    if (current.kind === 'string') {
      return keepEscapes ? current.raw : JSON.stringify(current.value)
    }
    if (current.kind === 'number') {
      return current.literal
    }
    if (current.kind === 'boolean') {
      return current.value ? 'true' : 'false'
    }
    return 'null'
  }
  return write(node)
}

export type TreeRow = { path: string; label: string; depth: number; kind: JsonNode['kind'] }

export function flattenTree(node: JsonNode, query = ''): TreeRow[] {
  const rows: TreeRow[] = []
  const needle = query.trim().toLowerCase()
  const visit = (current: JsonNode, path: string, depth: number): void => {
    const label = describeNode(current)
    const matched = !needle || path.toLowerCase().includes(needle) || label.toLowerCase().includes(needle)
    if (matched) {
      rows.push({ path: path || '$', label, depth, kind: current.kind })
    }
    if (current.kind === 'object') {
      for (const entry of current.entries) {
        visit(entry.value, `${path}${pathKey(entry.key)}`.replace(/^\./, ''), depth + 1)
      }
    }
    if (current.kind === 'array') {
      current.items.forEach((item, index) => {
        visit(item, `${path}[${index}]`, depth + 1)
      })
    }
  }
  visit(node, '', 0)
  return rows
}

function describeNode(node: JsonNode): string {
  if (node.kind === 'string') return JSON.stringify(node.value)
  if (node.kind === 'number') return node.literal
  if (node.kind === 'boolean') return node.value ? 'true' : 'false'
  if (node.kind === 'null') return 'null'
  if (node.kind === 'array') return `数组 · ${node.items.length}`
  return `对象 · ${node.entries.length}`
}

export function valueAtPath(node: JsonNode, path: string): string | null {
  if (path === '' || path === '$') {
    return minifyJson(node)
  }
  return findPath(node, path)
}

function findPath(node: JsonNode, path: string): string | null {
  const segments = splitPath(path)
  let current: JsonNode = node
  for (const segment of segments) {
    if (segment.kind === 'key') {
      if (current.kind !== 'object') return null
      const entry = current.entries.find((item) => item.key === segment.key)
      if (!entry) return null
      current = entry.value
    } else {
      if (current.kind !== 'array') return null
      const item = current.items[segment.index]
      if (!item) return null
      current = item
    }
  }
  return minifyJson(current)
}

function splitPath(path: string): Array<{ kind: 'key'; key: string } | { kind: 'index'; index: number }> {
  const segments: Array<{ kind: 'key'; key: string } | { kind: 'index'; index: number }> = []
  let cursor = 0
  if (path.startsWith('.')) cursor = 1
  while (cursor < path.length) {
    if (path[cursor] === '.') cursor += 1
    if (path[cursor] === '[') {
      if (path[cursor + 1] === '"') {
        let key = ''
        cursor += 2
        while (cursor < path.length && path[cursor] !== '"') {
          if (path[cursor] === '\\') {
            key += path[cursor + 1] ?? ''
            cursor += 2
          } else {
            key += path[cursor]
            cursor += 1
          }
        }
        cursor += 2
        segments.push({ kind: 'key', key })
      } else {
        const match = /^\[(\d+)\]/.exec(path.slice(cursor))
        if (!match) break
        segments.push({ kind: 'index', index: Number(match[1]) })
        cursor += match[0].length
      }
      continue
    }
    const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(path.slice(cursor))
    if (!match) break
    segments.push({ kind: 'key', key: match[0] })
    cursor += match[0].length
  }
  return segments
}

function matchingEnd(text: string, start: number): number {
  const open = text[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (escaped) {
        escaped = false
        continue
      }
      if (char === '\\') {
        escaped = true
        continue
      }
      if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char === open) depth += 1
    if (char === close) {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

export function extractJsonCandidates(text: string): JsonCandidate[] {
  const found: JsonCandidate[] = []
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (escaped) {
        escaped = false
        continue
      }
      if (char === '\\') {
        escaped = true
        continue
      }
      if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char !== '{' && char !== '[') continue
    const end = matchingEnd(text, index)
    if (end < 0) continue
    const slice = text.slice(index, end + 1)
    const parsed = parseJson(slice)
    if (parsed.node && (parsed.node.kind === 'object' || parsed.node.kind === 'array')) {
      found.push({ start: index, end: end + 1, preview: slice.slice(0, 80) })
      index = end
    }
  }
  return found
}

export function analyzeJson(text: string): JsonAnalysis {
  const parsed = parseJson(text)
  let unwrapPreview: string | null = null
  if (parsed.node?.kind === 'string') {
    const inner = parseJson(parsed.node.value)
    if (inner.node && (inner.node.kind === 'object' || inner.node.kind === 'array') && inner.issues.length === 0) {
      unwrapPreview = formatJson(inner.node, 2)
    }
  }
  const candidates = parsed.node ? [] : extractJsonCandidates(text)
  return { tree: parsed.node, issues: parsed.issues, unwrapPreview, candidates }
}

export function confirmUnwrap(text: string): { ok: true; text: string } | { ok: false; message: string } {
  const parsed = parseJson(text)
  if (parsed.node?.kind !== 'string') {
    return { ok: false, message: '只有整段都是字符串时才能解一层转义' }
  }
  const inner = parseJson(parsed.node.value)
  if (!inner.node || (inner.node.kind !== 'object' && inner.node.kind !== 'array')) {
    return { ok: false, message: '这一层字符串里不是对象或数组' }
  }
  return { ok: true, text: parsed.node.value }
}

export function sortJson(node: JsonNode): JsonNode {
  if (node.kind === 'array') {
    return { ...node, items: node.items.map(sortJson) }
  }
  if (node.kind === 'object') {
    const entries = [...node.entries]
      .sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0))
      .map((entry) => ({ ...entry, value: sortJson(entry.value) }))
    return { ...node, entries }
  }
  return node
}

export function escapeJsonLayer(text: string): { ok: true; text: string } | { ok: false; message: string } {
  const parsed = parseJson(text)
  const issue = parsed.issues[0]
  if (!parsed.node) {
    return { ok: false, message: issue ? `第 ${issue.line} 行第 ${issue.column} 列 ${issue.message}` : '不是合法 JSON' }
  }
  return { ok: true, text: JSON.stringify(minifyJson(parsed.node)) }
}

export type JsonDocumentOptions = {
  keepEscapes: boolean
  query: string
  current: number
  collapsed: ReadonlySet<string>
}

type RenderCtx = JsonDocumentOptions & { hit: number }

/** 右栏按格式化 JSON 排版。路径只放在 title 里，折叠后给出条目数。 */
export function renderJsonDocument(node: JsonNode, options: JsonDocumentOptions): { html: string; hits: number } {
  const ctx: RenderCtx = { ...options, hit: 0 }
  return { html: renderValue(node, '$', 0, ctx, '', ''), hits: ctx.hit }
}

/** 搜索时展开包含命中的对象和数组，否则右侧高亮落在折叠里看不见。 */
export function openMatchedPaths(node: JsonNode, query: string, collapsed: Set<string>): void {
  const needle = query.trim().toLowerCase()
  if (!needle) return
  const visit = (current: JsonNode, path: string): boolean => {
    let found = textOf(current).toLowerCase().includes(needle)
    if (current.kind === 'object') {
      for (const entry of current.entries) {
        if (entry.keyRaw.toLowerCase().includes(needle) || entry.key.toLowerCase().includes(needle)) found = true
        if (visit(entry.value, childPath(path, entry.key))) found = true
      }
    }
    if (current.kind === 'array') {
      current.items.forEach((item, index) => {
        if (visit(item, `${path}[${index}]`)) found = true
      })
    }
    if (found) collapsed.delete(path)
    return found
  }
  visit(node, '$')
}

function textOf(node: JsonNode): string {
  if (node.kind === 'string') return `${node.value}\n${node.raw}`
  if (node.kind === 'number') return node.literal
  if (node.kind === 'boolean') return node.value ? 'true' : 'false'
  if (node.kind === 'null') return 'null'
  return ''
}

export function containerPaths(node: JsonNode): string[] {
  const paths: string[] = []
  const visit = (current: JsonNode, path: string): void => {
    if (current.kind !== 'object' && current.kind !== 'array') return
    paths.push(path)
    if (current.kind === 'object') {
      for (const entry of current.entries) visit(entry.value, childPath(path, entry.key))
    } else {
      current.items.forEach((item, index) => visit(item, `${path}[${index}]`))
    }
  }
  visit(node, '$')
  return paths
}

function renderValue(node: JsonNode, path: string, depth: number, ctx: RenderCtx, lead: string, trailing: string): string {
  if (node.kind === 'object' || node.kind === 'array') {
    const count = node.kind === 'object' ? node.entries.length : node.items.length
    const open = node.kind === 'object' ? '{' : '['
    const close = node.kind === 'object' ? '}' : ']'
    const folded = ctx.collapsed.has(path)
    const button = `<button type="button" class="fold" data-toggle="${escapeHtml(path)}" title="${folded ? '展开' : '折叠'}">${folded ? '⊕' : '⊖'}</button>`
    if (folded) {
      return row(depth, `${lead}${button}<span class="punct">${open}</span><span class="j-count">${count}</span><span class="punct">${close}</span>${trailing}`)
    }
    const lines = [row(depth, `${lead}${button}<span class="punct">${open}</span>`)]
    if (node.kind === 'object') {
      node.entries.forEach((entry, index) => {
        const child = childPath(path, entry.key)
        const keyText = ctx.keepEscapes ? entry.keyRaw : JSON.stringify(entry.key)
        const keyHtml = token('j-key', child, entry.key, entry.keySpan.index, entry.keySpan.index + entry.keyRaw.length, paintText(keyText, ctx))
        const comma = index < node.entries.length - 1 ? '<span class="punct">,</span>' : ''
        lines.push(renderValue(entry.value, child, depth + 1, ctx, `${keyHtml}<span class="punct">: </span>`, comma))
      })
    } else {
      node.items.forEach((item, index) => {
        const comma = index < node.items.length - 1 ? '<span class="punct">,</span>' : ''
        lines.push(renderValue(item, `${path}[${index}]`, depth + 1, ctx, '', comma))
      })
    }
    lines.push(row(depth, `<span class="punct">${close}</span>${trailing}`))
    return lines.join('')
  }
  return row(depth, `${lead}${scalar(node, path, ctx)}${trailing}`)
}

function scalar(node: JsonNode, path: string, ctx: RenderCtx): string {
  if (node.kind === 'string') {
    const text = ctx.keepEscapes ? node.raw : JSON.stringify(node.value)
    return token('j-string', path, node.value, node.span.index, node.span.index + node.raw.length, paintText(text, ctx))
  }
  if (node.kind === 'number') {
    return token('j-number', path, node.literal, node.span.index, node.span.index + node.literal.length, paintText(node.literal, ctx))
  }
  if (node.kind === 'boolean') {
    const text = node.value ? 'true' : 'false'
    return token('j-boolean', path, text, node.span.index, node.span.index + text.length, paintText(text, ctx))
  }
  if (node.kind === 'null') {
    return token('j-null', path, 'null', node.span.index, node.span.index + 4, paintText('null', ctx))
  }
  return ''
}

function token(role: string, path: string, copy: string, start: number, end: number, inner: string): string {
  return `<span class="tok ${role}" title="${escapeHtml(path)}" data-path="${escapeHtml(path)}" data-copy="${escapeHtml(copy)}" data-start="${start}" data-end="${end}">${inner}</span>`
}

function paintText(text: string, ctx: RenderCtx): string {
  const needle = ctx.query.trim()
  if (!needle) return escapeHtml(text)
  const lower = text.toLowerCase()
  const target = needle.toLowerCase()
  let html = ''
  let from = 0
  while (from < text.length) {
    const at = lower.indexOf(target, from)
    if (at < 0) {
      html += escapeHtml(text.slice(from))
      break
    }
    const current = ctx.hit === ctx.current ? ' class="current"' : ''
    ctx.hit += 1
    html += `${escapeHtml(text.slice(from, at))}<mark${current}>${escapeHtml(text.slice(at, at + target.length))}</mark>`
    from = at + target.length
  }
  return html
}

function row(depth: number, inner: string): string {
  return `<div class="jrow" style="padding-left:${depth * 16}px">${inner}</div>`
}

function childPath(path: string, key: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return `${path}.${key}`
  return `${path}["${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)
}
