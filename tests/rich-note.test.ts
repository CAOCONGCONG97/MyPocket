import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openCloudBundle, sealCloudBundle, type PocketCloudBundle } from '../src/shared/cloud-backup'
import { normalizeNoteDraft, readNoteRecord, type NoteRecord } from '../src/shared/notes'
import {
  IMAGE_MAX_BYTES,
  isSafeLinkHref,
  richDocToText,
  sanitizeRichDoc,
  textToRichDoc,
  type RichNode
} from '../src/shared/rich-note'
import { NoteStore } from '../src/main/notes/note-store'

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const richDoc: RichNode = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '标题' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: '粗', marks: [{ type: 'bold' }] },
        { type: 'text', text: '链接', marks: [{ type: 'link', attrs: { href: 'https://example.com', target: '_blank' } }] },
        { type: 'text', text: '红', marks: [{ type: 'noteColor', attrs: { color: 'red' } }, { type: 'noteHighlight', attrs: { color: 'yellow' } }] }
      ]
    },
    {
      type: 'taskList',
      content: [
        { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '买菜' }] }] },
        { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '洗衣' }] }] }
      ]
    },
    { type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'const a = 1\nconst b = 2' }] },
    { type: 'horizontalRule' },
    { type: 'image', attrs: { src: png, alt: '图' } }
  ]
}

function note(partial: Partial<NoteRecord>): NoteRecord {
  return {
    id: 'n1',
    title: '标题',
    body: '',
    groupId: '',
    pinned: false,
    status: 'todo',
    createdAt: 1,
    updatedAt: 2,
    ...partial
  }
}

describe('rich note sanitizer', () => {
  it('keeps allowed formatting', () => {
    const clean = sanitizeRichDoc(richDoc)
    expect(clean.content?.map((node) => node.type)).toEqual(['heading', 'paragraph', 'taskList', 'codeBlock', 'horizontalRule', 'image'])
    const link = clean.content?.[1]?.content?.[1]?.marks?.[0]
    expect(link).toEqual({ type: 'link', attrs: { href: 'https://example.com' } })
    expect(clean.content?.[1]?.content?.[2]?.marks).toEqual([
      { type: 'noteColor', attrs: { color: 'red' } },
      { type: 'noteHighlight', attrs: { color: 'yellow' } }
    ])
  })

  it('drops scripts, iframes, event attributes and unsafe links', () => {
    const clean = sanitizeRichDoc({
      type: 'doc',
      content: [
        { type: 'script', content: [{ type: 'text', text: 'alert(1)' }] },
        { type: 'iframe', attrs: { src: 'https://evil.example' } },
        {
          type: 'paragraph',
          attrs: { onclick: 'alert(1)', style: 'color:red' },
          content: [
            { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
            { type: 'text', text: 'y', marks: [{ type: 'link', attrs: { href: ' JAVASCRIPT:alert(1)' } }] },
            { type: 'text', text: 'z', marks: [{ type: 'noteColor', attrs: { color: 'url(javascript:1)' } }, { type: 'onmouseover' }] }
          ]
        },
        { type: 'image', attrs: { src: 'https://tracker.example/pixel.png', onerror: 'alert(1)' } },
        { type: 'image', attrs: { src: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' } }
      ]
    })
    expect(clean).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }, { type: 'text', text: 'y' }, { type: 'text', text: 'z' }] }]
    })
    expect(JSON.stringify(clean)).not.toMatch(/javascript|onclick|onerror|iframe|script|style/i)
  })

  it('accepts only http, https and mailto links', () => {
    expect(isSafeLinkHref('https://a.example/x?y=1')).toBe(true)
    expect(isSafeLinkHref('mailto:a@b.example')).toBe(true)
    expect(isSafeLinkHref('javascript:alert(1)')).toBe(false)
    expect(isSafeLinkHref('file:///C:/Windows')).toBe(false)
    expect(isSafeLinkHref('data:text/html,hi')).toBe(false)
    expect(isSafeLinkHref('/relative')).toBe(false)
  })

  it('rejects images over the size limit', () => {
    const big = `data:image/jpeg;base64,${'A'.repeat(Math.ceil((IMAGE_MAX_BYTES + 10) / 3) * 4)}`
    const clean = sanitizeRichDoc({ type: 'doc', content: [{ type: 'image', attrs: { src: big } }] })
    expect(clean.content).toEqual([{ type: 'paragraph' }])
  })

  it('fixes list items that do not start with a paragraph', () => {
    const clean = sanitizeRichDoc({
      type: 'doc',
      content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'bulletList', content: [{ type: 'listItem' }] }] }] }]
    })
    expect(clean.content?.[0]?.content?.[0]?.content?.[0]).toEqual({ type: 'paragraph' })
  })

  it('throws for something that is not a document', () => {
    expect(() => sanitizeRichDoc('<p>hi</p>')).toThrow()
    expect(() => sanitizeRichDoc({ type: 'paragraph' })).toThrow()
  })
})

describe('plain text summary and legacy notes', () => {
  it('round-trips old plain text exactly', () => {
    const text = '第一行\n\n  缩进 和  多个空格\t制表\n最后一行'
    expect(richDocToText(textToRichDoc(text))).toBe(text)
    expect(richDocToText(textToRichDoc(''))).toBe('')
  })

  it('summarizes rich notes as plain text', () => {
    expect(richDocToText(sanitizeRichDoc(richDoc))).toBe('标题\n粗链接红\n☑ 买菜\n☐ 洗衣\nconst a = 1\nconst b = 2\n———\n[图片]')
  })

  it('reads old notes without a document unchanged', () => {
    const legacy = note({ body: '旧的纯文本\n第二行' })
    expect(readNoteRecord(legacy)).toEqual(legacy)
  })

  it('derives body from the document and ignores a stale body', () => {
    const record = readNoteRecord({ ...note({ body: '过期内容' }), doc: richDoc })
    expect(record.body.startsWith('标题\n粗链接红')).toBe(true)
    expect(record.doc?.type).toBe('doc')
  })

  it('falls back to the plain body when the document is broken', () => {
    const record = readNoteRecord({ ...note({ body: '还能看' }), doc: 'not a doc' })
    expect(record.body).toBe('还能看')
    expect(record.doc).toBeUndefined()
  })

  it('saves drafts with a cleaned document', () => {
    const saved = normalizeNoteDraft(
      { title: '新', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi', marks: [{ type: 'link', attrs: { href: 'javascript:1' } }] }] }] } },
      10
    )
    expect(saved.body).toBe('hi')
    expect(saved.doc).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] })
  })
})

describe('note store and backups', () => {
  it('lists summaries without documents and keeps them on disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mypocket-notes-'))
    const file = join(dir, 'notes.json')
    writeFileSync(file, JSON.stringify({ version: 1, notes: [note({ id: 'old', body: '旧笔记' })] }))
    const store = new NoteStore(file)
    const created = store.save({ title: '富文本', doc: richDoc })
    const listed = store.list('all').notes
    expect(listed.every((item) => item.doc === undefined)).toBe(true)
    expect(listed.find((item) => item.id === 'old')?.body).toBe('旧笔记')
    expect(store.get(created.id)?.doc?.content?.length).toBe(6)
    const reopened = new NoteStore(file)
    expect(reopened.get(created.id)?.doc).toEqual(sanitizeRichDoc(richDoc))
    expect(reopened.get('old')?.doc).toBeUndefined()
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(1)
  })

  it('backs up and restores rich notes, and restores old backups', () => {
    const rich = readNoteRecord({ ...note({ id: 'r' }), doc: richDoc })
    const bundle: PocketCloudBundle = {
      app: 'mypocket',
      format: 1,
      notes: [rich, note({ id: 'p', body: '纯文本' })],
      present: { settings: false, notes: true, authenticator: false, vault: false }
    }
    const opened = openCloudBundle(sealCloudBundle(bundle, 'pw'), 'pw')
    const dir = mkdtempSync(join(tmpdir(), 'mypocket-restore-'))
    const store = new NoteStore(join(dir, 'notes.json'))
    store.replaceNotes(opened.notes ?? [])
    expect(store.get('r')?.doc).toEqual(rich.doc)
    expect(store.get('p')?.body).toBe('纯文本')

    const oldBackup: PocketCloudBundle = { ...bundle, notes: [note({ id: 'legacy', body: '旧备份' })] }
    store.replaceNotes(openCloudBundle(sealCloudBundle(oldBackup, 'pw'), 'pw').notes ?? [])
    expect(store.get('legacy')).toMatchObject({ body: '旧备份' })
    expect(store.get('legacy')?.doc).toBeUndefined()
  })

  it('cleans unsafe content coming from a restored backup', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mypocket-evil-'))
    const store = new NoteStore(join(dir, 'notes.json'))
    store.replaceNotes([
      {
        ...note({ id: 'evil' }),
        doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] }
      }
    ])
    expect(JSON.stringify(store.get('evil'))).not.toContain('javascript')
  })
})
