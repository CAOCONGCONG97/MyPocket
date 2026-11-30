import './style.css'
import '../shared/embed.css'
import { bindEmbedBar, embedBarHtml } from '../shared/embed'

const root = document.getElementById('app') as HTMLElement
let items: string[] = []

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function preview(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 180 ? `${flat.slice(0, 180)}…` : flat
}

function render(): void {
  root.innerHTML = `
    ${embedBarHtml()}
    <header>
      <div>
        <h1>剪贴板</h1>
        <p class="sub">最近 ${items.length} 条 · 只存在本机 · 点击即可复制回去</p>
      </div>
      <button type="button" class="danger" id="clear-history" ${items.length ? '' : 'disabled'}>清空</button>
    </header>
    <main>
      ${
        items.length === 0
          ? '<div class="empty">还没有复制过文字。密码工具箱复制的密码不会记在这里。</div>'
          : `<div class="list">${items
              .map(
                (text, index) =>
                  `<button type="button" class="item" data-index="${index}">${escapeHtml(preview(text))}</button>`
              )
              .join('')}</div>`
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
