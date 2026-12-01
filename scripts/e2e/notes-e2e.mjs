// 备忘录富文本端到端检查：npm run build 之后执行 node scripts/e2e/notes-e2e.mjs
// 用临时数据目录，不读写真实备忘录；系统浏览器打开被替换成记录。
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(import.meta.url)
const electronPath = require('electron')
const port = 9300 + Math.floor(Math.random() * 500)
const dataDir = mkdtempSync(join(tmpdir(), 'mypocket-notes-e2e-'))
const harness = join(root, 'out', 'e2e', 'harness.js')

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

mkdirSync(join(dataDir, 'notes'), { recursive: true })
writeFileSync(
  join(dataDir, 'notes', 'notes.json'),
  JSON.stringify({
    version: 1,
    notes: [
      {
        id: 'legacy',
        title: '旧笔记',
        body: '第一行\n\n  缩进\t制表\n<b>不是标签</b> & <script>x</script>',
        groupId: '',
        pinned: false,
        status: 'todo',
        createdAt: 1,
        updatedAt: 2
      }
    ]
  })
)

await build({
  entryPoints: [join(root, 'scripts', 'e2e', 'notes-harness.ts')],
  outfile: harness,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  logLevel: 'error'
})

const child = spawn(electronPath, [harness], {
  env: { ...process.env, MYPOCKET_E2E_DATA: dataDir, MYPOCKET_E2E_PORT: String(port), ELECTRON_RENDERER_URL: '' },
  stdio: 'ignore'
})

async function targets() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const pages = list.filter((item) => item.type === 'page' && item.url.includes('/notes/index.html'))
      if (pages.length >= 2) return pages
    } catch {}
    await sleep(250)
  }
  throw new Error('notes windows did not start')
}

function connect(wsUrl) {
  const socket = new WebSocket(wsUrl)
  let id = 0
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  })
  const ready = new Promise((resolve) => socket.addEventListener('open', resolve))
  const send = async (method, params = {}) => {
    await ready
    id += 1
    const current = id
    return new Promise((resolve) => {
      pending.set(current, resolve)
      socket.send(JSON.stringify({ id: current, method, params }))
    })
  }
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (response.result?.exceptionDetails) {
      throw new Error(response.result.exceptionDetails.exception?.description ?? response.result.exceptionDetails.text)
    }
    return response.result?.result?.value
  }
  const key = async (keyName, code, modifiers, text) => {
    const vk = keyName.toUpperCase().charCodeAt(0)
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: keyName, code, modifiers, windowsVirtualKeyCode: vk })
    if (text) await send('Input.dispatchKeyEvent', { type: 'char', text, modifiers })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, modifiers, windowsVirtualKeyCode: vk })
  }
  const click = async (x, y, modifiers = 0) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers })
  }
  return { send, evaluate, key, click, close: () => socket.close() }
}

const helpers = `
  window.__ed = () => document.querySelector('.ProseMirror')?.editor;
  window.__wait = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } return null; };
  window.__marks = (text) => { const out = []; const walk = (n) => { if (n.type === 'text' && n.text.includes(text)) out.push(...(n.marks ?? []).map(m => m.type + (m.attrs?.color ? ':' + m.attrs.color : '') + (m.attrs?.href ? ':' + m.attrs.href : ''))); (n.content ?? []).forEach(walk); }; walk(window.__ed().getJSON()); return out.sort(); };
  window.__paste = (data) => { const dt = new DataTransfer(); for (const [type, value] of Object.entries(data)) { if (type === 'files') value.forEach(f => dt.items.add(f)); else dt.setData(type, value); } const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector('.ProseMirror').dispatchEvent(ev); };
  window.__selectText = (text) => { const ed = window.__ed(); let from = -1; ed.state.doc.descendants((node, pos) => { if (from < 0 && node.isText && node.text.includes(text)) from = pos + node.text.indexOf(text); }); ed.commands.setTextSelection({ from, to: from + text.length }); ed.view.focus(); return from; };
  window.__endParagraph = () => { const ed = window.__ed(); ed.chain().focus('end').createParagraphNear().run(); ed.commands.focus('end'); ed.view.dispatch(ed.state.tr.setStoredMarks([])); };
  true;
`

let exitCode = 0
try {
  const pages = await targets()
  const popout = connect(pages.find((page) => !page.url.includes('embed=1')).webSocketDebuggerUrl)
  const embedded = connect(pages.find((page) => page.url.includes('embed=1')).webSocketDebuggerUrl)

  const p = popout
  for (const page of [popout, embedded]) {
    for (let i = 0; i < 80 && (await page.evaluate(`document.readyState`).catch(() => '')) !== 'complete'; i += 1) await sleep(100)
    await page.evaluate(helpers)
  }
  await p.evaluate(`window.__wait(() => document.querySelector('[data-action="edit"]'))`)

  // 旧纯文本备忘录：列表摘要、打开编辑都按原文显示
  const preview = await p.evaluate(`document.querySelector('.card .body')?.textContent`)
  check('legacy preview shows raw text', preview === '第一行\n\n  缩进\t制表\n<b>不是标签</b> & <script>x</script>', JSON.stringify(preview))
  await p.evaluate(`document.querySelector('[data-action="edit"][data-id="legacy"]').click(); window.__wait(() => window.__ed())`)
  await p.evaluate(helpers)
  const legacyText = await p.evaluate(`window.__ed().getText({ blockSeparator: '\\n' })`)
  check('legacy note opens losslessly', legacyText === '第一行\n\n  缩进\t制表\n<b>不是标签</b> & <script>x</script>', JSON.stringify(legacyText))
  check('legacy text is not parsed as HTML', await p.evaluate(`!document.querySelector('.rt-content b, .rt-content script')`))

  // 快捷键
  await p.evaluate(`window.__endParagraph(); window.__ed().commands.insertContent('快捷键测试'); window.__selectText('快捷键测试')`)
  await p.key('b', 'KeyB', 2)
  await p.key('i', 'KeyI', 2)
  await p.key('u', 'KeyU', 2)
  const shortcutMarks = await p.evaluate(`window.__marks('快捷键测试')`)
  check('Ctrl+B/I/U apply bold, italic, underline', JSON.stringify(shortcutMarks) === JSON.stringify(['bold', 'italic', 'underline']), JSON.stringify(shortcutMarks))

  // 工具栏按钮
  const toolbarResult = await p.evaluate(`(async () => {
    const ed = window.__ed();
    const btn = (id) => document.querySelector('[data-rt="' + id + '"]').click();
    const out = {};
    window.__endParagraph(); ed.commands.insertContent('删除线'); window.__selectText('删除线'); btn('strike'); out.strike = window.__marks('删除线');
    window.__selectText('删除线'); btn('code'); out.code = window.__marks('删除线');
    window.__endParagraph(); ed.commands.insertContent('大标题'); btn('h1'); out.h1 = ed.isActive('heading', { level: 1 });
    window.__endParagraph(); btn('h2'); ed.commands.insertContent('小标题'); out.h2 = ed.isActive('heading', { level: 2 }); btn('h2');
    window.__endParagraph(); btn('bullet'); ed.commands.insertContent('无序'); out.bullet = ed.isActive('bulletList'); btn('bullet');
    window.__endParagraph(); btn('ordered'); ed.commands.insertContent('有序'); out.ordered = ed.isActive('orderedList'); btn('ordered');
    window.__endParagraph(); btn('task'); ed.commands.insertContent('待办项'); out.task = ed.isActive('taskList');
    const box = document.querySelector('.rt-content ul[data-type="taskList"] input[type="checkbox"]'); box.click(); out.checked = ed.getJSON().content.some(n => n.type === 'taskList' && n.content[0].attrs.checked === true); btn('task');
    window.__endParagraph(); btn('quote'); ed.commands.insertContent('引用'); out.quote = ed.isActive('blockquote'); btn('quote');
    window.__endParagraph(); btn('codeBlock'); ed.commands.insertContent('let x = 1'); out.codeBlock = ed.isActive('codeBlock'); btn('codeBlock');
    window.__endParagraph(); btn('hr'); out.hr = ed.getJSON().content.some(n => n.type === 'horizontalRule');
    window.__endParagraph(); ed.commands.insertContent('上色'); window.__selectText('上色');
    btn('colors'); document.querySelector('[data-rt-color="red"]').click(); btn('colors'); document.querySelector('[data-rt-hl="yellow"]').click(); out.color = window.__marks('上色');
    return out;
  })()`)
  check('strike button', JSON.stringify(toolbarResult.strike) === '["strike"]', JSON.stringify(toolbarResult.strike))
  check('inline code button', toolbarResult.code.includes('code'), JSON.stringify(toolbarResult.code))
  for (const name of ['h1', 'h2', 'bullet', 'ordered', 'task', 'checked', 'quote', 'codeBlock', 'hr']) {
    check(`toolbar ${name}`, toolbarResult[name] === true)
  }
  check('text color and highlight presets', JSON.stringify(toolbarResult.color) === '["noteColor:red","noteHighlight:yellow"]', JSON.stringify(toolbarResult.color))

  // 链接：输入框、拒绝 javascript:、Ctrl+点击交给系统浏览器
  const linkResult = await p.evaluate(`(async () => {
    const ed = window.__ed();
    window.__endParagraph(); ed.commands.insertContent('官网'); window.__selectText('官网');
    document.querySelector('[data-rt="link"]').click();
    const input = document.querySelector('[data-rt-link-input]');
    input.value = 'javascript:alert(1)'; document.querySelector('[data-rt-link-apply]').click();
    const blocked = window.__marks('官网').length === 0 && document.getElementById('editor-error').textContent.includes('链接');
    input.value = 'example.com/a?b=1'; document.querySelector('[data-rt-link-apply]').click();
    return { blocked, marks: window.__marks('官网') };
  })()`)
  check('javascript: link rejected', linkResult.blocked)
  check('link added with https', JSON.stringify(linkResult.marks) === '["link:https://example.com/a?b=1"]', JSON.stringify(linkResult.marks))
  const rect = await p.evaluate(`(() => { const a = [...document.querySelectorAll('.rt-content a')].find(x => x.textContent === '官网'); a.scrollIntoView(); const r = a.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`)
  await p.click(rect.x, rect.y, 0)
  await sleep(300)
  check('plain click does not open the link', !existsSync(join(dataDir, 'opened.json')))
  await p.click(rect.x, rect.y, 2)
  await sleep(500)
  const opened = existsSync(join(dataDir, 'opened.json')) ? JSON.parse(readFileSync(join(dataDir, 'opened.json'), 'utf8')) : []
  check('Ctrl+click opens in the system browser', opened.includes('https://example.com/a?b=1'), JSON.stringify(opened))
  check('page did not navigate', await p.evaluate(`location.protocol === 'file:' && location.pathname.endsWith('/notes/index.html')`))

  // 粘贴：网页 / Word 的 HTML 要洗干净，保留基本格式
  const pasteResult = await p.evaluate(`(async () => {
    const ed = window.__ed();
    window.__endParagraph();
    window.__paste({
      'text/html': '<meta charset="utf-8"><p>前言</p><style>p{color:red}</style><h2 style="font-size:40px" onclick="alert(1)">网页标题</h2><p class="MsoNormal" style="mso-line-height-rule:exactly"><b>网页粗体</b><o:p></o:p> <a href="javascript:alert(1)" onmouseover="alert(2)">坏链接</a> <a href="https://good.example/x">好链接</a></p><script>window.__pwned = 1</script><iframe src="https://evil.example"></iframe><img src="https://tracker.example/p.gif" onerror="window.__pwned = 2"><ul><li>项目一</li></ul><span style="color:#ff0000;font-family:Wingdings">红字</span>',
      'text/plain': '网页标题 网页粗体'
    });
    await new Promise(r => setTimeout(r, 300));
    const json = JSON.stringify(ed.getJSON());
    return {
      pwned: window.__pwned ?? 0,
      heading: ed.getJSON().content.some(n => n.type === 'heading' && JSON.stringify(n).includes('网页标题')),
      bold: window.__marks('网页粗体'),
      bad: window.__marks('坏链接'),
      good: window.__marks('好链接'),
      list: json.includes('项目一'),
      leaks: /javascript|onclick|onerror|onmouseover|iframe|pwned|tracker|Wingdings|mso/i.test(json),
      domLeaks: !!document.querySelector('.rt-content [style], .rt-content [onclick], .rt-content iframe, .rt-content script, .rt-content img[src^="http"]')
    };
  })()`)
  check('pasted HTML keeps heading, bold, list, safe link', pasteResult.heading && pasteResult.bold.includes('bold') && pasteResult.list && pasteResult.good.includes('link:https://good.example/x'), JSON.stringify(pasteResult))
  check('pasted HTML drops scripts, events, iframe, remote image, javascript: link', pasteResult.pwned === 0 && !pasteResult.leaks && !pasteResult.domLeaks && pasteResult.bad.length === 0, JSON.stringify(pasteResult))

  // Ctrl+Shift+V 纯文本
  const plainResult = await p.evaluate(`(async () => {
    const ed = window.__ed();
    window.__endParagraph();
    document.querySelector('.ProseMirror').dispatchEvent(new KeyboardEvent('keydown', { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, bubbles: true }));
    window.__paste({ 'text/html': '<b>纯文本粘贴</b><a href="https://x.example">链</a>', 'text/plain': '纯文本粘贴链' });
    await new Promise(r => setTimeout(r, 200));
    return { marks: window.__marks('纯文本粘贴'), text: ed.getText().includes('纯文本粘贴链') };
  })()`)
  check('Ctrl+Shift+V pastes plain text', plainResult.text && plainResult.marks.length === 0, JSON.stringify(plainResult))

  // 图片：截图粘贴、超大图压缩到 1 MB 以内
  const imageResult = await p.evaluate(`(async () => {
    const ed = window.__ed();
    const makeFile = async (w, h, noisy) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
      if (noisy) { const img = g.createImageData(w, h); for (let i = 0; i < img.data.length; i++) img.data[i] = Math.random() * 255; g.putImageData(img, 0, 0); }
      else { g.fillStyle = '#3e5c76'; g.fillRect(0, 0, w, h); }
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      return new File([blob], 'shot.png', { type: 'image/png' });
    };
    window.__endParagraph();
    const small = await makeFile(320, 200, false);
    window.__paste({ files: [small] });
    await window.__wait(() => ed.getJSON().content.filter(n => n.type === 'image').length >= 1, 8000);
    const big = await makeFile(4000, 3000, true);
    const before = big.size;
    window.__paste({ files: [big] });
    await window.__wait(() => ed.getJSON().content.filter(n => n.type === 'image').length >= 2, 15000);
    const images = ed.getJSON().content.filter(n => n.type === 'image').map(n => n.attrs.src);
    const bytes = (src) => Math.floor(src.split(',')[1].length * 3 / 4);
    return { count: images.length, jpeg: images.every(s => s.startsWith('data:image/jpeg;base64,')), sizes: images.map(bytes), before };
  })()`)
  check('pasted screenshot becomes an image', imageResult.count === 2 && imageResult.jpeg, JSON.stringify({ ...imageResult, sizes: imageResult.sizes }))
  check('large image compressed under 1 MB', imageResult.sizes.every((size) => size <= 1024 * 1024) && imageResult.before > 1024 * 1024, JSON.stringify(imageResult))

  // 窗口不能被页面带走
  const nav = await p.evaluate(`(async () => { const w = window.open('https://example.org/popup'); location.href = 'https://example.net/'; await new Promise(r => setTimeout(r, 600)); return { popup: w === null, href: location.protocol }; })()`)
  check('window.open denied', nav.popup)
  check('external navigation blocked', nav.href === 'file:')
  const openedAfter = JSON.parse(readFileSync(join(dataDir, 'opened.json'), 'utf8'))
  check('window.open link handed to system browser', openedAfter.includes('https://example.org/popup'), JSON.stringify(openedAfter))

  if (process.env.E2E_SHOT) {
    await p.evaluate(`document.querySelector('.rt-mount').scrollTop = 0; document.querySelector('[data-rt="colors"]').click(); true`)
    const shot = await p.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(process.env.E2E_SHOT, Buffer.from(shot.result.data, 'base64'))
    await p.evaluate(`document.querySelector('[data-rt="colors"]').click(); true`)
  }

  // 保存后磁盘里是清洗过的文档，列表用纯文本摘要
  const saveState = await p.evaluate(`(async () => {
    const before = document.getElementById('editor')?.open;
    document.querySelector('#editor-form button[type="submit"]').click();
    await window.__wait(() => !document.getElementById('editor')?.open, 4000);
    return { before, after: document.getElementById('editor')?.open, error: document.getElementById('editor-error')?.textContent };
  })()`)
  check('save closes the editor without error', saveState.before === true && saveState.after === false, JSON.stringify(saveState))
  await sleep(300)
  const allStored = JSON.parse(readFileSync(join(dataDir, 'notes', 'notes.json'), 'utf8')).notes
  if (process.env.E2E_DEBUG) console.log(JSON.stringify(allStored.map((note) => ({ id: note.id, keys: Object.keys(note), updatedAt: note.updatedAt }))), JSON.stringify(saveState))
  const stored = allStored.find((note) => note.id === 'legacy')
  const storedJson = JSON.stringify(stored.doc ?? null)
  check('saved as a rich document', stored.doc?.type === 'doc' && storedJson.includes('noteHighlight'))
  check('saved body is plain text summary', stored.body.startsWith('第一行\n\n  缩进\t制表\n<b>不是标签</b>') && stored.body.includes('☐ 待办项') === false && stored.body.includes('待办项') && stored.body.includes('[图片]'), JSON.stringify(stored.body.slice(0, 120)))
  check('saved document has no unsafe content', !/javascript|onclick|onerror|onmouseover|iframe|"type":"script"|tracker|style|mso/i.test(storedJson.replace(/data:image\/jpeg;base64,[A-Za-z0-9+/=]+/g, '')))
  const listState = await p.evaluate(`(async () => { await window.__wait(() => document.querySelector('.card .body')); document.getElementById('note-search').value = '网页粗体'; document.getElementById('note-search').dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 100)); return { cards: document.querySelectorAll('.card').length, preview: document.querySelector('.card .body')?.textContent ?? '', html: document.querySelector('.card .body')?.innerHTML ?? '' }; })()`)
  check('search finds rich text by plain content', listState.cards === 1)
  check('list preview is escaped plain text', !listState.html.includes('<b>') && listState.preview.includes('<b>不是标签</b>'))

  // 内嵌（主窗口里打开）和弹出窗口一样能编辑
  const e = embedded
  await e.evaluate(`window.__wait(() => document.getElementById('add-note'))`)
  await e.evaluate(helpers)
  check('embedded page shows embed bar', await e.evaluate(`!!document.querySelector('.embed-bar, [class*="embed"]')`))
  await e.evaluate(`document.getElementById('add-note').click(); window.__wait(() => window.__ed())`)
  await e.evaluate(helpers)
  await e.evaluate(`document.getElementById('note-title').value = '内嵌新建'; window.__ed().commands.focus('end'); window.__ed().commands.insertContent('内嵌粗体'); window.__selectText('内嵌粗体')`)
  await e.key('b', 'KeyB', 2)
  await e.evaluate(`document.querySelector('[data-rt="task"]').click()`)
  check('embedded Ctrl+B works', JSON.stringify(await e.evaluate(`window.__marks('内嵌粗体')`)) === '["bold"]')
  await e.evaluate(`document.querySelector('#editor-form button[type="submit"]').click(); window.__wait(() => !document.getElementById('editor')?.open, 4000)`)
  await sleep(300)
  const embeddedNote = JSON.parse(readFileSync(join(dataDir, 'notes', 'notes.json'), 'utf8')).notes.find((note) => note.title === '内嵌新建')
  check('embedded save stored rich note', embeddedNote?.body.trimEnd() === '☐ 内嵌粗体' && JSON.stringify(embeddedNote.doc).includes('"bold"'), JSON.stringify(embeddedNote?.doc))

  popout.close()
  embedded.close()
} catch (error) {
  check('e2e run', false, error instanceof Error ? error.stack : String(error))
} finally {
  child.kill()
  await sleep(500)
  rmSync(dataDir, { recursive: true, force: true })
  rmSync(dirname(harness), { recursive: true, force: true })
  const failed = results.filter((item) => !item.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  exitCode = failed.length > 0 ? 1 : 0
  process.exit(exitCode)
}
