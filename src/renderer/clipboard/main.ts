import './style.css'
import '../shared/pocket.css'
import '../shared/embed.css'
import '../shared/toolbar.css'
import { bindEmbedBar, embedBarHtml } from '../shared/embed'

type PublicClip = { kind: 'text'; preview: string } | { kind: 'image'; thumb: string }

const root = document.getElementById('app') as HTMLElement
let items: PublicClip[] = []

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function renderItem(item: PublicClip, index: number): string {
  if (item.kind === 'image') {
    return `<button type="button" class="item item-image" data-index="${index}"><img alt="剪贴板图片" src="${item.thumb}" /></button>`
  }
  return `<button type="button" class="item" data-index="${index}">${escapeHtml(item.preview)}</button>`
}

function render(): void {
  root.innerHTML = `
    ${embedBarHtml()}
    <header>
      <div>
        <h1>剪贴板</h1>
        <p class="sub">最近 ${items.length} 条 · 只存在本机 · 点击写回剪贴板</p>
      </div>
      <div class="toolbar">
        <button type="button" class="danger" id="clear-history" ${items.length ? '' : 'disabled'}>清空</button>
      </div>
    </header>
    <main>
      ${
        items.length === 0
          ? '<div class="empty">还没有复制过文字或图片。密码工具箱复制的密码不会记在这里。</div>'
          : `<div class="list">${items.map((item, index) => renderItem(item, index)).join('')}</div>`
      }
    </main>
  `
  bindEmbedBar(() => window.remind.openClipboard())
  document.getElementById('clear-history')?.addEventListener('click', () => {
    void window.clipboardHistory.clear().then((result) => {
      if (!result.cancelled) {
        items = result.items
        render()
      }
    })
  })
  document.querySelectorAll('button[data-index]').forEach((node) => {
    node.addEventListener('click', () => {
      const index = Number((node as HTMLButtonElement).dataset.index)
      void window.clipboardHistory.copy(index).then((result) => {
        if (result.items) {
          items = result.items
          render()
        }
      })
    })
  })
}

window.clipboardHistory.onChanged((payload) => {
  items = payload.items
  render()
})

void window.clipboardHistory.list().then((payload) => {
  items = payload.items
  render()
})
