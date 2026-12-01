/**
 * 富文本备忘录存成编辑器的 JSON 文档，不存 HTML。
 * 读写、恢复备份都只经过 sanitizeRichDoc：节点、标记、属性一律按白名单重建，其余丢弃。
 */
export type RichMark = { type: string; attrs?: Record<string, unknown> }
export type RichNode = {
  type: string
  attrs?: Record<string, unknown>
  content?: RichNode[]
  marks?: RichMark[]
  text?: string
}

export const TEXT_COLORS = {
  red: '#c0392b',
  orange: '#b45309',
  green: '#2e7d32',
  blue: '#1f5fa8'
} as const

export const HIGHLIGHT_COLORS = {
  yellow: '#fff1a8',
  green: '#d6f5dc',
  blue: '#dbe9fb',
  pink: '#fde0e4'
} as const

export type TextColorKey = keyof typeof TEXT_COLORS
export type HighlightColorKey = keyof typeof HIGHLIGHT_COLORS

/** 单张图片压缩后的上限。图片以 base64 写进备忘录文件和云备份。 */
export const IMAGE_MAX_BYTES = 1024 * 1024
/** 一条备忘录序列化后的上限，约能放 4 张满额图片。 */
export const RICH_DOC_MAX_CHARS = 6 * 1024 * 1024
const MAX_DEPTH = 24
const MAX_NODES = 40000

const IMAGE_SRC = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/

const BLOCKS = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'image'
])
const INLINE = new Set(['text', 'hardBreak'])

const CHILDREN: Record<string, Set<string>> = {
  doc: BLOCKS,
  paragraph: INLINE,
  heading: INLINE,
  bulletList: new Set(['listItem']),
  orderedList: new Set(['listItem']),
  taskList: new Set(['taskItem']),
  listItem: BLOCKS,
  taskItem: BLOCKS,
  blockquote: BLOCKS,
  codeBlock: new Set(['text'])
}

/** 列表项、引用这类容器里第一个子节点必须是段落，否则编辑器会拒绝整篇文档。 */
const NEEDS_LEADING_PARAGRAPH = new Set(['listItem', 'taskItem'])

export function isSafeLinkHref(href: unknown): href is string {
  if (typeof href !== 'string' || href.length === 0 || href.length > 2048) {
    return false
  }
  let url: URL
  try {
    url = new URL(href.trim())
  } catch {
    return false
  }
  return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:'
}

export function imageDataBytes(src: string): number {
  const comma = src.indexOf(',')
  const payload = comma >= 0 ? src.slice(comma + 1) : src
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  return Math.floor((payload.length * 3) / 4) - padding
}

export function isSafeImageSrc(src: unknown): src is string {
  return typeof src === 'string' && IMAGE_SRC.test(src) && imageDataBytes(src) <= IMAGE_MAX_BYTES
}

function isColorKey<T extends object>(table: T, value: unknown): value is keyof T {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(table, value)
}

function cleanString(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null
}

function sanitizeMarks(value: unknown, inCode: boolean): RichMark[] {
  if (inCode || !Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const marks: RichMark[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const mark = raw as { type?: unknown; attrs?: Record<string, unknown> }
    const type = typeof mark.type === 'string' ? mark.type : ''
    if (seen.has(type)) continue
    let clean: RichMark | null = null
    switch (type) {
      case 'bold':
      case 'italic':
      case 'underline':
      case 'strike':
      case 'code':
        clean = { type }
        break
      case 'link': {
        const href = mark.attrs?.href
        if (isSafeLinkHref(href)) {
          clean = { type, attrs: { href: href.trim() } }
        }
        break
      }
      case 'noteColor': {
        const color = mark.attrs?.color
        if (isColorKey(TEXT_COLORS, color)) {
          clean = { type, attrs: { color } }
        }
        break
      }
      case 'noteHighlight': {
        const color = mark.attrs?.color
        if (isColorKey(HIGHLIGHT_COLORS, color)) {
          clean = { type, attrs: { color } }
        }
        break
      }
    }
    if (clean) {
      seen.add(type)
      marks.push(clean)
    }
  }
  return marks
}

type Budget = { nodes: number }

function sanitizeNode(raw: unknown, parent: string, depth: number, budget: Budget): RichNode | null {
  if (!raw || typeof raw !== 'object' || depth > MAX_DEPTH) {
    return null
  }
  budget.nodes += 1
  if (budget.nodes > MAX_NODES) {
    throw new Error('备忘录内容过多')
  }
  const node = raw as RichNode
  const type = typeof node.type === 'string' ? node.type : ''
  if (!CHILDREN[parent]?.has(type)) {
    return null
  }
  switch (type) {
    case 'text': {
      if (typeof node.text !== 'string' || node.text.length === 0) return null
      const marks = sanitizeMarks(node.marks, parent === 'codeBlock')
      return marks.length > 0 ? { type, text: node.text, marks } : { type, text: node.text }
    }
    case 'hardBreak':
    case 'horizontalRule':
      return { type }
    case 'image': {
      const src = node.attrs?.src
      if (!isSafeImageSrc(src)) return null
      return { type, attrs: { src, alt: cleanString(node.attrs?.alt, 200), title: cleanString(node.attrs?.title, 200) } }
    }
  }
  const content = sanitizeChildren(node.content, type, depth, budget)
  switch (type) {
    case 'paragraph':
      return content.length > 0 ? { type, content } : { type }
    case 'heading': {
      const level = node.attrs?.level === 1 ? 1 : 2
      return content.length > 0 ? { type, attrs: { level }, content } : { type, attrs: { level } }
    }
    case 'codeBlock': {
      const language = typeof node.attrs?.language === 'string' && /^[a-z0-9+#-]{1,20}$/i.test(node.attrs.language) ? node.attrs.language : null
      return content.length > 0 ? { type, attrs: { language }, content } : { type, attrs: { language } }
    }
    case 'bulletList':
    case 'taskList':
      return content.length > 0 ? { type, content } : null
    case 'orderedList': {
      const start = Number.isInteger(node.attrs?.start) ? Math.min(Math.max(node.attrs?.start as number, 1), 100000) : 1
      return content.length > 0 ? { type, attrs: { start }, content } : null
    }
    case 'listItem':
    case 'blockquote':
      return { type, content: withLeadingParagraph(type, content) }
    case 'taskItem':
      return { type, attrs: { checked: node.attrs?.checked === true }, content: withLeadingParagraph(type, content) }
  }
  return null
}

function withLeadingParagraph(type: string, content: RichNode[]): RichNode[] {
  if (content.length === 0) {
    return [{ type: 'paragraph' }]
  }
  if (NEEDS_LEADING_PARAGRAPH.has(type) && content[0]?.type !== 'paragraph') {
    return [{ type: 'paragraph' }, ...content]
  }
  return content
}

function sanitizeChildren(value: unknown, parent: string, depth: number, budget: Budget): RichNode[] {
  if (!Array.isArray(value)) {
    return []
  }
  const out: RichNode[] = []
  for (const child of value) {
    const clean = sanitizeNode(child, parent, depth + 1, budget)
    if (clean) out.push(clean)
  }
  return out
}

/** 返回只含白名单内容的新文档。输入不是文档时抛错。 */
export function sanitizeRichDoc(value: unknown): RichNode {
  if (!value || typeof value !== 'object' || (value as RichNode).type !== 'doc') {
    throw new Error('备忘录格式无效')
  }
  const content = sanitizeChildren((value as RichNode).content, 'doc', 0, { nodes: 0 })
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] }
}

function inlineText(node: RichNode): string {
  return (node.content ?? []).map((child) => (child.type === 'hardBreak' ? '\n' : (child.text ?? ''))).join('')
}

function collectLines(node: RichNode, lines: string[]): void {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
    case 'codeBlock':
      lines.push(inlineText(node))
      return
    case 'horizontalRule':
      lines.push('———')
      return
    case 'image':
      lines.push('[图片]')
      return
    case 'taskItem': {
      const start = lines.length
      for (const child of node.content ?? []) collectLines(child, lines)
      lines[start] = `${node.attrs?.checked === true ? '☑' : '☐'} ${lines[start] ?? ''}`
      return
    }
  }
  for (const child of node.content ?? []) collectLines(child, lines)
}

/** 列表预览、搜索和旧版本兼容用的纯文本。旧纯文本转成的文档能原样转回。 */
export function richDocToText(doc: RichNode): string {
  const lines: string[] = []
  for (const child of doc.content ?? []) collectLines(child, lines)
  return lines.join('\n')
}

/** 旧的纯文本正文按行转成段落，空行保留为空段落。 */
export function textToRichDoc(text: string): RichNode {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  return {
    type: 'doc',
    content: lines.map((line) => (line.length > 0 ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' }))
  }
}

export function richDocSize(doc: RichNode): number {
  return JSON.stringify(doc).length
}
