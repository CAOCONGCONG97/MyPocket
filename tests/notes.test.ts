import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { filterNotes, normalizeNoteDraft, sortNotes, type NoteRecord } from '../src/shared/notes'

function note(partial: Partial<NoteRecord> & Pick<NoteRecord, 'id'>): NoteRecord {
  return {
    title: partial.title ?? partial.id,
    body: partial.body ?? '',
    groupId: partial.groupId ?? '',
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

  it('searches title and body and filters by shared group id', () => {
    const notes = [
      note({ id: 'work', title: '周报', body: '周五前', groupId: 'g-work' }),
      note({ id: 'home', title: '买菜', body: '番茄', groupId: '' })
    ]
    expect(filterNotes(notes, 'all', '番茄').map((item) => item.id)).toEqual(['home'])
    expect(filterNotes(notes, 'all', '', 'g-work').map((item) => item.id)).toEqual(['work'])
    expect(filterNotes(notes, 'all', '', '').map((item) => item.id)).toEqual(['home'])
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

describe('notes ui contracts', () => {
  it('uses custom group select and auto-unlocks vault groups when verification is off', () => {
    const notesUi = readFileSync(join(__dirname, '../src/renderer/notes/main.ts'), 'utf8')
    const notesCss = readFileSync(join(__dirname, '../src/renderer/notes/style.css'), 'utf8')
    const vault = readFileSync(join(__dirname, '../src/main/vault-window.ts'), 'utf8')
    expect(notesUi).toContain('pocketSelectHtml')
    expect(notesUi).toContain('note-group-host')
    expect(notesCss).toContain('.pocket-select-menu')
    expect(notesCss).not.toContain('appearance: auto')
    expect(vault).toMatch(/groupChoices[\s\S]*tryAutoUnlock/)
    expect(vault).toMatch(/vault:create-group[\s\S]*tryAutoUnlock/)
  })
})
