import './style.css'
import '../shared/pocket.css'
import '../shared/embed.css'
import '../shared/toolbar.css'
import '../shared/tool-hero.css'
import { bindEmbedBar, toolHeroHtml } from '../shared/embed'
import { filterNotes, type NoteFilter, type NoteRecord } from '../../shared/notes'
import { textToRichDoc, type RichNode } from '../../shared/rich-note'
import { createRichEditor, toolbarHtml, type RichEditorHandle } from './rich-editor'

type GroupChoice = { id: string; name: string }

type UiState = {
  filter: NoteFilter
  query: string
  groupFilter: string
  notes: NoteRecord[]
  groups: GroupChoice[]
  vaultUnlocked: boolean
  loadError: string | null
  editingId: string | null
}

const root = document.getElementById('app') as HTMLElement
const state: UiState = {
  filter: 'todo',
  query: '',
  groupFilter: 'all',
  notes: [],
  groups: [],
  vaultUnlocked: false,
  loadError: null,
  editingId: null
}
let richEditor: RichEditorHandle | null = null
let pocketSelectDocBound = false

function destroyRichEditor(): void {
  richEditor?.destroy()
  richEditor = null
}

function closeAllPocketSelects(): void {
  document.querySelectorAll<HTMLElement>('.pocket-select-menu').forEach((node) => {
    node.hidden = true
  })
  document.querySelectorAll<HTMLElement>('.pocket-select-trigger').forEach((node) => {
    node.setAttribute('aria-expanded', 'false')
  })
}

function ensurePocketSelectDocClose(): void {
  if (pocketSelectDocBound) {
    return
  }
  pocketSelectDocBound = true
  document.addEventListener('click', (event) => {
    const target = event.target as Node | null
    if (target && (target as HTMLElement).closest?.('.pocket-select')) {
      return
    }
    closeAllPocketSelects()
  })
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function groupName(groupId: string): string {
  if (!groupId) {
    return '未分组'
  }
  return state.groups.find((group) => group.id === groupId)?.name ?? (state.vaultUnlocked ? '未分组' : '分组未解锁')
}

type SelectOption = { id: string; label: string }

function pocketSelectHtml(
  id: string,
  options: SelectOption[],
  selectedId: string,
  ariaLabel: string
): string {
  const selected = options.find((option) => option.id === selectedId) ?? options[0]
  const value = selected?.id ?? ''
  const label = selected?.label ?? '未分组'
  return `
    <div class="pocket-select" data-select-id="${escapeHtml(id)}">
      <input type="hidden" id="${escapeHtml(id)}" value="${escapeHtml(value)}" />
      <button type="button" class="pocket-select-trigger" id="${escapeHtml(id)}-trigger" aria-haspopup="listbox" aria-expanded="false" aria-label="${escapeHtml(ariaLabel)}">
        <span class="pocket-select-label">${escapeHtml(label)}</span>
      </button>
      <ul class="pocket-select-menu" id="${escapeHtml(id)}-menu" role="listbox" hidden>
        ${options
          .map(
            (option) =>
              `<li role="option"><button type="button" class="pocket-select-option${option.id === value ? ' is-active' : ''}" data-value="${escapeHtml(option.id)}">${escapeHtml(option.label)}</button></li>`
          )
          .join('')}
      </ul>
    </div>
  `
}

function bindPocketSelect(id: string, onChange?: (value: string) => void): void {
  const root = document.querySelector<HTMLElement>(`[data-select-id="${id}"]`)
  const hidden = document.getElementById(id) as HTMLInputElement | null
  const trigger = document.getElementById(`${id}-trigger`) as HTMLButtonElement | null
  const menu = document.getElementById(`${id}-menu`) as HTMLElement | null
  const label = trigger?.querySelector('.pocket-select-label')
  if (!root || !hidden || !trigger || !menu || !label) {
    return
  }

  ensurePocketSelectDocClose()

  trigger.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    const open = menu.hidden
    closeAllPocketSelects()
    if (open) {
      menu.hidden = false
      trigger.setAttribute('aria-expanded', 'true')
    }
  })

  menu.querySelectorAll<HTMLButtonElement>('.pocket-select-option').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const value = button.dataset.value ?? ''
      hidden.value = value
      label.textContent = button.textContent ?? '未分组'
      menu.querySelectorAll('.pocket-select-option').forEach((node) => node.classList.remove('is-active'))
      button.classList.add('is-active')
      closeAllPocketSelects()
      onChange?.(value)
    })
  })
}

function mountNoteGroupSelect(selectedId: string): void {
  const host = document.getElementById('note-group-host')
  if (!host) {
    return
  }
  const options = [{ id: '', label: '未分组' }, ...state.groups.map((group) => ({ id: group.id, label: group.name }))]
  const value = options.some((option) => option.id === selectedId) ? selectedId : ''
  host.innerHTML = pocketSelectHtml('note-group', options, value, '选择分组')
  bindPocketSelect('note-group')
}

function visibleNotes(): NoteRecord[] {
  return filterNotes(state.notes, state.filter, state.query, state.groupFilter)
}

function renderCard(note: NoteRecord): string {
  const done = note.status === 'done'
  return `
    <article class="card${note.pinned ? ' pinned' : ''}${done ? ' done' : ''}">
      <div class="title-line">
        <div class="title">${escapeHtml(note.title)}</div>
        <span class="pin">${escapeHtml(groupName(note.groupId))}${note.pinned ? ' · 置顶' : ''}</span>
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
  const searchFocused = document.activeElement?.id === 'note-search'
  const cursor = searchFocused ? (document.activeElement as HTMLInputElement).selectionStart : null
  const filters: Array<{ id: NoteFilter; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'todo', label: '待办' },
    { id: 'done', label: '已完成' }
  ]
  const groupOptions = [
    { id: 'all', label: '全部分组' },
    { id: '', label: '未分组' },
    ...state.groups.map((group) => ({ id: group.id, label: group.name }))
  ]
  const visible = visibleNotes()
  destroyRichEditor()
  root.innerHTML = `
    ${toolHeroHtml({
      kicker: '本地备忘',
      title: '备忘录',
      hint: `只存在本机 · 分组与密码箱共用 · ${visible.length} 条`,
      actionsHtml: '<button type="button" class="tool-back primary" id="add-note">新建</button>'
    })}
    <div class="filters">
      ${filters
        .map(
          (item) =>
            `<button type="button" class="chip${state.filter === item.id ? ' active' : ''}" data-filter="${item.id}">${item.label}</button>`
        )
        .join('')}
    </div>
    <div class="search-row">
      <input id="note-search" type="text" placeholder="搜索标题或正文" value="${escapeHtml(state.query)}" />
      ${pocketSelectHtml('group-filter', groupOptions, state.groupFilter, '筛选分组')}
    </div>
    ${
      state.vaultUnlocked
        ? ''
        : '<p class="sub lock-hint">密码箱未解锁时只能看未分组。若已在设置里关闭打开验证，重新打开备忘录后会自动带上分组。</p>'
    }
    ${state.loadError ? `<p class="error" style="padding:0 18px">${escapeHtml(state.loadError)}</p>` : ''}
    <main>
      ${
        visible.length === 0
          ? '<div class="empty">没有匹配的备忘录。</div>'
          : `<div class="list">${visible.map((note) => renderCard(note)).join('')}</div>`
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
          <span class="label-text" id="note-group-label">分组</span>
          <div id="note-group-host"></div>
        </div>
        <div class="field group-create">
          <label for="new-group-name">新建分组（写入密码箱）</label>
          <div class="group-create-row">
            <input id="new-group-name" type="text" maxlength="40" placeholder="如 工作、个人" />
            <button type="button" id="create-group">新建</button>
          </div>
        </div>
        <div class="field">
          <span class="label-text">正文</span>
          <div class="rt-shell">
            <div id="note-toolbar">${toolbarHtml()}</div>
            <div id="note-body" class="rt-mount"></div>
          </div>
          <p class="rt-hint">Ctrl+Shift+V 粘贴为纯文本 · Ctrl+点击链接用浏览器打开 · 图片压缩到 1 MB 以内，会存进备忘录和云备份，让备份变大</p>
        </div>
        <p class="error" id="editor-error"></p>
        <div class="dialog-actions">
          <button type="button" id="editor-cancel">取消</button>
          <button type="submit" class="primary">保存</button>
        </div>
      </form>
    </dialog>
  `
  bindEmbedBar(() => window.pocket.openNotes())
  document.querySelectorAll('button[data-filter]').forEach((node) => {
    node.addEventListener('click', () => {
      const filter = (node as HTMLButtonElement).dataset.filter
      state.filter = filter === 'done' || filter === 'all' ? filter : 'todo'
      render()
    })
  })
  document.getElementById('note-search')?.addEventListener('input', (event) => {
    state.query = (event.target as HTMLInputElement).value
    render()
  })
  bindPocketSelect('group-filter', (value) => {
    state.groupFilter = value
    render()
  })
  document.getElementById('add-note')?.addEventListener('click', () => void openEditor(null))
  document.getElementById('editor-cancel')?.addEventListener('click', closeEditor)
  const dialog = document.getElementById('editor') as HTMLDialogElement | null
  dialog?.addEventListener('cancel', (event) => {
    const linkRow = dialog.querySelector<HTMLElement>('[data-rt-link-row]')
    if (linkRow && !linkRow.hidden) {
      event.preventDefault()
      linkRow.hidden = true
    }
  })
  dialog?.addEventListener('close', () => {
    destroyRichEditor()
    state.editingId = null
  })
  document.getElementById('create-group')?.addEventListener('click', () => {
    void createGroup()
  })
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
        void openEditor(id)
        return
      }
      if (action === 'delete') {
        void removeNote(id)
      }
    })
  })
  if (searchFocused) {
    const input = document.getElementById('note-search') as HTMLInputElement | null
    input?.focus()
    if (input && cursor !== null) {
      input.setSelectionRange(cursor, cursor)
    }
  }
}

function fillGroupSelect(selectedId: string): void {
  mountNoteGroupSelect(selectedId)
}

async function refresh(): Promise<void> {
  const [listed, groups] = await Promise.all([window.notes.list('all'), window.vault.groups()])
  state.notes = listed.notes
  state.loadError = listed.loadError
  state.groups = groups.groups
  state.vaultUnlocked = groups.unlocked
  if (state.groupFilter !== 'all' && state.groupFilter !== '' && !state.groups.some((group) => group.id === state.groupFilter)) {
    if (!state.vaultUnlocked) {
      return render()
    }
    state.groupFilter = 'all'
  }
  render()
}

function editorContent(note: NoteRecord | null): RichNode {
  if (note?.doc) {
    return note.doc
  }
  return textToRichDoc(note?.body ?? '')
}

async function openEditor(id: string | null): Promise<void> {
  const error = document.getElementById('editor-error')
  let note: NoteRecord | null = null
  if (id) {
    note = await window.notes.get(id)
    if (!note) {
      void refresh()
      return
    }
  }
  state.editingId = id
  const title = document.getElementById('editor-title')
  if (title) {
    title.textContent = note ? '编辑' : '新建'
  }
  ;(document.getElementById('note-title') as HTMLInputElement).value = note?.title ?? ''
  ;(document.getElementById('new-group-name') as HTMLInputElement).value = ''
  fillGroupSelect(note?.groupId ?? '')
  if (error) {
    error.textContent = ''
  }
  destroyRichEditor()
  const toolbar = document.getElementById('note-toolbar') as HTMLElement
  const mount = document.getElementById('note-body') as HTMLElement
  mount.innerHTML = ''
  richEditor = createRichEditor({
    toolbar,
    mount,
    content: editorContent(note),
    onError: (message) => {
      const target = document.getElementById('editor-error')
      if (target) target.textContent = message
    }
  })
  const dialog = document.getElementById('editor') as HTMLDialogElement
  dialog.showModal()
  if (!note) {
    ;(document.getElementById('note-title') as HTMLInputElement).focus()
  }
}

function closeEditor(): void {
  ;(document.getElementById('editor') as HTMLDialogElement | null)?.close()
  destroyRichEditor()
  state.editingId = null
}

async function createGroup(): Promise<void> {
  const error = document.getElementById('editor-error')
  const name = (document.getElementById('new-group-name') as HTMLInputElement).value
  try {
    const result = await window.vault.createGroup(name)
    state.groups = result.groups
    state.vaultUnlocked = result.unlocked
    fillGroupSelect(result.group.id)
    ;(document.getElementById('new-group-name') as HTMLInputElement).value = ''
    if (error) {
      error.textContent = ''
    }
  } catch (caught) {
    if (error) {
      error.textContent = caught instanceof Error ? caught.message : '无法新建分组，请先解锁密码工具箱'
    }
  }
}

async function saveEditor(): Promise<void> {
  const error = document.getElementById('editor-error')
  try {
    const result = await window.notes.save({
      id: state.editingId ?? undefined,
      title: (document.getElementById('note-title') as HTMLInputElement).value,
      doc: richEditor?.getDoc(),
      groupId: (document.getElementById('note-group') as HTMLInputElement).value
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

window.notes.onChanged(() => {
  closeEditor()
  void refresh()
})

void refresh().then(() => {
  const noteId = new URLSearchParams(window.location.search).get('note')
  if (noteId) {
    void openEditor(noteId)
  }
})
