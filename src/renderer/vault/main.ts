import './style.css'
import '../shared/pocket.css'
import '../shared/embed.css'
import '../shared/toolbar.css'
import '../shared/tool-hero.css'
import { bindEmbedBar, toolHeroHtml } from '../shared/embed'
import { filterVaultEntries, findDuplicateLogin, VAULT_FILTER_ALL } from '../../shared/vault-entries'
import type { VaultEntry, VaultStatus } from '../../shared/vault-types'

type UiState = VaultStatus & {
  query: string
  groupFilter: string
  toast: string
  toastError: boolean
  revealed: Set<string>
}

const root = document.getElementById('app') as HTMLElement

const state: UiState = {
  unlocked: false,
  hasVault: false,
  hasEmergencyPassword: false,
  encryptionAvailable: true,
  warningSeen: true,
  idleLockMinutes: 5,
  requireUnlockPassword: true,
  entryCount: 0,
  entries: [],
  groups: [],
  storagePath: '',
  loadError: null,
  query: '',
  groupFilter: VAULT_FILTER_ALL,
  toast: '',
  toastError: false,
  revealed: new Set<string>()
}

let shellMode: 'locked' | 'unlocked' | '' = ''
let editingId: string | null = null
let renamingGroupId: string | null = null
let acceptDuplicate = false
const revealTimers = new Map<string, ReturnType<typeof setTimeout>>()
const REVEAL_HIDE_MS = 15_000

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function maskPassword(password: string): string {
  return password ? '••••••••' : '（未填写）'
}

function applyStatus(status: VaultStatus, keepToast = true): void {
  const stayUnlocked = state.unlocked && status.unlocked
  state.unlocked = status.unlocked
  state.hasVault = status.hasVault
  state.hasEmergencyPassword = status.hasEmergencyPassword
  state.encryptionAvailable = status.encryptionAvailable
  state.warningSeen = status.warningSeen
  state.idleLockMinutes = status.idleLockMinutes
  state.requireUnlockPassword = status.requireUnlockPassword !== false
  state.entryCount = status.entryCount
  state.entries = status.entries
  state.groups = status.groups
  state.storagePath = status.storagePath
  state.loadError = status.loadError
  if (!stayUnlocked) {
    clearAllRevealTimers()
    state.revealed = new Set()
    if (!status.unlocked) {
      state.query = ''
      state.groupFilter = VAULT_FILTER_ALL
    }
  }
  const filterStillExists =
    state.groupFilter === VAULT_FILTER_ALL ||
    state.groupFilter === '' ||
    status.groups.some((group) => group.id === state.groupFilter)
  if (!filterStillExists) {
    state.groupFilter = VAULT_FILTER_ALL
  }
  if (!keepToast && !status.unlocked) {
    state.toast = ''
    state.toastError = false
  }
  render()
}

function setToast(message: string, isError = false): void {
  state.toast = message
  state.toastError = isError
  const toast = document.getElementById('toast')
  if (!toast) {
    return
  }
  toast.textContent = message
  toast.classList.toggle('error', isError)
}

function visibleEntries(): VaultEntry[] {
  return filterVaultEntries(state.entries, state.query, state.groupFilter)
}

function groupName(groupId: string): string {
  if (!groupId) {
    return '未分组'
  }
  return state.groups.find((group) => group.id === groupId)?.name ?? '未分组'
}

function renderRow(entry: VaultEntry): string {
  const open = state.revealed.has(entry.id)
  const secretText = open ? entry.password || '（未填写）' : maskPassword(entry.password)
  return `
    <article class="row">
      <div class="title-line">
        <div class="title">${escapeHtml(entry.siteName)}</div>
        <span class="group-tag">${escapeHtml(groupName(entry.groupId))}</span>
      </div>
      ${entry.url ? `<button type="button" class="url-link" data-action="open-url" data-id="${entry.id}">${escapeHtml(entry.url)}</button>` : ''}
      ${entry.port ? `<div class="port">端口 ${escapeHtml(entry.port)}</div>` : ''}
      ${entry.account ? `<div class="account">账号 ${escapeHtml(entry.account)}</div>` : ''}
      ${entry.note ? `<div class="note-text">${escapeHtml(entry.note)}</div>` : ''}
      <button type="button" class="secret${open ? ' is-open' : ''}" data-action="reveal" data-id="${entry.id}">${escapeHtml(secretText)}</button>
      <div class="row-actions">
        <button type="button" data-action="copy" data-field="password" data-id="${entry.id}">复制密码</button>
        <button type="button" data-action="copy" data-field="account" data-id="${entry.id}">复制账号</button>
        <button type="button" data-action="copy" data-field="url" data-id="${entry.id}">复制网址</button>
        <button type="button" data-action="edit" data-id="${entry.id}">编辑</button>
        <button type="button" class="danger" data-action="delete" data-id="${entry.id}">删除</button>
      </div>
    </article>
  `
}

function paintList(): void {
  const host = document.getElementById('list-host')
  if (!host) {
    return
  }
  const visible = visibleEntries()
  if (state.entries.length === 0) {
    host.innerHTML = '<div class="empty">还没有保存的密码。点击「添加」记下一条。</div>'
    return
  }
  if (visible.length === 0) {
    const scoped = state.groupFilter !== VAULT_FILTER_ALL
    host.innerHTML = scoped
      ? '<div class="empty">这个分组里没有匹配的条目。</div>'
      : '<div class="empty">没有匹配的条目。搜索范围是网站名、网址、端口、说明和账号。</div>'
    return
  }
  host.innerHTML = `<div class="list">${visible.map((entry) => renderRow(entry)).join('')}</div>`
  host.querySelectorAll('button[data-action]').forEach((node) => {
    node.addEventListener('click', () => {
      const button = node as HTMLButtonElement
      const action = button.dataset.action ?? ''
      const id = button.dataset.id ?? ''
      if (action === 'reveal') {
        toggleReveal(id, button)
        return
      }
      if (action === 'open-url') {
        void openEntryUrl(id)
        return
      }
      if (action === 'copy') {
        void copyField(id, button.dataset.field ?? '')
        return
      }
      if (action === 'edit') {
        openEditor(id)
        return
      }
      if (action === 'delete') {
        void removeEntry(id)
      }
    })
  })
}

function clearRevealTimer(id: string): void {
  const timer = revealTimers.get(id)
  if (timer) {
    clearTimeout(timer)
    revealTimers.delete(id)
  }
}

function clearAllRevealTimers(): void {
  for (const id of [...revealTimers.keys()]) {
    clearRevealTimer(id)
  }
}

function toggleReveal(id: string, button: HTMLButtonElement): void {
  const entry = state.entries.find((item) => item.id === id)
  if (!entry) {
    return
  }
  if (state.revealed.has(id)) {
    state.revealed.delete(id)
    clearRevealTimer(id)
    button.textContent = maskPassword(entry.password)
    button.classList.remove('is-open')
    return
  }
  state.revealed.add(id)
  button.textContent = entry.password || '（未填写）'
  button.classList.add('is-open')
  clearRevealTimer(id)
  revealTimers.set(
    id,
    setTimeout(() => {
      revealTimers.delete(id)
      if (!state.revealed.has(id)) {
        return
      }
      state.revealed.delete(id)
      paintList()
    }, REVEAL_HIDE_MS)
  )
  setToast('已显示，约 15 秒后自动遮住')
}

function warningHtml(): string {
  if (state.warningSeen) {
    return ''
  }
  return `
    <div class="note" id="warning-banner">
      <div class="note-row">
        <span>忘记紧急密码后，这里保存的网站账号和密码无法恢复，本应用不能找回。请记住与休息提醒相同的那套紧急密码。</span>
        <button type="button" id="ack-warning">我知道了</button>
      </div>
    </div>
  `
}

function renderLocked(): void {
  const hint = !state.hasEmergencyPassword
    ? '请先完成首次启动的紧急密码设置。密码工具箱使用同一套密码，不会另外设置主密码。'
    : state.loadError
      ? escapeHtml(state.loadError)
      : state.hasVault
        ? `本机已保存 ${state.entryCount} 条。输入休息提醒用的紧急密码解锁。`
        : '还没有保存的密码。输入紧急密码后即可添加。不另设主密码。'
  root.innerHTML = `
    <div id="shell">
      ${toolHeroHtml({
        kicker: '本地保险库',
        title: '密码工具箱',
        hint: '紧急密码解锁 · 只存在本机'
      })}
      ${warningHtml()}
      <div class="lock-wrap">
        <form class="lock-card" id="unlock-form">
          <h2>密码工具箱</h2>
          <p>${hint}</p>
          ${
            state.loadError || !state.hasEmergencyPassword
              ? ''
              : `
            <label for="emergency-password">紧急密码</label>
            <input id="emergency-password" type="password" autocomplete="current-password" autofocus />
          `
          }
          <p class="error" id="unlock-error"></p>
          <div class="lock-actions">
            ${state.hasVault || state.loadError ? '<button type="button" class="danger" id="abandon">放弃保险库…</button>' : ''}
            ${state.loadError || !state.hasEmergencyPassword ? '' : '<button type="submit" class="primary">解锁</button>'}
          </div>
        </form>
      </div>
    </div>
  `
  bindEmbedBar(() => window.pocket.openVault())
  document.getElementById('ack-warning')?.addEventListener('click', () => {
    void acknowledgeWarning()
  })
  document.getElementById('abandon')?.addEventListener('click', () => {
    void abandonVault()
  })
  document.getElementById('unlock-form')?.addEventListener('submit', (event) => {
    event.preventDefault()
    void unlock()
  })
  ;(document.getElementById('emergency-password') as HTMLInputElement | null)?.focus()
}

function paintFilters(): void {
  const host = document.getElementById('group-filters')
  if (!host) {
    return
  }
  const chips = [
    { id: VAULT_FILTER_ALL, label: '全部' },
    { id: '', label: '未分组' },
    ...state.groups.map((group) => ({ id: group.id, label: group.name }))
  ]
  host.innerHTML = chips
    .map((chip) => {
      const active = state.groupFilter === chip.id ? ' active' : ''
      return `<button type="button" class="chip${active}" data-filter="${escapeHtml(chip.id)}">${escapeHtml(chip.label)}</button>`
    })
    .join('')
  host.querySelectorAll('button[data-filter]').forEach((node) => {
    node.addEventListener('click', () => {
      state.groupFilter = (node as HTMLButtonElement).dataset.filter ?? VAULT_FILTER_ALL
      paintFilters()
      paintList()
    })
  })
}

function fillGroupSelect(selectedId: string): void {
  const select = document.getElementById('site-group') as HTMLSelectElement | null
  if (!select) {
    return
  }
  const options = [{ id: '', label: '未分组' }, ...state.groups.map((group) => ({ id: group.id, label: group.name }))]
  select.innerHTML = options
    .map((option) => `<option value="${escapeHtml(option.id)}">${escapeHtml(option.label)}</option>`)
    .join('')
  select.value = options.some((option) => option.id === selectedId) ? selectedId : ''
}

function syncGroupSubmitLabel(): void {
  const button = document.getElementById('group-submit')
  if (button) {
    button.textContent = renamingGroupId ? '保存改名' : '新建'
  }
}

function paintGroupDialog(): void {
  const list = document.getElementById('group-list')
  if (!list) {
    return
  }
  if (state.groups.length === 0) {
    list.innerHTML = '<p class="dialog-hint">还没有分组。</p>'
    return
  }
  list.innerHTML = `<div class="group-list">${state.groups
    .map(
      (group) => `
      <div class="group-row">
        <span>${escapeHtml(group.name)}</span>
        <button type="button" data-group-action="rename" data-id="${group.id}">改名</button>
        <button type="button" class="danger" data-group-action="delete" data-id="${group.id}">删除</button>
      </div>`
    )
    .join('')}</div>`
  list.querySelectorAll('button[data-group-action]').forEach((node) => {
    node.addEventListener('click', () => {
      const button = node as HTMLButtonElement
      const id = button.dataset.id ?? ''
      if (button.dataset.groupAction === 'rename') {
        const group = state.groups.find((item) => item.id === id)
        renamingGroupId = id
        const nameInput = document.getElementById('group-name') as HTMLInputElement
        nameInput.value = group?.name ?? ''
        syncGroupSubmitLabel()
        nameInput.focus()
        return
      }
      void removeGroup(id)
    })
  })
}

async function submitGroup(): Promise<void> {
  const nameInput = document.getElementById('group-name') as HTMLInputElement
  const groupError = document.getElementById('group-error')
  try {
    const result = await window.vault.saveGroup({
      id: renamingGroupId ?? undefined,
      name: nameInput.value
    })
    renamingGroupId = null
    nameInput.value = ''
    syncGroupSubmitLabel()
    if (groupError) {
      groupError.textContent = ''
    }
    state.toast = '分组已保存'
    state.toastError = false
    applyStatus(result.status)
  } catch (error) {
    if (groupError) {
      groupError.textContent = error instanceof Error ? error.message : '保存分组失败'
    }
  }
}

async function removeGroup(id: string): Promise<void> {
  const result = await window.vault.removeGroup(id)
  if (result.cancelled) {
    return
  }
  if (!result.ok) {
    const groupError = document.getElementById('group-error')
    if (groupError) {
      groupError.textContent = result.message ?? '删除分组失败'
    }
    return
  }
  if (renamingGroupId === id) {
    renamingGroupId = null
    const nameInput = document.getElementById('group-name') as HTMLInputElement | null
    if (nameInput) {
      nameInput.value = ''
    }
    syncGroupSubmitLabel()
  }
  state.toast = `已删除分组，${result.detached ?? 0} 条密码改为未分组`
  state.toastError = false
  if (result.status) {
    applyStatus(result.status)
  }
}

function renderUnlocked(): void {
  const storageHint = state.encryptionAvailable
    ? '条目用紧急密码加密后，再以本机安全存储落盘'
    : '当前环境没有系统加密，条目仍只用紧急密码加密，不明文保存'
  root.innerHTML = `
    <div id="shell">
      ${toolHeroHtml({
        kicker: '本地保险库',
        title: '密码工具箱',
        hint: `私人口袋 · 无网络 · <span id="entry-count">${state.entryCount}</span> 条`,
        actionsHtml: `
          <label class="idle-field">
            <span>空闲锁定（分钟）</span>
            <input id="idle-minutes" type="number" min="1" max="240" value="${state.idleLockMinutes}" />
          </label>
          <label class="idle-field">
            <input id="require-unlock-password" type="checkbox" ${state.requireUnlockPassword !== false ? 'checked' : ''} />
            <span>打开时验证密码</span>
          </label>
          <button type="button" class="tool-back" id="manage-groups">分组</button>
          <button type="button" class="tool-back" id="export-vault" ${state.entryCount ? '' : 'disabled'}>导出备份</button>
          <button type="button" class="tool-back" id="import-vault">导入备份</button>
          <button type="button" class="tool-back" id="lock-now">立即锁定</button>
          <button type="button" class="tool-back primary" id="add-entry">添加</button>
        `
      })}
      ${warningHtml()}
      <div class="filters" id="group-filters"></div>
      <div class="search-bar">
        <input id="search" type="text" placeholder="搜索网站名、网址、端口、说明或账号" value="${escapeHtml(state.query)}" />
      </div>
      <p class="meta">${storageHint}</p>
      <p class="toast${state.toastError ? ' error' : ''}" id="toast">${escapeHtml(state.toast)}</p>
      <main id="list-host"></main>
      <dialog id="editor">
        <form class="dialog-body" id="editor-form">
          <h2 id="editor-title">添加</h2>
          <div class="field">
            <label for="site-group">分组</label>
            <select id="site-group"></select>
          </div>
          <div class="field">
            <label for="site-name">网站名</label>
            <input id="site-name" type="text" maxlength="200" required />
          </div>
          <div class="field">
            <label for="site-url">网址</label>
            <input id="site-url" type="text" maxlength="2000" placeholder="https://" />
          </div>
          <div class="field">
            <label for="site-port">端口号（可选）</label>
            <input id="site-port" type="text" inputmode="numeric" maxlength="5" placeholder="如 443，可留空" />
          </div>
          <div class="field">
            <label for="site-account">账号</label>
            <input id="site-account" type="text" maxlength="500" autocomplete="off" />
          </div>
          <div class="field">
            <label for="site-password">密码</label>
            <div class="password-line">
              <input id="site-password" type="password" maxlength="1000" autocomplete="new-password" />
              <button type="button" id="toggle-editor-password">显示</button>
            </div>
            <div class="gen-row">
              <label>长度 <input id="gen-length" type="number" min="8" max="64" value="16" /></label>
              <label class="check"><input id="gen-symbols" type="checkbox" checked /> 含符号</label>
              <button type="button" id="generate-password">生成密码</button>
            </div>
          </div>
          <div class="field">
            <label for="site-note">说明</label>
            <textarea id="site-note" maxlength="4000"></textarea>
          </div>
          <p class="toast error" id="editor-error"></p>
          <div class="dialog-actions">
            <button type="button" id="editor-cancel">取消</button>
            <button type="submit" class="primary" id="editor-save">保存</button>
          </div>
        </form>
      </dialog>
      <dialog id="groups-dialog">
        <div class="dialog-body">
          <h2>分组</h2>
          <p class="dialog-hint">例如工作、个人。删除分组后，里面的密码会变成未分组。</p>
          <form id="group-form" class="group-form">
            <input id="group-name" type="text" maxlength="40" placeholder="分组名称" />
            <button type="submit" class="primary" id="group-submit">新建</button>
          </form>
          <p class="toast error" id="group-error"></p>
          <div id="group-list"></div>
          <div class="dialog-actions">
            <button type="button" id="groups-close">关闭</button>
          </div>
        </div>
      </dialog>
    </div>
  `
  paintFilters()
  paintGroupDialog()
  paintList()
  bindEmbedBar(() => window.pocket.openVault())
  document.getElementById('manage-groups')?.addEventListener('click', () => {
    renamingGroupId = null
    const nameInput = document.getElementById('group-name') as HTMLInputElement
    nameInput.value = ''
    syncGroupSubmitLabel()
    const groupError = document.getElementById('group-error')
    if (groupError) {
      groupError.textContent = ''
    }
    paintGroupDialog()
    ;(document.getElementById('groups-dialog') as HTMLDialogElement).showModal()
    nameInput.focus()
  })
  document.getElementById('groups-close')?.addEventListener('click', () => {
    renamingGroupId = null
    ;(document.getElementById('groups-dialog') as HTMLDialogElement).close()
  })
  document.getElementById('group-form')?.addEventListener('submit', (event) => {
    event.preventDefault()
    void submitGroup()
  })
  document.getElementById('ack-warning')?.addEventListener('click', () => {
    void acknowledgeWarning()
  })
  document.getElementById('search')?.addEventListener('input', (event) => {
    state.query = (event.target as HTMLInputElement).value
    paintList()
  })
  document.getElementById('add-entry')?.addEventListener('click', () => openEditor(null))
  document.getElementById('export-vault')?.addEventListener('click', () => {
    void exportVault()
  })
  document.getElementById('import-vault')?.addEventListener('click', () => {
    void importVault()
  })
  document.getElementById('lock-now')?.addEventListener('click', () => {
    void lockNow()
  })
  document.getElementById('idle-minutes')?.addEventListener('change', (event) => {
    void saveIdle(Number((event.target as HTMLInputElement).value))
  })
  document.getElementById('require-unlock-password')?.addEventListener('change', (event) => {
    const required = (event.target as HTMLInputElement).checked
    void saveRequireUnlockPassword(required)
  })
  document.getElementById('editor-cancel')?.addEventListener('click', closeEditor)
  document.getElementById('toggle-editor-password')?.addEventListener('click', () => {
    const input = document.getElementById('site-password') as HTMLInputElement
    const button = document.getElementById('toggle-editor-password') as HTMLButtonElement
    const show = input.type === 'password'
    input.type = show ? 'text' : 'password'
    button.textContent = show ? '隐藏' : '显示'
  })
  document.getElementById('editor-form')?.addEventListener('submit', (event) => {
    event.preventDefault()
    void saveEditor()
  })
  document.getElementById('site-url')?.addEventListener('input', resetDuplicatePrompt)
  document.getElementById('site-account')?.addEventListener('input', resetDuplicatePrompt)
  document.getElementById('generate-password')?.addEventListener('click', () => {
    void fillGeneratedPassword()
  })
}

function render(): void {
  const nextMode = state.unlocked ? 'unlocked' : 'locked'
  if (shellMode === nextMode && document.getElementById('shell')) {
    const banner = document.getElementById('warning-banner')
    if (state.warningSeen && banner) {
      banner.remove()
    }
    if (nextMode === 'unlocked') {
      const count = document.getElementById('entry-count')
      if (count) {
        count.textContent = String(state.entryCount)
      }
      const exportButton = document.getElementById('export-vault') as HTMLButtonElement | null
      if (exportButton) {
        exportButton.disabled = state.entryCount <= 0
      }
      paintFilters()
      paintGroupDialog()
      paintList()
      setToast(state.toast, state.toastError)
    }
    return
  }
  shellMode = nextMode
  if (nextMode === 'locked') {
    renderLocked()
  } else {
    renderUnlocked()
  }
}

async function unlock(): Promise<void> {
  const input = document.getElementById('emergency-password') as HTMLInputElement | null
  const error = document.getElementById('unlock-error')
  if (!input) {
    return
  }
  const result = await window.vault.unlock(input.value)
  if (!result.ok) {
    if (error) {
      error.textContent = result.message ?? '密码错误'
    }
    input.select()
    return
  }
  if (result.status) {
    applyStatus(result.status)
  }
}

async function acknowledgeWarning(): Promise<void> {
  const status = await window.vault.acknowledgeWarning()
  applyStatus(status, true)
}

async function abandonVault(): Promise<void> {
  const result = await window.vault.abandon()
  if (result.cancelled) {
    return
  }
  if (result.status) {
    state.toast = result.ok ? '已清空本机保险库' : ''
    applyStatus(result.status)
  }
}

async function lockNow(): Promise<void> {
  const status = await window.vault.lock()
  state.toast = ''
  applyStatus(status, false)
}

async function saveIdle(minutes: number): Promise<void> {
  try {
    const result = await window.vault.setIdleMinutes(minutes)
    state.idleLockMinutes = result.idleLockMinutes
    setToast(`空闲 ${result.idleLockMinutes} 分钟后自动锁定`)
  } catch (error) {
    setToast(error instanceof Error ? error.message : '无法保存空闲时间', true)
  }
}

async function saveRequireUnlockPassword(required: boolean): Promise<void> {
  const result = await window.vault.setRequireUnlockPassword(required)
  if (!result.ok) {
    state.requireUnlockPassword = true
    const checkbox = document.getElementById('require-unlock-password') as HTMLInputElement | null
    if (checkbox) {
      checkbox.checked = true
    }
    setToast(result.message ?? '无法关闭密码验证', true)
    return
  }
  if (result.status) {
    applyStatus(result.status, true)
  } else {
    state.requireUnlockPassword = required
  }
  setToast(required ? '已开启打开时密码验证' : '已关闭密码验证，下次打开将自动解锁')
}

function openEditor(id: string | null): void {
  editingId = id
  const entry = id ? state.entries.find((item) => item.id === id) : undefined
  const dialog = document.getElementById('editor') as HTMLDialogElement
  const title = document.getElementById('editor-title')
  if (title) {
    title.textContent = entry ? '编辑' : '添加'
  }
  ;(document.getElementById('site-name') as HTMLInputElement).value = entry?.siteName ?? ''
  ;(document.getElementById('site-url') as HTMLInputElement).value = entry?.url ?? ''
  ;(document.getElementById('site-port') as HTMLInputElement).value = entry?.port ?? ''
  ;(document.getElementById('site-account') as HTMLInputElement).value = entry?.account ?? ''
  const password = document.getElementById('site-password') as HTMLInputElement
  password.value = entry?.password ?? ''
  password.type = 'password'
  ;(document.getElementById('toggle-editor-password') as HTMLButtonElement).textContent = '显示'
  ;(document.getElementById('site-note') as HTMLTextAreaElement).value = entry?.note ?? ''
  fillGroupSelect(entry?.groupId ?? '')
  resetDuplicatePrompt()
  const editorError = document.getElementById('editor-error')
  if (editorError) {
    editorError.textContent = ''
  }
  dialog.showModal()
  ;(document.getElementById('site-name') as HTMLInputElement).focus()
}

function closeEditor(): void {
  ;(document.getElementById('editor') as HTMLDialogElement | null)?.close()
  editingId = null
}

function resetDuplicatePrompt(): void {
  acceptDuplicate = false
  const saveButton = document.getElementById('editor-save')
  if (saveButton) {
    saveButton.textContent = '保存'
  }
}

async function fillGeneratedPassword(): Promise<void> {
  const length = Number((document.getElementById('gen-length') as HTMLInputElement).value)
  const includeSymbols = (document.getElementById('gen-symbols') as HTMLInputElement).checked
  const generated = await window.vault.generatePassword(length, includeSymbols)
  const password = document.getElementById('site-password') as HTMLInputElement
  password.value = generated.password
  password.type = 'text'
  ;(document.getElementById('toggle-editor-password') as HTMLButtonElement).textContent = '隐藏'
}

async function openEntryUrl(id: string): Promise<void> {
  const result = await window.vault.openUrl(id)
  if (!result.ok) {
    setToast(result.message ?? '无法打开网址', true)
  }
}

async function saveEditor(): Promise<void> {
  const editorError = document.getElementById('editor-error')
  const url = (document.getElementById('site-url') as HTMLInputElement).value
  const account = (document.getElementById('site-account') as HTMLInputElement).value
  const duplicate = findDuplicateLogin(state.entries, { id: editingId ?? undefined, url, account })
  if (duplicate && !acceptDuplicate) {
    acceptDuplicate = true
    const saveButton = document.getElementById('editor-save')
    if (saveButton) {
      saveButton.textContent = '仍要保存'
    }
    if (editorError) {
      editorError.textContent = `已有相同网址和账号：「${duplicate.siteName}」。可以仍要保存。`
    }
    return
  }
  try {
    const result = await window.vault.saveEntry({
      id: editingId ?? undefined,
      siteName: (document.getElementById('site-name') as HTMLInputElement).value,
      url,
      account,
      password: (document.getElementById('site-password') as HTMLInputElement).value,
      note: (document.getElementById('site-note') as HTMLTextAreaElement).value,
      port: (document.getElementById('site-port') as HTMLInputElement).value,
      groupId: (document.getElementById('site-group') as HTMLSelectElement).value
    })
    closeEditor()
    state.toast = '已保存'
    state.toastError = false
    applyStatus(result.status)
  } catch (error) {
    if (editorError) {
      editorError.textContent = error instanceof Error ? error.message : '保存失败'
    }
  }
}

async function removeEntry(id: string): Promise<void> {
  const result = await window.vault.removeEntry(id)
  if (result.cancelled) {
    return
  }
  if (!result.ok) {
    setToast(result.message ?? '删除失败', true)
    return
  }
  state.revealed.delete(id)
  clearRevealTimer(id)
  state.toast = '已删除'
  state.toastError = false
  if (result.status) {
    applyStatus(result.status)
  }
}

async function copyField(id: string, field: string): Promise<void> {
  try {
    const result = await window.vault.copyField(id, field as 'siteName' | 'url' | 'account' | 'password')
    if (field === 'password' && result.clipboardClears) {
      setToast('已复制密码，约 30 秒后自动清除剪贴板')
      return
    }
    const labels: Record<string, string> = {
      password: '密码',
      account: '账号',
      url: '网址',
      siteName: '网站名'
    }
    setToast(`已复制${labels[field] ?? ''}`)
  } catch (error) {
    setToast(error instanceof Error ? error.message : '复制失败', true)
  }
}

async function exportVault(): Promise<void> {
  try {
    const result = await window.vault.exportBackup()
    if (result.cancelled) {
      return
    }
    if (!result.ok) {
      setToast(result.message ?? '导出失败', true)
      return
    }
    setToast(`已导出 ${result.count ?? 0} 条加密备份`)
    if (result.path) {
      await window.vault.showItemInFolder(result.path)
    }
    if (result.status) {
      applyStatus(result.status)
    }
  } catch (error) {
    setToast(error instanceof Error ? error.message : '导出失败', true)
  }
}

async function importVault(): Promise<void> {
  try {
    const result = await window.vault.importBackup()
    if (result.cancelled) {
      return
    }
    if (!result.ok) {
      setToast(result.message ?? '导入失败', true)
      return
    }
    const groupNote =
      (result.groupsAdded ?? 0) + (result.groupsUpdated ?? 0) > 0
        ? `，分组新增 ${result.groupsAdded ?? 0}、更新 ${result.groupsUpdated ?? 0}`
        : ''
    state.toast = `已导入：新增 ${result.added ?? 0}，更新 ${result.updated ?? 0}${groupNote}`
    state.toastError = false
    if (result.status) {
      applyStatus(result.status)
    }
  } catch (error) {
    setToast(error instanceof Error ? error.message : '导入失败', true)
  }
}

window.vault.onState((status) => {
  if (!status.unlocked) {
    state.toast = '已锁定'
    state.toastError = false
  }
  applyStatus(status)
})

void window.vault.status().then((status) => {
  applyStatus(status, false)
})
