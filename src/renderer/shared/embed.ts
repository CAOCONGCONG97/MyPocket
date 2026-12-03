/** 从首页点进来时带 ?embed=1，页面留在主窗口里。 */
export function isEmbedded(): boolean {
  return new URLSearchParams(window.location.search).get('embed') === '1'
}

export function goHome(): void {
  window.location.href = new URL('../settings/index.html', window.location.href).href
}

/** 与食谱同款的工具顶栏：操作与「返回」放在右侧，「返回」永远最右。嵌入态额外提供「弹出窗口」。 */
export function toolHeroHtml(options: {
  kicker: string
  title: string
  hint?: string
  actionsHtml?: string
}): string {
  const hint = options.hint ? `<p class="hint tool-hero-hint">${options.hint}</p>` : ''
  const pop = isEmbedded()
    ? `<button type="button" class="tool-back" id="tool-pop">弹出窗口</button>`
    : ''
  return `
    <header class="food-hero tool-hero">
      <div class="tool-hero-copy">
        <p class="food-kicker">${options.kicker}</p>
        <h1>${options.title}</h1>
        ${hint}
      </div>
      <div class="tool-hero-actions">
        ${options.actionsHtml ?? ''}
        ${pop}
        <button type="button" class="tool-back" id="tool-back">返回</button>
      </div>
    </header>
  `
}

/** @deprecated 改用 toolHeroHtml；保留空实现以免旧调用打断渲染。 */
export function embedBarHtml(): string {
  return ''
}

export function bindToolHero(openStandalone?: () => Promise<void>): void {
  document.getElementById('tool-back')?.addEventListener('click', () => {
    if (isEmbedded()) {
      goHome()
      return
    }
    window.close()
  })
  document.getElementById('tool-pop')?.addEventListener('click', () => {
    if (!openStandalone) {
      return
    }
    void openStandalone().then(() => {
      goHome()
    })
  })
}

export function bindEmbedBar(openStandalone: () => Promise<void>): void {
  bindToolHero(openStandalone)
  document.getElementById('embed-back')?.addEventListener('click', () => {
    goHome()
  })
  document.getElementById('embed-pop')?.addEventListener('click', () => {
    void openStandalone().then(() => {
      goHome()
    })
  })
}
