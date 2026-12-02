import {
  HOME_TOOL_DEFS,
  normalizeHomeToolsState,
  type HomeToolId,
  type HomeToolPref,
  type HomeToolsState
} from '../../../shared/home-tools'

export function applyHomeToolsLayout(grid: HTMLElement, state: HomeToolsState): void {
  const normalized = normalizeHomeToolsState(state)
  const byId = new Map(
    [...grid.querySelectorAll<HTMLElement>('[data-tool-id]')].map((el) => [
      el.dataset.toolId as HomeToolId,
      el
    ])
  )
  for (const pref of normalized.tools) {
    const el = byId.get(pref.id)
    if (!el) {
      continue
    }
    el.hidden = pref.hidden
    el.classList.toggle('is-pinned', pref.pinned && !pref.hidden)
    if (!pref.hidden) {
      grid.appendChild(el)
    }
  }
  // 隐藏项仍挂在网格末尾，便于下次编排
  for (const pref of normalized.tools) {
    if (!pref.hidden) {
      continue
    }
    const el = byId.get(pref.id)
    if (el) {
      grid.appendChild(el)
    }
  }
}

export function renderToolsManageList(
  host: HTMLElement,
  draft: HomeToolPref[],
  onChange: () => void
): void {
  host.innerHTML = ''
  draft.forEach((item, index) => {
    const def = HOME_TOOL_DEFS.find((row) => row.id === item.id)
    const row = document.createElement('div')
    row.className = 'hot-manage-row'
    const label = document.createElement('label')
    const visible = document.createElement('input')
    visible.type = 'checkbox'
    visible.checked = !item.hidden
    visible.addEventListener('change', () => {
      draft[index] = { ...item, hidden: !visible.checked }
      onChange()
    })
    label.append(visible, document.createTextNode(def?.label ?? item.id))

    const pin = document.createElement('button')
    pin.type = 'button'
    pin.textContent = item.pinned ? '取消置顶' : '置顶'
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

    row.append(label, pin, up, down)
    host.appendChild(row)
  })
}
