export type StackFrame = {
  className: string
  method: string
  location: string
  line: number | null
  raw: string
}

export type StackException = {
  type: string
  message: string
  frames: StackFrame[]
  omitted: number | null
  suppressed: StackException[]
  causedBy: StackException | null
}

export type StackBlock = {
  context: string[]
  root: StackException
  startLine: number
}

export type BusinessHit = { frame: StackFrame; layer: string }

const FRAME = /^\s*at\s+(.+)\((.*)\)\s*$/
const CAUSED = /^\s*Caused by:\s*(.+)$/
const SUPPRESSED = /^\s*Suppressed:\s*(.+)$/
const MORE = /^\s*\.\.\.\s+(\d+)\s+more\s*$/

function parseHead(text: string): { type: string; message: string } | null {
  const matched = /^([\w.$]+(?:Exception|Error|Throwable))(?::\s*(.*))?$/.exec(text.trim())
  if (!matched) return null
  return { type: matched[1] ?? 'Throwable', message: matched[2] ?? '' }
}

function parseFrame(raw: string): StackFrame | null {
  const matched = FRAME.exec(raw)
  if (!matched) return null
  const qualified = matched[1] ?? ''
  const location = matched[2] ?? ''
  const dot = qualified.lastIndexOf('.')
  const className = dot >= 0 ? qualified.slice(0, dot) : qualified
  const method = dot >= 0 ? qualified.slice(dot + 1) : ''
  const lineMatch = /:(\d+)$/.exec(location)
  return {
    className,
    method,
    location,
    line: lineMatch ? Number(lineMatch[1]) : null,
    raw: raw.trim()
  }
}

function readException(lines: string[], start: number, baseIndent: number): { node: StackException; next: number } | null {
  const head = parseHead(lines[start] ?? '')
  if (!head) return null
  const node: StackException = { ...head, frames: [], omitted: null, suppressed: [], causedBy: null }
  let index = start + 1
  while (index < lines.length) {
    const line = lines[index] ?? ''
    const indent = line.match(/^\s*/)?.[0].length ?? 0
    if (MORE.test(line)) {
      node.omitted = Number(MORE.exec(line)?.[1] ?? '0')
      index += 1
      continue
    }
    if (FRAME.test(line)) {
      const frame = parseFrame(line)
      if (frame) node.frames.push(frame)
      index += 1
      continue
    }
    if (SUPPRESSED.test(line) && indent >= baseIndent) {
      const childHead = (SUPPRESSED.exec(line)?.[1] ?? '').trim()
      const childLines = [childHead]
      let look = index + 1
      while (look < lines.length) {
        const next = lines[look] ?? ''
        const nextIndent = next.match(/^\s*/)?.[0].length ?? 0
        if (next.trim() && nextIndent <= indent) break
        childLines.push(next)
        look += 1
      }
      const child = readException(childLines, 0, indent + 1)
      if (child) node.suppressed.push(child.node)
      index = look
      continue
    }
    if (CAUSED.test(line) && indent <= baseIndent + 1) {
      const childHead = (CAUSED.exec(line)?.[1] ?? '').trim()
      const child = readException([childHead, ...lines.slice(index + 1)], 0, indent)
      if (child) {
        node.causedBy = child.node
        index += child.next
      }
      break
    }
    if (parseHead(line.trim()) && indent <= baseIndent) break
    if (line.trim() && indent < baseIndent) break
    if (!line.trim()) break
    index += 1
  }
  return { node, next: index - start }
}

export function parseJavaStack(text: string): StackBlock[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const blocks: StackBlock[] = []
  let context: string[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const head = parseHead((lines[index] ?? '').trim())
    if (!head) {
      if ((lines[index] ?? '').trim()) context.push((lines[index] ?? '').trim())
      if (context.length > 4) context = context.slice(-4)
      continue
    }
    const parsed = readException(lines, index, (lines[index] ?? '').match(/^\s*/)?.[0].length ?? 0)
    if (!parsed) continue
    blocks.push({ context: [...context], root: parsed.node, startLine: index + 1 })
    context = []
    index += parsed.next - 1
  }
  return blocks
}

export function matchesPackage(className: string, prefix: string): boolean {
  const trimmed = prefix.trim()
  if (!trimmed) return false
  return className === trimmed || className.startsWith(`${trimmed}.`)
}

export function locateBusinessFrame(root: StackException, prefixes: string[]): BusinessHit | null {
  const chain: Array<{ layer: string; node: StackException }> = []
  let current: StackException | null = root
  let depth = 0
  while (current) {
    chain.push({ layer: depth === 0 ? '最外层' : `Caused by 第 ${depth} 层`, node: current })
    current = current.causedBy
    depth += 1
  }
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const item = chain[index]
    if (!item) continue
    const frame = item.node.frames.find((candidate) => prefixes.some((prefix) => matchesPackage(candidate.className, prefix)))
    if (frame) return { frame, layer: item.layer }
  }
  return null
}

export function stackSummary(block: StackBlock, hit: BusinessHit | null): string {
  const deepest = deepestCause(block.root)
  const lines = [`最外层：${block.root.type}${block.root.message ? `: ${block.root.message}` : ''}`, `最深主因：${deepest.type}${deepest.message ? `: ${deepest.message}` : ''}`]
  if (hit) {
    const line = hit.frame.line === null ? hit.frame.location : hit.frame.location
    lines.push(`业务帧（${hit.layer}）：${hit.frame.className}.${hit.frame.method} (${line})`)
  } else {
    lines.push('业务帧：没有匹配到已配置的包前缀')
  }
  return lines.join('\n')
}

function deepestCause(node: StackException): StackException {
  let current = node
  while (current.causedBy) current = current.causedBy
  return current
}

export function frameCopy(frame: StackFrame): string {
  return `${frame.className}.${frame.method}(${frame.location})`
}
