import './style.css'
import type { NoteFilter, NoteRecord } from '../../shared/notes'

type UiState = {
  filter: NoteFilter
  notes: NoteRecord[]
  loadError: string | null
  editingId: string | null
}

const root = document.getElementById('app') as HTMLElement
const state: UiState = {
  filter: 'todo',
  notes: [],
  loadError: null,
  editingId: null
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function renderCard(note: NoteRecord): string {
  const done = note.status === 'done'
  return `
    <article class="card${note.pinned ? ' pinned' : ''}${done ? ' done' : ''}">
      <div class="title-line">
        <div class="title">${escapeHtml(note.title)}</div>
        ${note.pinned ? '<span class="pin">置顶</span>' : ''}
      </div>
      ${note.body ? `<p class="body">${escapeHtml(note.body)}</p>` : ''}
      <div class="row-actions">
        <button type="button" data-action="pin" data-id="${note.id}">${note.pinned ? '取消置顶' : '置顶'}</button>
        <button type="button" data-action="status" data-id="${note.id}">${done ? '恢复待办' : '标为完成'}</button>
        <button type="button" data-action="edit" data-id="${note.id}">编辑</button>
        <button type="button" class="danger" data-action="delete" data-id="${note.id}">删除</button>
      </div>
    </article>
  `
}

function render(): void {
  const filters: Array<{ id: NoteFilter; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'todo', label: '待办' },
    { id: 'done', label: '已完成' }
  ]
  root.innerHTML = `
    <header>
      <div>
        <h1>备忘录</h1>
        <p class="sub">只存在本机 · 不同步 · ${state.notes.length} 条</p>
      </div>
      <div class="toolbar">
        <button type="button" class="primary" id="add-note">新建</button>
      </div>
    </header>
    <div class="filters">
      ${filters
        .map(
          (item) =>
            `<button type="button" class="chip${state.filter === item.id ? ' active' : ''}" data-filter="${item.id}">${item.label}</button>`
        )
        .join('')}
    </div>
    ${state.loadError ? `<p class="error" style="padding:12px 18px 0">${escapeHtml(state.loadError)}</p>` : ''}
    <main>
      ${
        state.notes.length === 0
          ? '<div class="empty">这里还没有备忘录。</div>'
          : `<div class="list">${state.notes.map((note) => renderCard(note)).join('')}</div>`
      }
    </main>
    <dialog id="editor">
      <form class="dialog-body" id="editor-form">
        <h2 id="editor-title">新建</h2>
        <div class="field">
          <label for="note-title">标题</label>
          <input id="note-title" type="text" maxlength="200" required />
        </div>
        <div class="field">
          <label for="note-body">正文</label>
          <textarea id="note-body" maxlength="20000"></textarea>
        </div>
        <p class="error" id="editor-error"></p>
        <div class="dialog-actions">
          <button type="button" id="editor-cancel">取消</button>
          <button type="submit" class="primary">保存</button>
        </div>
      </form>
    </dialog>
  `
  document.querySelectorAll('button[data-filter]').forEach((node) => {
    node.addEventListener('click', () => {
      const filter = (node as HTMLButtonElement).dataset.filter
      state.filter = filter === 'done' || filter === 'all' ? filter : 'todo'
      void refresh()
    })
  })
  document.getElementById('add-note')?.addEventListener('click', () => openEditor(null))
  document.getElementById('editor-cancel')?.addEventListener('click', closeEditor)
  document.getElementById('editor-form')?.addEventListener('submit', (event) => {
    event.preventDefault()
    void saveEditor()
  })
  document.querySelectorAll('button[data-action]').forEach((node) => {
    node.addEventListener('click', () => {
      const button = node as HTMLButtonElement
      const id = button.dataset.id ?? ''
      const action = button.dataset.action
      if (action === 'pin') {
        const note = state.notes.find((item) => item.id === id)
        void window.notes.setPinned(id, !(note?.pinned ?? false)).then(() => refresh())
        return
      }
      if (action === 'status') {
        const note = state.notes.find((item) => item.id === id)
        void window.notes.setStatus(id, note?.status === 'done' ? 'todo' : 'done').then(() => refresh())
        return
      }
      if (action === 'edit') {
        openEditor(id)
        return
      }
      if (action === 'delete') {
        void removeNote(id)
      }
    })
  })
}

function applyList(result: { notes: NoteRecord[]; loadError: string | null }): void {
  state.notes = result.notes
  state.loadError = result.loadError
  render()
}

async function refresh(): Promise<void> {
  applyList(await window.notes.list(state.filter))
}

function openEditor(id: string | null): void {
  state.editingId = id
  const note = id ? state.notes.find((item) => item.id === id) : undefined
  const title = document.getElementById('editor-title')
  if (title) {
    title.textContent = note ? '编辑' : '新建'
  }
  ;(document.getElementById('note-title') as HTMLInputElement).value = note?.title ?? ''
  ;(document.getElementById('note-body') as HTMLTextAreaElement).value = note?.body ?? ''
  const error = document.getElementById('editor-error')
  if (error) {
    error.textContent = ''
  }
  ;(document.getElementById('editor') as HTMLDialogElement).showModal()
}

function closeEditor(): void {
  ;(document.getElementById('editor') as HTMLDialogElement | null)?.close()
  state.editingId = null
}

async function saveEditor(): Promise<void> {
  const error = document.getElementById('editor-error')
  try {
    const result = await window.notes.save({
      id: state.editingId ?? undefined,
      title: (document.getElementById('note-title') as HTMLInputElement).value,
      body: (document.getElementById('note-body') as HTMLTextAreaElement).value
    })
    closeEditor()
    state.loadError = result.loadError
    await refresh()
  } catch (caught) {
    if (error) {
      error.textContent = caught instanceof Error ? caught.message : '保存失败'
    }
  }
}

async function removeNote(id: string): Promise<void> {
  const result = await window.notes.remove(id)
  if (result.cancelled) {
    return
  }
  state.loadError = result.loadError
  await refresh()
}

void refresh()
