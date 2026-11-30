/** 从首页点进来时带 ?embed=1，页面留在主窗口里。 */
export function isEmbedded(): boolean {
  return new URLSearchParams(window.location.search).get('embed') === '1'
}

export function goHome(): void {
  window.location.href = new URL('../settings/index.html', window.location.href).href
}

export function embedBarHtml(): string {
  if (!isEmbedded()) {
    return ''
  }
  return `<div class="embed-bar"><button type="button" id="embed-back">返回</button><button type="button" id="embed-pop">弹出窗口</button></div>`
}

export function bindEmbedBar(openStandalone: () => Promise<void>): void {
  document.getElementById('embed-back')?.addEventListener('click', () => {
    goHome()
  })
  document.getElementById('embed-pop')?.addEventListener('click', () => {
    void openStandalone().then(() => {
      goHome()
    })
  })
}
