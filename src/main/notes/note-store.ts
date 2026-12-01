import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  filterNotes,
  normalizeNoteDraft,
  readNoteRecord,
  withoutDoc,
  type NoteFilter,
  type NoteInput,
  type NoteRecord,
  type NoteStatus
} from '../../shared/notes'

type NotesFile = {
  version: 1
  notes: NoteRecord[]
}

/**
 * 本机备忘录。不加密，也不做云同步。
 * 读写失败只记动作，不把标题或正文打进日志。
 */
export class NoteStore {
  private notes: NoteRecord[] = []
  private loadError: string | null = null
  private readonly filePath: string

  constructor(filePath?: string) {
    if (filePath) {
      this.filePath = filePath
      const dir = dirname(filePath)
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true })
      }
    } else {
      const dir = join(app.getPath('userData'), 'notes')
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true })
      }
      this.filePath = join(dir, 'notes.json')
    }
    this.load()
  }

  list(filter: NoteFilter = 'all'): { notes: NoteRecord[]; loadError: string | null } {
    return {
      notes: this.loadError ? [] : filterNotes(this.notes, filter).map((note) => withoutDoc(note)),
      loadError: this.loadError
    }
  }

  save(input: NoteInput): NoteRecord {
    this.assertWritable()
    const now = Date.now()
    if (input.id) {
      const index = this.notes.findIndex((note) => note.id === input.id)
      if (index < 0) {
        throw new Error('备忘录不存在')
      }
      const updated = normalizeNoteDraft(input, now, this.notes[index])
      updated.id = this.notes[index].id
      this.notes[index] = updated
      this.persist()
      return updated
    }
    const created = normalizeNoteDraft(input, now)
    created.id = randomUUID()
    this.notes.push(created)
    this.persist()
    return created
  }

  setPinned(id: string, pinned: boolean): NoteRecord {
    return this.patch(id, { pinned })
  }

  setStatus(id: string, status: NoteStatus): NoteRecord {
    return this.patch(id, { status })
  }

  exportNotes(): NoteRecord[] {
    return this.notes.map((note) => ({ ...note }))
  }

  get(id: string): NoteRecord | null {
    const note = this.find(id)
    return note ? { ...note } : null
  }

  replaceNotes(notes: NoteRecord[]): void {
    this.notes = notes.map((note) => readNoteRecord(note))
    this.loadError = null
    this.persist()
  }

  remove(id: string): void {
    this.assertWritable()
    const before = this.notes.length
    this.notes = this.notes.filter((note) => note.id !== id)
    if (this.notes.length === before) {
      throw new Error('备忘录不存在')
    }
    this.persist()
  }

  find(id: string): NoteRecord | undefined {
    return this.notes.find((note) => note.id === id)
  }

  private patch(id: string, patch: Partial<Pick<NoteRecord, 'pinned' | 'status'>>): NoteRecord {
    this.assertWritable()
    const index = this.notes.findIndex((note) => note.id === id)
    if (index < 0) {
      throw new Error('备忘录不存在')
    }
    const current = this.notes[index]
    const updated: NoteRecord = {
      ...current,
      ...patch,
      updatedAt: Date.now()
    }
    this.notes[index] = updated
    this.persist()
    return updated
  }

  private assertWritable(): void {
    if (this.loadError) {
      throw new Error('备忘录文件无法读取，已停止写入以免覆盖')
    }
  }

  private load(): void {
    this.notes = []
    this.loadError = null
    if (!existsSync(this.filePath)) {
      return
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<NotesFile>
      if (parsed.version !== 1 || !Array.isArray(parsed.notes)) {
        throw new Error('备忘录文件版本不受支持')
      }
      this.notes = parsed.notes.map((item) => readNoteRecord(item))
    } catch (error) {
      this.notes = []
      this.loadError = error instanceof Error ? error.message : '备忘录读取失败'
      console.warn('[notes] load failed')
    }
  }

  private persist(): void {
    const file: NotesFile = { version: 1, notes: this.notes }
    writeFileSync(this.filePath, JSON.stringify(file), 'utf8')
  }
}
