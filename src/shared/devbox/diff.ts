import { limitMessage } from './limits'
import { type JsonNode, parseJson } from './json-view'

export type DiffKind = 'add' | 'remove' | 'modify' | 'type' | 'equal'

export type StructuredChange = {
  path: string
  kind: Exclude<DiffKind, 'equal'>
  oldValue: string
  newValue: string
  oldType: string
  newType: string
}

export type TextRow = {
  kind: 'equal' | 'add' | 'remove' | 'change'
  left: string
  right: string
  leftLine: number | null
  rightLine: number | null
  leftMark: Array<[number, number]>
  rightMark: Array<[number, number]>
}

export type DiffOutcome =
  | { ok: true; mode: 'text'; rows: TextRow[]; changes: number }
  | { ok: true; mode: 'json' | 'yaml' | 'properties'; changes: StructuredChange[]; appliedRules: string[]; hits: number }
  | { ok: false; side: 'left' | 'right' | 'both'; message: string }

function nodeType(node: JsonNode): string {
  return node.kind
}

function nodeText(node: JsonNode): string {
  if (node.kind === 'string') return JSON.stringify(node.value)
  if (node.kind === 'number') return node.literal
  if (node.kind === 'boolean') return node.value ? 'true' : 'false'
  if (node.kind === 'null') return 'null'
  if (node.kind === 'array') return `数组(${node.items.length})`
  return `对象(${node.entries.length})`
}

export function normalizeDecimal(literal: string): string {
  let text = literal.trim()
  let sign = ''
  if (text.startsWith('-')) {
    sign = '-'
    text = text.slice(1)
  } else if (text.startsWith('+')) {
    text = text.slice(1)
  }
  const matched = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text)
  if (!matched) return literal
  const digits = `${matched[1] ?? ''}${matched[2] ?? ''}` || '0'
  const fractionLength = (matched[2] ?? '').length
  const exponent = Number(matched[3] ?? '0') - fractionLength
  let zeros = digits.replace(/^0+/, '')
  if (!zeros) zeros = '0'
  if (exponent >= 0) {
    const body = zeros + '0'.repeat(exponent)
    return sign === '-' && body !== '0' ? `-${body}` : body
  }
  const point = zeros.length + exponent
  if (point > 0) {
    const body = `${zeros.slice(0, point)}.${zeros.slice(point)}`.replace(/\.?0+$/, '').replace(/\.$/, '')
    return sign === '-' ? `-${body}` : body
  }
  const body = `0.${'0'.repeat(-point)}${zeros}`.replace(/0+$/, '')
  return sign === '-' ? `-${body}` : body
}

function numbersEqual(left: string, right: string): boolean {
  return normalizeDecimal(left) === normalizeDecimal(right)
}

function splitSegments(path: string): string[] {
  const segments: string[] = []
  const pattern = /\["(?:\\.|[^"\\])*"\]|\[\*\]|\[\d+\]|[^.[\]]+/g
  let matched = pattern.exec(path)
  while (matched) {
    segments.push(matched[0])
    matched = pattern.exec(path)
  }
  return segments
}

export function pathMatches(path: string, rule: string): boolean {
  const left = splitSegments(path)
  const right = splitSegments(rule)
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (right[index] === '[*]') {
      if (!/^\[\d+\]$/.test(left[index] ?? '')) return false
      continue
    }
    if (left[index] !== right[index]) return false
  }
  return true
}

function ignored(path: string, rules: string[]): boolean {
  return rules.some((rule) => rule && pathMatches(path, rule))
}

function compareNodes(
  left: JsonNode | undefined,
  right: JsonNode | undefined,
  path: string,
  rules: string[],
  changes: StructuredChange[],
  hits: { count: number }
): void {
  if (ignored(path, rules)) {
    hits.count += 1
    return
  }
  if (!left && !right) return
  if (!left && right) {
    changes.push({ path, kind: 'add', oldValue: '', newValue: nodeText(right), oldType: '缺失', newType: nodeType(right) })
    return
  }
  if (left && !right) {
    changes.push({ path, kind: 'remove', oldValue: nodeText(left), newValue: '', oldType: nodeType(left), newType: '缺失' })
    return
  }
  if (!left || !right) return
  if (left.kind === 'number' && right.kind === 'number') {
    if (!numbersEqual(left.literal, right.literal)) {
      changes.push({
        path,
        kind: 'modify',
        oldValue: left.literal,
        newValue: right.literal,
        oldType: 'number',
        newType: 'number'
      })
    }
    return
  }
  if (left.kind !== right.kind) {
    changes.push({
      path,
      kind: 'type',
      oldValue: nodeText(left),
      newValue: nodeText(right),
      oldType: nodeType(left),
      newType: nodeType(right)
    })
    return
  }
  if (left.kind === 'string' && right.kind === 'string') {
    if (left.value !== right.value) {
      changes.push({ path, kind: 'modify', oldValue: nodeText(left), newValue: nodeText(right), oldType: 'string', newType: 'string' })
    }
    return
  }
  if (left.kind === 'boolean' && right.kind === 'boolean') {
    if (left.value !== right.value) {
      changes.push({ path, kind: 'modify', oldValue: nodeText(left), newValue: nodeText(right), oldType: 'boolean', newType: 'boolean' })
    }
    return
  }
  if (left.kind === 'null' && right.kind === 'null') return
  if (left.kind === 'array' && right.kind === 'array') {
    const length = Math.max(left.items.length, right.items.length)
    for (let index = 0; index < length; index += 1) {
      compareNodes(left.items[index], right.items[index], `${path}[${index}]`, rules, changes, hits)
    }
    return
  }
  if (left.kind === 'object' && right.kind === 'object') {
    const keys = [...new Set([...left.entries.map((entry) => entry.key), ...right.entries.map((entry) => entry.key)])]
    for (const key of keys) {
      const leftEntry = left.entries.find((entry) => entry.key === key)
      const rightEntry = right.entries.find((entry) => entry.key === key)
      const next = /[.[]/.test(key) ? `${path}["${key.replace(/"/g, '\\"')}"]` : `${path}${path ? '.' : ''}${key}`
      compareNodes(leftEntry?.value, rightEntry?.value, next, rules, changes, hits)
    }
  }
}

export function diffJson(leftText: string, rightText: string, ignoreRules: string[]): DiffOutcome {
  const leftLimit = limitMessage(leftText)
  const rightLimit = limitMessage(rightText)
  if (leftLimit || rightLimit) {
    return { ok: false, side: 'both', message: leftLimit ?? rightLimit ?? '' }
  }
  const left = parseJson(leftText)
  const right = parseJson(rightText)
  if (!left.node || !right.node) {
    const side = !left.node && !right.node ? 'both' : !left.node ? 'left' : 'right'
    const issue = left.issues[0] ?? right.issues[0]
    return {
      ok: false,
      side,
      message: `${side === 'left' ? '左侧' : side === 'right' ? '右侧' : '两侧'} JSON 无法解析${issue ? `：第 ${issue.line} 行第 ${issue.column} 列 ${issue.message}` : ''}`
    }
  }
  const changes: StructuredChange[] = []
  const hits = { count: 0 }
  compareNodes(left.node, right.node, '', rulesOf(ignoreRules), changes, hits)
  return { ok: true, mode: 'json', changes, appliedRules: rulesOf(ignoreRules), hits: hits.count }
}

function rulesOf(ignoreRules: string[]): string[] {
  return ignoreRules.map((rule) => rule.trim()).filter(Boolean)
}

function normalizeNewlines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
}

function squeezeSpace(line: string): string {
  return line.replace(/[ \t]+/g, '')
}

function myersDiff(left: string[], right: string[]): TextRow[] {
  const trace: Map<number, number>[] = []
  const max = left.length + right.length
  const scores = new Map<number, number>([[1, 0]])
  let found = -1
  for (let depth = 0; depth <= max; depth += 1) {
    trace.push(new Map(scores))
    for (let diagonal = -depth; diagonal <= depth; diagonal += 2) {
      const down = diagonal === -depth || (diagonal !== depth && (scores.get(diagonal - 1) ?? 0) < (scores.get(diagonal + 1) ?? 0))
      let x = down ? scores.get(diagonal + 1) ?? 0 : (scores.get(diagonal - 1) ?? 0) + 1
      let y = x - diagonal
      while (x < left.length && y < right.length && left[x] === right[y]) {
        x += 1
        y += 1
      }
      scores.set(diagonal, x)
      if (x >= left.length && y >= right.length) {
        found = depth
        break
      }
    }
    if (found >= 0) break
  }
  const rows: TextRow[] = []
  let x = left.length
  let y = right.length
  for (let depth = found; depth > 0; depth -= 1) {
    const current = trace[depth] ?? new Map<number, number>()
    const diagonal = x - y
    const down =
      diagonal === -depth || (diagonal !== depth && (current.get(diagonal - 1) ?? -1) < (current.get(diagonal + 1) ?? -1))
    const previous = down ? diagonal + 1 : diagonal - 1
    const previousX = current.get(previous) ?? 0
    const previousY = previousX - previous
    while (x > previousX && y > previousY) {
      rows.push(row('equal', left[x - 1] ?? '', right[y - 1] ?? '', x, y))
      x -= 1
      y -= 1
    }
    if (down) {
      rows.push(row('add', '', right[y - 1] ?? '', null, y))
      y -= 1
    } else {
      rows.push(row('remove', left[x - 1] ?? '', '', x, null))
      x -= 1
    }
  }
  while (x > 0 && y > 0) {
    rows.push(row('equal', left[x - 1] ?? '', right[y - 1] ?? '', x, y))
    x -= 1
    y -= 1
  }
  return rows.reverse()
}

function row(kind: TextRow['kind'], left: string, right: string, leftLine: number | null, rightLine: number | null): TextRow {
  return { kind, left, right, leftLine, rightLine, leftMark: [], rightMark: [] }
}

function markDiff(left: string, right: string): { leftMark: Array<[number, number]>; rightMark: Array<[number, number]> } {
  if (left.length > 2000 || right.length > 2000) {
    return { leftMark: left ? [[0, left.length]] : [], rightMark: right ? [[0, right.length]] : [] }
  }
  let start = 0
  while (start < left.length && start < right.length && left[start] === right[start]) start += 1
  let endLeft = left.length
  let endRight = right.length
  while (endLeft > start && endRight > start && left[endLeft - 1] === right[endRight - 1]) {
    endLeft -= 1
    endRight -= 1
  }
  return {
    leftMark: endLeft > start ? [[start, endLeft]] : [],
    rightMark: endRight > start ? [[start, endRight]] : []
  }
}

export function diffText(leftText: string, rightText: string, ignoreWhitespace: boolean): DiffOutcome {
  const leftLimit = limitMessage(leftText)
  const rightLimit = limitMessage(rightText)
  if (leftLimit || rightLimit) return { ok: false, side: 'both', message: leftLimit ?? rightLimit ?? '' }
  const leftRaw = normalizeNewlines(leftText)
  const rightRaw = normalizeNewlines(rightText)
  const leftCompared = ignoreWhitespace ? leftRaw.map(squeezeSpace) : leftRaw
  const rightCompared = ignoreWhitespace ? rightRaw.map(squeezeSpace) : rightRaw
  const compared = myersDiff(leftCompared, rightCompared)
  const rows = compared.map((item) => {
    const next = { ...item, left: item.leftLine ? leftRaw[item.leftLine - 1] ?? '' : item.left, right: item.rightLine ? rightRaw[item.rightLine - 1] ?? '' : item.right }
    return next
  })
  const paired: TextRow[] = []
  for (let index = 0; index < rows.length; index += 1) {
    const current = rows[index]
    const upcoming = rows[index + 1]
    if (current?.kind === 'remove' && upcoming?.kind === 'add') {
      const marks = markDiff(current.left, upcoming.right)
      paired.push({ ...current, kind: 'change', right: upcoming.right, rightLine: upcoming.rightLine, ...marks })
      index += 1
      continue
    }
    paired.push(current ?? row('equal', '', '', null, null))
  }
  return { ok: true, mode: 'text', rows: paired, changes: paired.filter((item) => item.kind !== 'equal').length }
}

export function diffSummary(changes: StructuredChange[]): string {
  return changes
    .map((change) => `${labelOf(change.kind)} ${change.path || '$'} 旧=${change.oldValue || '∅'} 新=${change.newValue || '∅'} (${change.oldType} → ${change.newType})`)
    .join('\n')
}

function labelOf(kind: StructuredChange['kind']): string {
  if (kind === 'add') return '新增'
  if (kind === 'remove') return '删除'
  if (kind === 'type') return '类型变化'
  return '修改'
}
