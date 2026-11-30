import { describe, expect, it } from 'vitest'
import { filterNotes, normalizeNoteDraft, sortNotes, type NoteRecord } from '../src/shared/notes'

function note(partial: Partial<NoteRecord> & Pick<NoteRecord, 'id'>): NoteRecord {
  return {
    title: partial.title ?? partial.id,
    body: partial.body ?? '',
    pinned: partial.pinned ?? false,
    status: partial.status ?? 'todo',
    createdAt: partial.createdAt ?? 1,
    updatedAt: partial.updatedAt ?? 1,
    id: partial.id
  }
}

describe('notes', () => {
  it('pins first, then todos, then recently updated', () => {
    const notes = [
      note({ id: 'done', status: 'done', updatedAt: 50 }),
      note({ id: 'old', updatedAt: 10 }),
      note({ id: 'new', updatedAt: 40 }),
      note({ id: 'pinned-done', pinned: true, status: 'done', updatedAt: 5 }),
      note({ id: 'pinned-todo', pinned: true, status: 'todo', updatedAt: 1 })
    ]
    expect(sortNotes(notes).map((item) => item.id)).toEqual([
      'pinned-todo',
      'pinned-done',
      'new',
      'old',
      'done'
    ])
  })

  it('filters todo and done without dropping pins inside that status', () => {
    const notes = [
      note({ id: 'a', status: 'todo' }),
      note({ id: 'b', status: 'done', pinned: true, updatedAt: 2 }),
      note({ id: 'c', status: 'todo', pinned: true, updatedAt: 3 })
    ]
    expect(filterNotes(notes, 'todo').map((item) => item.id)).toEqual(['c', 'a'])
    expect(filterNotes(notes, 'done').map((item) => item.id)).toEqual(['b'])
    expect(filterNotes(notes, 'all')).toHaveLength(3)
  })

  it('requires a title and keeps an existing id', () => {
    expect(() => normalizeNoteDraft({ title: '  ' }, 9)).toThrow(/标题/)
    const existing = note({ id: 'keep', title: '旧', body: 'secret-body' })
    const next = normalizeNoteDraft({ title: '新标题', body: '正文' }, 20, existing)
    expect(next.title).toBe('新标题')
    expect(next.body).toBe('正文')
    expect(next.createdAt).toBe(existing.createdAt)
    expect(next.updatedAt).toBe(20)
    expect(next.status).toBe('todo')
  })
})
