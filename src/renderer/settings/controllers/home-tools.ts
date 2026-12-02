import {
  acceleratorFromKeyboardEvent,
  formatHotkeyLabel
} from '../../../shared/haxun-autofill'
import {
  HOME_TOOL_DEFS,
  normalizeHomeToolsState,
  type HomeToolId,
  type HomeToolPref,
  type HomeToolsState
} from '../../../shared/home-tools'

export function applyHomeToolsLayout(
  source: HTMLElement,
  pinnedGrid: HTMLElement,
  allGrid: HTMLElement,
  state: HomeToolsState
): { pinnedCount: number; allCount: number } {
  const normalized = normalizeHomeToolsState(state)
  const byId = new Map(
    [...source.querySelectorAll<HTMLElement>('[data-tool-id]')].map((el) => [
      el.dataset.toolId as HomeToolId,
      el
    ])
  )
  for (const grid of [pinnedGrid, allGrid]) {
    for (const el of grid.querySelectorAll<HTMLElement>('[data-tool-id]')) {
      byId.set(el.dataset.toolId as HomeToolId, el)
    }
  }

  let pinnedCount = 0
  let allCount = 0
  for (const pref of normalized.tools) {
    const el = byId.get(pref.id)
    if (!el) {
      continue
    }
    el.hidden = pref.hidden
    el.classList.toggle('is-pinned', pref.pinned && !pref.hidden)
    if (pref.hidden) {
      source.appendChild(el)
      continue
    }
    if (pref.pinned) {
      pinnedGrid.appendChild(el)
      pinnedCount += 1
    } else {
      allGrid.appendChild(el)
      allCount += 1
    }
  }
  return { pinnedCount, allCount }
}

export function renderToolsManageList(
  host: HTMLElement,
  draft: HomeToolPref[],
  draftHotkeys: Partial<Record<HomeToolId, string>>,
  onChange: () => void
): void {
  host.innerHTML = ''
  draft.forEach((item, index) => {
    const def = HOME_TOOL_DEFS.find((row) => row.id === item.id)
    const row = document.createElement('div')
    row.className = 'tools-manage-row'

    const label = document.createElement('label')
    label.className = 'tools-manage-name'
    const visible = document.createElement('input')
    visible.type = 'checkbox'
    visible.checked = !item.hidden
    visible.addEventListener('change', () => {
      draft[index] = { ...item, hidden: !visible.checked }
      onChange()
    })
    const name = document.createElement('span')
    name.textContent = def?.label ?? item.id
    label.append(visible, name)

    const hotkey = document.createElement('input')
    hotkey.type = 'text'
    hotkey.className = 'tools-hotkey-input'
    hotkey.readOnly = true
    hotkey.placeholder = '录制快捷键'
    hotkey.value = draftHotkeys[item.id] ? formatHotkeyLabel(draftHotkeys[item.id]!) : ''
    hotkey.addEventListener('keydown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape' || event.key === 'Backspace' || event.key === 'Delete') {
        delete draftHotkeys[item.id]
        hotkey.value = ''
        onChange()
        return
      }
      const accelerator = acceleratorFromKeyboardEvent(event)
      if (!accelerator) {
        return
      }
      draftHotkeys[item.id] = accelerator
      hotkey.value = formatHotkeyLabel(accelerator)
      onChange()
    })

    const actions = document.createElement('div')
    actions.className = 'tools-manage-actions'

    const pin = document.createElement('button')
    pin.type = 'button'
    pin.className = item.pinned ? 'is-active' : ''
    pin.textContent = item.pinned ? '取消顶' : '置顶'
    pin.addEventListener('click', () => {
      draft[index] = { ...item, pinned: !item.pinned }
      onChange()
    })

    const up = document.createElement('button')
    up.type = 'button'
    up.textContent = '上'
    up.disabled = index === 0
    up.addEventListener('click', () => {
      if (index === 0) {
        return
      }
      ;[draft[index - 1], draft[index]] = [draft[index]!, draft[index - 1]!]
      onChange()
    })

    const down = document.createElement('button')
    down.type = 'button'
    down.textContent = '下'
    down.disabled = index === draft.length - 1
    down.addEventListener('click', () => {
      if (index >= draft.length - 1) {
        return
      }
      ;[draft[index], draft[index + 1]] = [draft[index + 1]!, draft[index]!]
      onChange()
    })

    const clear = document.createElement('button')
    clear.type = 'button'
    clear.textContent = '清'
    clear.addEventListener('click', () => {
      delete draftHotkeys[item.id]
      hotkey.value = ''
      onChange()
    })

    actions.append(pin, up, down, clear)
    row.append(label, hotkey, actions)
    host.appendChild(row)
  })
}
