import './style.css'
import '../shared/pocket.css'
import '../shared/embed.css'
import '../shared/toolbar.css'
import '../shared/tool-hero.css'
import { bindEmbedBar, toolHeroHtml } from '../shared/embed'
import { analyzeJson, confirmUnwrap, containerPaths, escapeJsonLayer, formatJson, minifyJson, openMatchedPaths, renderJsonDocument, sortJson } from '../../shared/devbox/json-view'
import { json5ToStandard } from '../../shared/devbox/json5'
import { jsonToJava } from '../../shared/devbox/java-entity'
import { inspectJwt } from '../../shared/devbox/jwt'
import { camelToSnake, decodeBase32, encodeBase32, fromMorse, fromUnicodeEscapes, newGuid, newUuid, propertiesToYaml, snakeToCamel, toMorse, toUnicodeEscapes, yamlEditorReport } from '../../shared/devbox/text-tools'
import { diffJson, diffSummary, diffText, type TextRow } from '../../shared/devbox/diff'
import { diffYaml } from '../../shared/devbox/yaml-diff'
import { diffProperties } from '../../shared/devbox/properties'
import { explainLog } from '../../shared/devbox/java-stack'
import { convertUnix, localToUtc } from '../../shared/devbox/timestamp'
import {
  decodeBase64,
  decodeForm,
  decodeJavaString,
  decodeJsonString,
  decodeUrlComponent,
  encodeBase64,
  encodeForm,
  encodeJavaString,
  encodeJsonString,
  encodeUrlComponent
} from '../../shared/devbox/codec'
import { limitMessage } from '../../shared/devbox/limits'
import { DEFAULT_PREFS, type DevboxDrafts, type DevboxPrefs, type DevboxTab, type JsonTool } from '../../shared/devbox/session'

type State = { drafts: DevboxDrafts; prefs: DevboxPrefs; diffCursor: number; searchCursor: number }
let keepEscapes = false
let searchQuery = ''
const collapsed = new Set<string>()
const root = document.getElementById('app') as HTMLElement
let state: State | null = null

function lines(text: string): string {
  const count = Math.max(1, text.split('\n').length)
  return Array.from({ length: count }, (_item, index) => String(index + 1)).join('\n')
}

function editor(id: string, value: string, extra = ''): string {
  return `<div class="editor ${extra}"><pre class="gutter">${lines(value)}</pre><textarea id="${id}" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off">${escapeHtml(value)}</textarea></div>`
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)
}

function render(): void {
  if (!state) return
  const drafts = state.drafts
  root.style.setProperty('--devbox-font', `${state.prefs.fontSize}px`)
  root.innerHTML = `
    ${toolHeroHtml({
      kicker: '开发工具',
      title: '开发',
      hint: 'JSON / JWT / Diff / 编解码等本地小工具',
      actionsHtml: '<button type="button" class="tool-back danger" id="clear-all">清空全部</button>'
    })}
    <div class="tabs">
      ${(['json', 'jwt', 'diff', 'codec', 'secret', 'time', 'stack'] as DevboxTab[])
        .map((tab) => `<button type="button" data-tab="${tab}" class="${drafts.tab === tab ? 'active' : ''}">${tabLabel(tab)}</button>`)
        .join('')}
    </div>
    ${subtabs(drafts)}
    <section class="panel ${drafts.tab === 'json' ? 'active' : ''}" id="panel-json">
      <div class="split json-split">
        <div class="json-col">${editor('json-input', drafts.jsonInput, 'json-editor')}</div>
        <div class="json-col">
          <div class="json-bar">
            <button type="button" class="icon" id="json-format-2" title="格式化">{}</button>
            <button type="button" class="icon" id="json-minify" title="压缩">压</button>
            <button type="button" class="icon" id="json-expand" title="展开全部">⊞</button>
            <button type="button" class="icon" id="json-collapse" title="折叠全部">⊟</button>
            <button type="button" class="icon" id="json-copy" title="复制">⧉</button>
            <button type="button" class="icon" id="json-clear" title="清空">×</button>
            <button type="button" class="icon" id="json-escape" title="转义">\\</button>
            <button type="button" class="icon" id="json-unwrap" title="解开">{ }</button>
            <button type="button" class="icon" id="json-sort" title="排序">Az</button>
            <button type="button" class="icon" id="json-json5" title="JSON5 转标准">J5</button>
            <button type="button" class="icon" id="json-java" title="生成 Java">Java</button>
            <label class="inline keep"><input id="keep-escape" type="checkbox" ${keepEscapes ? 'checked' : ''} />保留转义</label>
            <input id="json-search" type="text" placeholder="搜索" value="${escapeHtml(searchQuery)}" />
            <button type="button" class="icon" id="search-prev" title="上一个">↑</button>
            <button type="button" class="icon" id="search-next" title="下一个">↓</button>
            <span id="search-count" class="inline"></span>
            <button type="button" class="icon full" id="json-full" title="全屏">⛶</button>
          </div>
          <div class="tree" id="json-tree"></div>
        </div>
      </div>
      <p class="issue" id="json-issue"></p>
      <div id="json-menu" class="json-menu" hidden>
        <button type="button" data-menu="value">复制值</button>
        <button type="button" data-menu="path">复制路径</button>
      </div>
    </section>
    <section class="panel ${drafts.tab === 'jwt' ? 'active' : ''}" id="panel-jwt">
      ${editor('jwt-input', drafts.jwtInput)}
      <div class="row">
        <input id="jwt-secret" type="password" placeholder="密钥，留空则只解码并标明未校验" autocomplete="off" />
        <button type="button" id="jwt-decode">解码</button>
      </div>
      <div class="result" id="jwt-result"></div>
    </section>
    <section class="panel ${drafts.tab === 'diff' ? 'active' : ''}" id="panel-diff">
      <div class="row">
        <select id="diff-mode">
          <option value="text">文本对比</option>
          <option value="code">代码对比</option>
          <option value="json">JSON</option>
          <option value="yaml">YAML</option>
          <option value="properties">properties</option>
          <option value="yaml-edit">YAML 编辑</option>
          <option value="props-yaml">Properties 转 YAML</option>
        </select>
        <label class="inline"><input id="only-changes" type="checkbox" />只看差异</label>
        <label class="inline"><input id="ignore-space" type="checkbox" />忽略空白</label>
        <button type="button" id="swap">互换</button>
        <button type="button" id="prev-diff">上一处</button>
        <button type="button" id="next-diff">下一处</button>
        <button type="button" id="copy-diff">复制差异摘要</button>
      </div>
      <div class="split">
        <div>${editor('diff-left', drafts.diffLeft)}<div class="actions"><button type="button" data-file="diffLeft">打开</button><button type="button" data-clear="diffLeft">清空</button></div></div>
        <div>${editor('diff-right', drafts.diffRight)}<div class="actions"><button type="button" data-file="diffRight">打开</button><button type="button" data-clear="diffRight">清空</button></div></div>
      </div>
      <input id="diff-ignore" type="text" placeholder="忽略路径，例如 data.orders[*].updatedAt" value="${escapeHtml(drafts.diffIgnore)}" />
      <div class="result" id="diff-result"></div>
    </section>
    <section class="panel ${drafts.tab === 'stack' ? 'active' : ''}" id="panel-stack">
      <p class="stack-hint">贴 Spring 启动失败日志或 Java 堆栈。结果会写明哪里报错、怎么修；解析不出时也会提示，不会留白。</p>
      ${editor('stack-input', drafts.stackInput, 'stack-editor')}
      <div class="row">
        <input id="prefixes" type="text" placeholder="业务包前缀，逗号分隔" value="${escapeHtml(state.prefs.packagePrefixes.join(', '))}" />
        <button type="button" id="save-prefixes">记住前缀</button>
        <button type="button" id="copy-summary">复制摘要</button>
      </div>
      <div class="result" id="stack-result"></div>
    </section>
    <section class="panel ${drafts.tab === 'time' ? 'active' : ''}" id="panel-time">
      <div class="row">
        <input id="time-input" type="text" value="${escapeHtml(drafts.timeInput)}" placeholder="时间戳或日期" />
        <select id="time-unit"><option value="auto">自动</option><option value="seconds">秒</option><option value="milliseconds">毫秒</option></select>
        <input id="time-zone" type="text" value="${escapeHtml(state.prefs.timeZone)}" />
        <button type="button" id="time-now">当前时间</button>
        <button type="button" id="save-zone">记住时区</button>
        <input id="font-size" type="number" min="12" max="22" value="${state.prefs.fontSize}" />
      </div>
      <div class="result" id="time-result"></div>
    </section>
    <section class="panel ${drafts.tab === 'codec' ? 'active' : ''}" id="panel-codec">
      ${editor('codec-input', drafts.codecInput)}
      <div class="actions">
        <button type="button" data-codec="url-enc">URL 编码</button>
        <button type="button" data-codec="url-dec">URL 解码</button>
        <button type="button" data-codec="form-enc">表单编码</button>
        <button type="button" data-codec="form-dec">表单解码</button>
        <button type="button" data-codec="b64-enc">Base64 编码</button>
        <button type="button" data-codec="b64-dec">Base64 解码</button>
        <button type="button" data-codec="json-enc">JSON 字符串编码</button>
        <button type="button" data-codec="json-dec">JSON 字符串解码</button>
        <button type="button" data-codec="java-enc">Java 字符串编码</button>
        <button type="button" data-codec="java-dec">Java 字符串解码</button>
        <button type="button" data-codec="b32-enc">Base32 编码</button>
        <button type="button" data-codec="b32-dec">Base32 解码</button>
        <button type="button" data-codec="md5">MD5</button>
        <button type="button" data-codec="unicode">中文转 Unicode</button>
        <button type="button" data-codec="unicode-back">Unicode 转中文</button>
        <button type="button" data-codec="camel">转驼峰</button>
        <button type="button" data-codec="snake">转下划线</button>
        <button type="button" data-codec="morse">转摩斯</button>
        <button type="button" data-codec="morse-back">摩斯转回</button>
        <button type="button" data-codec="uuid">UUID</button>
        <button type="button" data-codec="guid">GUID</button>
        <button type="button" id="codec-copy">复制结果</button>
        <button type="button" id="codec-swap">结果填回输入</button>
      </div>
      <div class="result" id="codec-result"></div>
    </section>
    <section class="panel ${drafts.tab === 'secret' ? 'active' : ''}" id="panel-secret">
      ${editor('secret-input', '')}
      <div class="row">
        <input id="secret-key" type="password" placeholder="密钥只在这次计算里使用" autocomplete="off" />
        <input id="secret-length" type="number" min="8" max="64" value="16" />
        <label class="inline"><input id="secret-symbols" type="checkbox" checked />含符号</label>
      </div>
      <div class="actions">
        <button type="button" id="do-password">生成密码</button>
        <button type="button" id="do-bcrypt">Bcrypt 生成</button>
        <button type="button" id="do-bcrypt-check">Bcrypt 校验</button>
        <button type="button" id="do-aes-enc">AES 加密</button>
        <button type="button" id="do-aes-dec">AES 解密</button>
        <button type="button" id="do-des-enc">DES 加密</button>
        <button type="button" id="do-des-dec">DES 解密</button>
      </div>
      <p class="issue">密码生成和密码库用同一套算法。Bcrypt 校验时，上面填明文，密钥框填已有哈希。AES/DES 密钥不会进入备份或日志。</p>
      <div class="result" id="secret-result"></div>
    </section>
  `
  bind()
  paint()
}

function tabLabel(tab: DevboxTab): string {
  if (tab === 'json') return 'JSON'
  if (tab === 'jwt') return 'JWT'
  if (tab === 'diff') return '对比'
  if (tab === 'stack') return '异常栈'
  if (tab === 'time') return '时间'
  if (tab === 'secret') return '密码'
  return '编码'
}

function subtabs(drafts: DevboxDrafts): string {
  if (drafts.tab === 'diff') {
    return `<div class="tabs">
      <button type="button" data-diff="text">文本对比</button>
      <button type="button" data-diff="code">代码对比</button>
      <button type="button" data-diff="json">JSON</button>
      <button type="button" data-diff="yaml">YAML</button>
      <button type="button" data-diff="properties">Properties</button>
      <button type="button" data-diff="yaml-edit">YAML 编辑</button>
      <button type="button" data-diff="props-yaml">Properties 转 YAML</button>
    </div>`
  }
  return ''
}

function bind(): void {
  bindEmbedBar(() => window.pocket.openDevbox())
  root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      void patch({ tab: button.dataset.tab as DevboxTab })
    })
  })
  root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button) => {
    button.addEventListener('click', () => {
      void patch({ tab: 'json', jsonTool: button.dataset.tool as JsonTool })
    })
  })
  root.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((button) => {
    button.addEventListener('click', () => {
      const mode = button.dataset.diff as DevboxDrafts['diffMode']
      void patch({ tab: 'diff', diffMode: mode, ignoreWhitespace: mode === 'code' })
    })
  })
  bindText('jwt-input', 'jwtInput')
  bindText('json-input', 'jsonInput')
  bindText('diff-left', 'diffLeft')
  bindText('diff-right', 'diffRight')
  bindText('stack-input', 'stackInput')
  bindText('codec-input', 'codecInput')
  document.getElementById('clear-all')?.addEventListener('click', () => {
    if (!window.confirm('清空全部草稿？此操作会丢掉这次运行里的输入和结果。')) return
    void window.devbox.clearAll().then((drafts) => replaceDrafts(drafts))
  })
  document.getElementById('undo')?.addEventListener('click', () => void window.devbox.undo().then(applyDrafts))
  document.getElementById('json-clear')?.addEventListener('click', () => {
    void window.devbox.clearField('jsonInput').then((drafts) => replaceDrafts(drafts, 'json-input'))
  })
  document.getElementById('json-format-2')?.addEventListener('click', () => format(2))
  document.getElementById('json-format-4')?.addEventListener('click', () => format(4))
  document.getElementById('json-minify')?.addEventListener('click', () => {
    const parsed = analyzeJson(state?.drafts.jsonInput ?? '')
    if (parsed.tree) void patch({ jsonInput: minifyJson(parsed.tree) })
  })
  document.getElementById('json-escape')?.addEventListener('click', () => {
    const escaped = escapeJsonLayer(state?.drafts.jsonInput ?? '')
    if (!escaped.ok) return setIssue(escaped.message)
    void patch({ jsonOriginal: state?.drafts.jsonInput ?? '', jsonInput: escaped.text })
  })
  document.getElementById('json-sort')?.addEventListener('click', () => {
    const parsed = analyzeJson(state?.drafts.jsonInput ?? '')
    if (!parsed.tree) return setIssue(parsed.issues[0]?.message ?? '不是合法 JSON')
    void patch({ jsonInput: formatJson(sortJson(parsed.tree), 2) })
  })
  document.getElementById('json-json5')?.addEventListener('click', () => {
    const converted = json5ToStandard(state?.drafts.jsonInput ?? '')
    if (!converted.ok) return setIssue(`第 ${converted.line} 行第 ${converted.column} 列 ${converted.message}`)
    void patch({ jsonInput: converted.json })
  })
  document.getElementById('json-unwrap')?.addEventListener('click', () => {
    const current = state?.drafts.jsonInput ?? ''
    const confirmed = confirmUnwrap(current)
    if (!confirmed.ok) return setIssue(confirmed.message)
    void patch({ jsonOriginal: state?.drafts.jsonOriginal || current, jsonInput: confirmed.text })
  })
  document.getElementById('json-restore')?.addEventListener('click', () => {
    if (state?.drafts.jsonOriginal) void patch({ jsonInput: state.drafts.jsonOriginal })
  })
  document.getElementById('json-left')?.addEventListener('click', () => void send('diffLeft'))
  document.getElementById('json-right')?.addEventListener('click', () => void send('diffRight'))
  document.getElementById('swap')?.addEventListener('click', () => {
    if (!state) return
    void patch({ diffLeft: state.drafts.diffRight, diffRight: state.drafts.diffLeft })
  })
  document.getElementById('diff-mode')?.addEventListener('change', (event) => {
    void patch({ diffMode: (event.target as HTMLSelectElement).value as DevboxDrafts['diffMode'] })
  })
  document.getElementById('diff-ignore')?.addEventListener('change', (event) => {
    void patch({ diffIgnore: (event.target as HTMLInputElement).value })
  })
  document.getElementById('only-changes')?.addEventListener('change', (event) => {
    void patch({ onlyChanges: (event.target as HTMLInputElement).checked })
  })
  document.getElementById('ignore-space')?.addEventListener('change', (event) => {
    void patch({ ignoreWhitespace: (event.target as HTMLInputElement).checked })
  })
  document.getElementById('copy-diff')?.addEventListener('click', () => copy(document.getElementById('diff-result')?.innerText ?? ''))
  document.getElementById('copy-summary')?.addEventListener('click', () => copy(document.getElementById('stack-result')?.innerText ?? ''))
  document.getElementById('codec-copy')?.addEventListener('click', () => copy(document.getElementById('codec-result')?.textContent ?? ''))
  const showSecret = (text: string): void => {
    const host = document.getElementById('secret-result')
    if (host) host.textContent = text
  }
  document.getElementById('do-password')?.addEventListener('click', () => {
    const length = Number((document.getElementById('secret-length') as HTMLInputElement).value)
    const includeSymbols = (document.getElementById('secret-symbols') as HTMLInputElement).checked
    void window.vault.generatePassword(length, includeSymbols).then((result) => showSecret(result.password))
  })
  document.getElementById('do-bcrypt')?.addEventListener('click', () => {
    void window.devbox.bcryptHash((document.getElementById('secret-input') as HTMLTextAreaElement).value).then(showSecret)
  })
  document.getElementById('do-bcrypt-check')?.addEventListener('click', () => {
    const password = (document.getElementById('secret-input') as HTMLTextAreaElement).value
    const hash = (document.getElementById('secret-key') as HTMLInputElement).value
    void window.devbox.bcryptVerify(password, hash).then((ok) => showSecret(ok ? '校验通过' : '校验不通过'))
  })
  const runCipher = (algorithm: 'aes' | 'des', direction: 'encrypt' | 'decrypt'): void => {
    const text = (document.getElementById('secret-input') as HTMLTextAreaElement).value
    const key = (document.getElementById('secret-key') as HTMLInputElement).value
    void window.devbox.cipher(algorithm, direction, text, key).then((result) => showSecret('text' in result ? result.text : 'cipher' in result ? result.cipher : result.error))
  }
  document.getElementById('do-aes-enc')?.addEventListener('click', () => runCipher('aes', 'encrypt'))
  document.getElementById('do-aes-dec')?.addEventListener('click', () => runCipher('aes', 'decrypt'))
  document.getElementById('do-des-enc')?.addEventListener('click', () => runCipher('des', 'encrypt'))
  document.getElementById('do-des-dec')?.addEventListener('click', () => runCipher('des', 'decrypt'))
  document.getElementById('save-prefixes')?.addEventListener('click', () => {
    const prefixes = (document.getElementById('prefixes') as HTMLInputElement).value.split(/[,，\s]+/)
    const base = state?.prefs ?? DEFAULT_PREFS
    void window.devbox.savePrefs({ ...base, packagePrefixes: prefixes }).then((prefs) => {
      if (state) state.prefs = prefs
    })
  })
  document.getElementById('save-zone')?.addEventListener('click', () => {
    const timeZone = (document.getElementById('time-zone') as HTMLInputElement).value
    const fontSize = Number((document.getElementById('font-size') as HTMLInputElement).value)
    const base = state?.prefs ?? DEFAULT_PREFS
    void window.devbox.savePrefs({ ...base, timeZone, fontSize }).then((prefs) => {
      if (!state) return
      state.prefs = prefs
      render()
    })
  })
  document.getElementById('time-now')?.addEventListener('click', () => {
    void patch({ timeInput: String(Date.now()), timeUnit: 'milliseconds' })
  })
  document.getElementById('time-input')?.addEventListener('change', (event) => void patch({ timeInput: (event.target as HTMLInputElement).value }))
  document.getElementById('time-unit')?.addEventListener('change', (event) => void patch({ timeUnit: (event.target as HTMLSelectElement).value as DevboxDrafts['timeUnit'] }))
  root.querySelectorAll<HTMLButtonElement>('[data-codec]').forEach((button) => {
    button.addEventListener('click', () => runCodecAction(button.dataset.codec ?? ''))
  })
  document.getElementById('codec-swap')?.addEventListener('click', () => {
    const output = document.getElementById('codec-result')?.textContent ?? ''
    const input = document.getElementById('codec-input') as HTMLTextAreaElement | null
    if (input) input.value = output
    void patch({ codecInput: output }).then(() => focusEditor('codec-input'))
  })
  document.getElementById('json-search')?.addEventListener('input', (event) => {
    searchQuery = (event.target as HTMLInputElement).value
    if (state) state.searchCursor = 0
    paintJson()
  })
  document.getElementById('search-next')?.addEventListener('click', () => jumpSearch(1))
  document.getElementById('search-prev')?.addEventListener('click', () => jumpSearch(-1))
  document.getElementById('keep-escape')?.addEventListener('change', (event) => {
    keepEscapes = (event.target as HTMLInputElement).checked
    paintJson()
  })
  document.getElementById('json-expand')?.addEventListener('click', () => {
    collapsed.clear()
    paintJson()
  })
  document.getElementById('json-collapse')?.addEventListener('click', () => {
    const parsed = analyzeJson(readJsonInput())
    collapsed.clear()
    if (parsed.tree) {
      for (const path of containerPaths(parsed.tree)) collapsed.add(path)
    }
    paintJson()
  })
  document.getElementById('json-copy')?.addEventListener('click', () => {
    const parsed = analyzeJson(readJsonInput())
    if (!parsed.tree) return setIssue('先输入合法 JSON')
    void navigator.clipboard.writeText(formatJson(parsed.tree, 2, keepEscapes)).then(() => setIssue('已复制格式化结果', 'ok'))
  })
  document.getElementById('json-full')?.addEventListener('click', () => {
    const panel = document.getElementById('panel-json')
    if (!panel) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void panel.requestFullscreen()
  })
  document.getElementById('json-java')?.addEventListener('click', () => {
    const parsed = analyzeJson(readJsonInput())
    if (!parsed.tree) return setIssue('先输入合法 JSON')
    void navigator.clipboard.writeText(jsonToJava(parsed.tree)).then(() => setIssue('已复制 Java 实体', 'ok'))
  })
  const jsonArea = document.getElementById('json-input') as HTMLTextAreaElement | null
  const jsonGutter = jsonArea?.parentElement?.querySelector('.gutter') ?? null
  jsonArea?.addEventListener('input', () => {
    if (jsonGutter) jsonGutter.textContent = lines(jsonArea.value)
  })
  jsonArea?.addEventListener('scroll', () => {
    if (jsonGutter instanceof HTMLElement) jsonGutter.scrollTop = jsonArea.scrollTop
  })
  const tree = document.getElementById('json-tree')
  tree?.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const toggle = target.closest<HTMLButtonElement>('[data-toggle]')
    if (toggle) {
      const path = toggle.dataset.toggle ?? '$'
      if (collapsed.has(path)) collapsed.delete(path)
      else collapsed.add(path)
      paintJson()
      return
    }
  })
  tree?.addEventListener('contextmenu', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const token = target.closest<HTMLElement>('.tok')
    const menu = document.getElementById('json-menu')
    if (!token || !menu) return
    event.preventDefault()
    menu.dataset.path = token.dataset.path ?? ''
    menu.dataset.copy = token.dataset.copy ?? ''
    menu.hidden = false
    menu.style.left = `${event.clientX}px`
    menu.style.top = `${event.clientY}px`
  })
  const menu = document.getElementById('json-menu')
  menu?.querySelector<HTMLButtonElement>('[data-menu="value"]')?.addEventListener('click', () => {
    copy(menu.dataset.copy ?? '')
    menu.hidden = true
  })
  menu?.querySelector<HTMLButtonElement>('[data-menu="path"]')?.addEventListener('click', () => {
    copy(menu.dataset.path ?? '')
    menu.hidden = true
  })
  document.addEventListener('click', (event) => {
    const current = document.getElementById('json-menu')
    if (!current || current.hidden) return
    if (event.target instanceof Node && current.contains(event.target)) return
    current.hidden = true
  })
  document.getElementById('jwt-decode')?.addEventListener('click', () => {
    const token = (document.getElementById('jwt-input') as HTMLTextAreaElement | null)?.value ?? ''
    const secret = (document.getElementById('jwt-secret') as HTMLInputElement | null)?.value ?? ''
    void inspectJwt(token, secret).then((view) => {
      const host = document.getElementById('jwt-result')
      if (!host) return
      host.textContent = 'error' in view ? view.error : `${view.note}\n算法 ${view.algorithm}\n\nheader\n${view.header}\n\npayload\n${view.payload}`
    })
  })
  document.getElementById('prev-diff')?.addEventListener('click', () => moveDiff(-1))
  document.getElementById('next-diff')?.addEventListener('click', () => moveDiff(1))
  root.querySelectorAll<HTMLButtonElement>('[data-file]').forEach((button) => {
    button.addEventListener('click', () => {
      const field = button.dataset.file as 'diffLeft' | 'diffRight'
      const encoding = state?.drafts.diffMode === 'properties' ? askEncoding() : 'utf8'
      void window.devbox.openFile(encoding).then((read) => {
        if (!read.ok) return setIssue(read.message)
        const current = state?.drafts[field] ?? ''
        if (current.trim() && !window.confirm('这一栏已有内容，要替换吗？')) return
        void patch({ [field]: read.text })
      })
    })
  })
  root.querySelectorAll<HTMLButtonElement>('[data-clear]').forEach((button) => {
    button.addEventListener('click', () => {
      const field = button.dataset.clear as keyof DevboxDrafts
      void window.devbox.clearField(field).then((drafts) => replaceDrafts(drafts, field === 'diffRight' ? 'diff-right' : 'diff-left'))
    })
  })
  const left = document.getElementById('diff-left') as HTMLTextAreaElement | null
  const right = document.getElementById('diff-right') as HTMLTextAreaElement | null
  left?.addEventListener('scroll', () => {
    if (right) right.scrollTop = left.scrollTop
  })
}

function askEncoding(): 'utf8' | 'latin1' {
  return window.confirm('properties 文件按 ISO-8859-1 打开？取消则按 UTF-8。') ? 'latin1' : 'utf8'
}

function bindText(id: string, field: keyof DevboxDrafts): void {
  document.getElementById(id)?.addEventListener('input', (event) => {
    const value = (event.target as HTMLTextAreaElement).value
    const limited = limitMessage(value)
    if (limited) {
      setIssue(limited)
      return
    }
    void patch({ [field]: value } as Partial<DevboxDrafts>)
  })
}

async function patch(partial: Partial<DevboxDrafts>): Promise<void> {
  const drafts = await window.devbox.patch(partial)
  applyDrafts(drafts)
}

function applyDrafts(drafts: DevboxDrafts): void {
  if (!state) return
  const sameView = state.drafts.tab === drafts.tab && state.drafts.jsonTool === drafts.jsonTool
  state.drafts = drafts
  if (!sameView) render()
  else paint()
}

function replaceDrafts(drafts: DevboxDrafts, focusId?: string): void {
  if (!state) return
  state.drafts = drafts
  render()
  focusEditor(focusId ?? visibleEditorId())
}

function visibleEditorId(): string {
  const tab = state?.drafts.tab
  if (tab === 'json') return 'json-input'
  if (tab === 'jwt') return 'jwt-input'
  if (tab === 'diff') return 'diff-left'
  if (tab === 'codec') return 'codec-input'
  if (tab === 'secret') return 'secret-input'
  if (tab === 'stack') return 'stack-input'
  return 'time-input'
}

function paint(): void {
  if (!state) return
  const mode = document.getElementById('diff-mode') as HTMLSelectElement | null
  if (mode) mode.value = state.drafts.diffMode
  const unit = document.getElementById('time-unit') as HTMLSelectElement | null
  if (unit) unit.value = state.drafts.timeUnit
  const kind = document.getElementById('codec-kind') as HTMLSelectElement | null
  if (kind) kind.value = state.drafts.codecKind
  paintJson()
  paintDiff()
  paintStack()
  paintTime()
}

function paintJson(): void {
  const issue = document.getElementById('json-issue')
  const tree = document.getElementById('json-tree')
  if (!issue || !tree || !state) return
  const source = readJsonInput()
  const gutter = document.getElementById('json-input')?.parentElement?.querySelector('.gutter')
  if (gutter) gutter.textContent = lines(source)
  if (!source.trim()) {
    issue.textContent = ''
    issue.classList.remove('ok')
    tree.textContent = ''
    setSearchCount(0, 0)
    return
  }
  const parsed = analyzeJson(source)
  const realIssues = parsed.issues.filter((item) => item.message !== '没有内容')
  issue.classList.remove('ok')
  issue.textContent = realIssues.map((item) => `第 ${item.line} 行第 ${item.column} 列 ${item.message}`).join('；')
  if (parsed.unwrapPreview) issue.textContent += `${issue.textContent ? '；' : ''}整段是字符串，可点「解开」`
  if (!parsed.tree) {
    tree.textContent = parsed.candidates.map((item, index) => `候选 ${index + 1}：${item.preview}`).join('\n')
    setSearchCount(0, 0)
    return
  }
  openMatchedPaths(parsed.tree, searchQuery, collapsed)
  const probe = renderJsonDocument(parsed.tree, { keepEscapes, query: searchQuery, current: 0, collapsed })
  if (probe.hits === 0 || state.searchCursor >= probe.hits || state.searchCursor < 0) state.searchCursor = 0
  const shown = state.searchCursor === 0
    ? probe
    : renderJsonDocument(parsed.tree, { keepEscapes, query: searchQuery, current: state.searchCursor, collapsed })
  tree.innerHTML = shown.html
  setSearchCount(shown.hits === 0 ? 0 : state.searchCursor + 1, shown.hits)
  tree.querySelector('mark.current')?.scrollIntoView({ block: 'nearest' })
}

function setSearchCount(current: number, total: number): void {
  const label = document.getElementById('search-count')
  if (label) label.textContent = total ? `${current} / ${total}` : ''
}

function readJsonInput(): string {
  return (document.getElementById('json-input') as HTMLTextAreaElement | null)?.value ?? state?.drafts.jsonInput ?? ''
}

function jumpSearch(step: number): void {
  if (!state) return
  const parsed = analyzeJson(readJsonInput())
  if (!parsed.tree) return
  openMatchedPaths(parsed.tree, searchQuery, collapsed)
  const view = renderJsonDocument(parsed.tree, { keepEscapes, query: searchQuery, current: 0, collapsed })
  if (view.hits === 0) return
  state.searchCursor = (state.searchCursor + step + view.hits) % view.hits
  paintJson()
  const current = document.querySelector('#json-tree mark.current')
  if (!current) return
  const selection = window.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.selectNodeContents(current)
  selection.removeAllRanges()
  selection.addRange(range)
}

function format(spaces: 2 | 4): void {
  const parsed = analyzeJson(readJsonInput())
  if (!parsed.tree) return
  void patch({ jsonInput: formatJson(parsed.tree, spaces, keepEscapes) })
}

async function send(field: 'diffLeft' | 'diffRight'): Promise<void> {
  const parsed = analyzeJson(state?.drafts.jsonInput ?? '')
  if (!parsed.tree) return setIssue('先确认一份能解析的 JSON')
  const incoming = formatJson(parsed.tree, 2)
  const current = state?.drafts[field] ?? ''
  if (current.trim() && !window.confirm('目标栏已有内容，要替换吗？')) return
  await patch({ [field]: incoming, diffMode: 'json', tab: 'diff' })
}

function paintDiff(): void {
  const host = document.getElementById('diff-result')
  if (!host || !state || state.drafts.tab !== 'diff') return
  const rules = state.drafts.diffIgnore.split(/[,，\n]/)
  if (state.drafts.diffMode === 'yaml-edit') {
    const report = yamlEditorReport(state.drafts.diffLeft)
    host.textContent = report.message
    return
  }
  if (state.drafts.diffMode === 'props-yaml') {
    host.textContent = propertiesToYaml(state.drafts.diffLeft)
    return
  }
  if (state.drafts.diffMode === 'text' || state.drafts.diffMode === 'code') {
    const outcome = diffText(state.drafts.diffLeft, state.drafts.diffRight, state.drafts.diffMode === 'code' || state.drafts.ignoreWhitespace)
    host.innerHTML = outcome.ok && outcome.mode === 'text' ? renderRows(outcome.rows.filter((row) => !state?.drafts.onlyChanges || row.kind !== 'equal')) : escapeHtml(outcome.ok ? '' : outcome.message)
    return
  }
  const outcome =
    state.drafts.diffMode === 'json'
      ? diffJson(state.drafts.diffLeft, state.drafts.diffRight, rules)
      : state.drafts.diffMode === 'yaml'
        ? diffYaml(state.drafts.diffLeft, state.drafts.diffRight)
        : diffProperties(state.drafts.diffLeft, state.drafts.diffRight)
  if (!outcome.ok) {
    host.textContent = outcome.message
    return
  }
  if (outcome.mode === 'text') return
  host.innerHTML = outcome.changes.map((change) => `<div class="${change.kind}">${escapeHtml(diffSummary([change]))}</div>`).join('') || '没有差异'
}

function renderRows(rows: TextRow[]): string {
  return rows
    .map((row, index) => `<div class="${row.kind}" data-diff="${index}">${escapeHtml(row.leftLine ? `${row.leftLine} ` : '')}${escapeHtml(row.left)} | ${escapeHtml(row.right)}</div>`)
    .join('')
}

function moveDiff(step: number): void {
  if (!state) return
  const nodes = [...document.querySelectorAll<HTMLElement>('#diff-result [data-diff]')]
  if (nodes.length === 0) return
  state.diffCursor = (state.diffCursor + step + nodes.length) % nodes.length
  nodes[state.diffCursor]?.scrollIntoView({ block: 'center' })
}

function paintStack(): void {
  const host = document.getElementById('stack-result')
  if (!host || !state || state.drafts.tab !== 'stack') return
  const source = (document.getElementById('stack-input') as HTMLTextAreaElement | null)?.value ?? state.drafts.stackInput
  host.textContent = explainLog(source, state.prefs.packagePrefixes)
}

function paintTime(): void {
  const host = document.getElementById('time-result')
  if (!host || !state || state.drafts.tab !== 'time') return
  const zone = state.prefs.timeZone || 'Asia/Shanghai'
  if (!state.drafts.timeInput.trim()) {
    host.textContent = ''
    return
  }
  if (/^\d{4}-/.test(state.drafts.timeInput.trim())) {
    const local = localToUtc(state.drafts.timeInput, zone)
    host.textContent = local.error ?? local.choices.map((choice) => choice.label).join('\n')
    if (local.warning) host.textContent += `\n${local.warning}`
    return
  }
  const converted = convertUnix(state.drafts.timeInput, state.drafts.timeUnit, zone)
  host.textContent = 'error' in converted ? converted.error : `单位 ${converted.unit}\nUTC ${converted.utc}\n北京 ${converted.beijing}\n${converted.selectedZone} ${converted.selected} ${converted.offset}\n整数秒 ${converted.integerSeconds}，舍弃毫秒 ${converted.discardedMs}`
}

function codecSource(): string {
  return (document.getElementById('codec-input') as HTMLTextAreaElement | null)?.value ?? ''
}

function showCodec(text: string): void {
  const host = document.getElementById('codec-result')
  if (host) host.textContent = text
}

function runCodecAction(action: string): void {
  const input = codecSource()
  const limited = limitMessage(input)
  if (limited && action !== 'uuid' && action !== 'guid') {
    showCodec(limited)
    return
  }
  if (state) state.drafts.codecInput = input
  if (action === 'url-enc') return showCodec(encodeUrlComponent(input))
  if (action === 'url-dec') {
    const result = decodeUrlComponent(input)
    return showCodec(result.ok ? result.text : `第 ${result.error.index} 位：${result.error.message}`)
  }
  if (action === 'form-enc') return showCodec(encodeForm(input))
  if (action === 'form-dec') {
    const result = decodeForm(input)
    return showCodec(result.ok ? result.text : `第 ${result.error.index} 位：${result.error.message}`)
  }
  if (action === 'b64-enc') return showCodec(encodeBase64(input, 'standard', true))
  if (action === 'b64-dec') {
    const decoded = decodeBase64(input, 'standard')
    return showCodec(decoded.ok ? (decoded.text ?? `二进制十六进制：${decoded.hex}`) : decoded.error.message)
  }
  if (action === 'json-enc') return showCodec(encodeJsonString(input, true))
  if (action === 'json-dec') {
    const result = decodeJsonString(input, 'full')
    return showCodec(result.ok ? result.text : result.error.message)
  }
  if (action === 'java-enc') return showCodec(encodeJavaString(input))
  if (action === 'java-dec') {
    const result = decodeJavaString(input)
    return showCodec(result.ok ? result.text : result.error.message)
  }
  if (action === 'b32-enc') return showCodec(encodeBase32(input))
  if (action === 'b32-dec') {
    const decoded = decodeBase32(input)
    return showCodec(decoded.ok ? decoded.text : decoded.message)
  }
  if (action === 'md5') {
    void window.devbox.md5(input).then(showCodec)
    return
  }
  if (action === 'unicode') return showCodec(toUnicodeEscapes(input))
  if (action === 'unicode-back') return showCodec(fromUnicodeEscapes(input))
  if (action === 'camel') return showCodec(snakeToCamel(input))
  if (action === 'snake') return showCodec(camelToSnake(input))
  if (action === 'morse') return showCodec(toMorse(input))
  if (action === 'morse-back') return showCodec(fromMorse(input))
  if (action === 'uuid') return showCodec(newUuid())
  if (action === 'guid') return showCodec(newGuid())
}

function focusEditor(id: string): void {
  window.setTimeout(() => {
    const area = document.getElementById(id) as HTMLTextAreaElement | null
    area?.focus()
  }, 0)
}

function focusVisibleEditor(): void {
  focusEditor(visibleEditorId())
}

function setIssue(message: string, tone: 'error' | 'ok' = 'error'): void {
  const issue = document.getElementById('json-issue')
  if (!issue) return
  issue.textContent = message
  issue.classList.toggle('ok', tone === 'ok')
}

function copy(text: string): void {
  void navigator.clipboard.writeText(text)
}

declare global {
  interface Window {
    devbox: {
      get: () => Promise<{ drafts: DevboxDrafts; prefs: DevboxPrefs }>
      patch: (patch: Partial<DevboxDrafts>) => Promise<DevboxDrafts>
      clearField: (field: keyof DevboxDrafts) => Promise<DevboxDrafts>
      undo: () => Promise<DevboxDrafts>
      clearAll: () => Promise<DevboxDrafts>
      savePrefs: (prefs: DevboxPrefs) => Promise<DevboxPrefs>
      openFile: (encoding: 'utf8' | 'latin1') => Promise<{ ok: true; text: string } | { ok: false; message: string }>
      md5: (text: string) => Promise<string>
      bcryptHash: (password: string) => Promise<string>
      bcryptVerify: (password: string, hash: string) => Promise<boolean>
      cipher: (
        algorithm: 'aes' | 'des',
        direction: 'encrypt' | 'decrypt',
        text: string,
        key: string
      ) => Promise<{ cipher: string } | { text: string } | { error: string }>
      onState: (handler: (payload: { drafts: DevboxDrafts; prefs: DevboxPrefs }) => void) => () => void
    }
  }
}

void window.devbox.get().then((payload) => {
  state = { drafts: payload.drafts, prefs: payload.prefs, diffCursor: 0, searchCursor: 0 }
  render()
})
window.devbox.onState((payload) => {
  if (!state) return
  const typing = document.activeElement instanceof HTMLTextAreaElement
  state.drafts = typing ? state.drafts : payload.drafts
  state.prefs = payload.prefs
  if (!typing) render()
})
