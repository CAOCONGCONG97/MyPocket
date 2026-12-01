import { richDocSize, richDocToText, sanitizeRichDoc, RICH_DOC_MAX_CHARS, type RichNode } from './rich-note'

export type NoteStatus = 'todo' | 'done'

export type NoteRecord = {
  id: string
  title: string
  /** 纯文本正文。富文本备忘录里是 doc 转出的摘要，用于列表预览、搜索和旧版本读取。 */
  body: string
  /** 富文本文档。旧备忘录和旧备份没有这一项，只按 body 显示。 */
  doc?: RichNode
  /** 空字符串表示未分组。取值与密码工具箱分组 id 相同。 */
  groupId: string
  pinned: boolean
  status: NoteStatus
  createdAt: number
  updatedAt: number
}

export type NoteFilter = 'all' | NoteStatus

export type NoteInput = {
  id?: string
  title: string
  body?: string
  /** 有 doc 时忽略 body，正文纯文本由 doc 重新生成。 */
  doc?: unknown
  groupId?: string
  pinned?: boolean
  status?: NoteStatus
}

const TITLE_MAX = 200
const BODY_MAX = 100000

export function isNoteStatus(value: unknown): value is NoteStatus {
  return value === 'todo' || value === 'done'
}

export function readNoteRecord(value: unknown): NoteRecord {
  if (!value || typeof value !== 'object') {
    throw new Error('备忘录格式无效')
  }
  const note = value as Record<string, unknown>
  if (typeof note.id !== 'string' || note.id.length === 0 || typeof note.title !== 'string') {
    throw new Error('备忘录格式无效')
  }
  if (typeof note.body !== 'string' || !isNoteStatus(note.status)) {
    throw new Error('备忘录格式无效')
  }
  if (typeof note.createdAt !== 'number' || typeof note.updatedAt !== 'number') {
    throw new Error('备忘录格式无效')
  }
  const record: NoteRecord = {
    id: note.id,
    title: note.title,
    body: note.body,
    groupId: typeof note.groupId === 'string' ? note.groupId : '',
    pinned: note.pinned === true,
    status: note.status,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt
  }
  if (note.doc !== undefined) {
    try {
      const doc = sanitizeRichDoc(note.doc)
      record.doc = doc
      record.body = richDocToText(doc)
    } catch {
      // 文档坏了就退回纯文本正文，不让一条备忘录拖垮整个文件
    }
  }
  return record
}

/** 列表只带纯文本，富文本文档按需单独取，避免图片跟着每次刷新传来传去。 */
export function withoutDoc(note: NoteRecord): NoteRecord {
  const { doc: _doc, ...rest } = note
  return rest
}

function readDraftDoc(value: unknown): RichNode {
  const doc = sanitizeRichDoc(value)
  if (richDocSize(doc) > RICH_DOC_MAX_CHARS) {
    throw new Error('正文过长，图片太多或太大')
  }
  return doc
}

/** 置顶在前，待办先于已完成，同组里最近更新的在前。 */
export function sortNotes(notes: NoteRecord[]): NoteRecord[] {
  return notes.slice().sort((left, right) => {
    if (left.pinned !== right.pinned) {
      return left.pinned ? -1 : 1
    }
    if (left.status !== right.status) {
      return left.status === 'todo' ? -1 : 1
    }
    return right.updatedAt - left.updatedAt
  })
}

/** status 筛待办/已完成；query 搜标题和正文；groupFilter 为 all、空字符串（未分组）或分组 id。 */
export function filterNotes(
  notes: NoteRecord[],
  filter: NoteFilter,
  query = '',
  groupFilter = 'all'
): NoteRecord[] {
  const needle = query.trim().toLowerCase()
  const sorted = sortNotes(notes).filter((note) => {
    if (filter !== 'all' && note.status !== filter) {
      return false
    }
    if (groupFilter !== 'all' && (note.groupId || '') !== groupFilter) {
      return false
    }
    if (!needle) {
      return true
    }
    return `${note.title}\n${note.body}`.toLowerCase().includes(needle)
  })
  return sorted
}

export function normalizeNoteDraft(input: NoteInput, now: number, existing?: NoteRecord): NoteRecord {
  const title = input.title?.trim() ?? ''
  if (!title) {
    throw new Error('请填写标题')
  }
  if (title.length > TITLE_MAX) {
    throw new Error('标题过长')
  }
  const doc = input.doc !== undefined ? readDraftDoc(input.doc) : undefined
  const body = doc ? richDocToText(doc) : (input.body ?? '')
  if (body.length > BODY_MAX) {
    throw new Error('正文过长')
  }
  const status = input.status ?? existing?.status ?? 'todo'
  if (!isNoteStatus(status)) {
    throw new Error('状态无效')
  }
  const record: NoteRecord = {
    id: existing?.id ?? '',
    title,
    body,
    groupId: input.groupId?.trim() ?? existing?.groupId ?? '',
    pinned: input.pinned ?? existing?.pinned ?? false,
    status,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  }
  if (doc) {
    record.doc = doc
  }
  return record
}
