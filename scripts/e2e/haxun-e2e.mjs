// 超拼 iOA 自动填写端到端检查：node scripts/e2e/haxun-e2e.mjs
// 用 Electron 仿一个登录窗口和一个标题不同的仿冒窗口，跑真实的 haxun-fill.exe。
// 只用临时凭据条目和假账号，结束时删除；会在屏幕角落短暂出现两个小窗口。
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, copyFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(import.meta.url)
const electronPath = require('electron')
const work = mkdtempSync(join(tmpdir(), 'mypocket-haxun-e2e-'))
const helperSrc = join(root, 'resources/haxun-fill/haxun-fill.exe')
const helper = join(work, 'haxun-fill.exe')
if (!existsSync(helperSrc)) {
  console.error('missing helper; run npm run build:haxun-helper first')
  process.exit(1)
}
copyFileSync(helperSrc, helper)
const target = `MyPocket/ioa-e2e-${process.pid}`
const account = 'e2e@example.com'
const password = 'Fake-Only-123'
const totp = '424242'
const title = '超拼iOA零信任'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const results = []
const check = (name, ok, detail) => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` — ${JSON.stringify(detail)}`}`)
}

const runOnce = (op, input = '', extra = []) =>
  spawnSync(helper, ['-Op', op, '-Target', target, ...extra], {
    input,
    encoding: 'utf8',
    windowsHide: true
  })

function startClient(withCode = false) {
  const statePath = join(work, `client-${Date.now()}.json`)
  const mainJs = join(work, `client-${Date.now()}.cjs`)
  const inputs = withCode
    ? `<input aria-label="动态验证码" type="text">`
    : `<input aria-label="公司邮箱" type="email"><input aria-label="账号密码" type="password">`
  const page = (pageTitle) =>
    'data:text/html;charset=utf-8,' +
    encodeURIComponent(`<title>${pageTitle}</title>${inputs}`)
  writeFileSync(
    mainJs,
    `const { app, BrowserWindow } = require('electron')
app.commandLine.appendSwitch('enable-features', 'UiaProvider')
app.commandLine.appendSwitch('force-renderer-accessibility')
const { writeFileSync } = require('fs')
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  const make = async (t, x) => {
    const win = new BrowserWindow({ x, y: 40, width: 360, height: 160, show: false, skipTaskbar: true })
    await win.loadURL(${JSON.stringify(page('__TITLE__'))}.replace('__TITLE__', encodeURIComponent(t)))
    win.setTitle(t)
    win.on('page-title-updated', (e) => e.preventDefault())
    win.showInactive()
    return win
  }
  const real = await make(${JSON.stringify(title)}, 20)
  const fake = await make(${JSON.stringify(title + '（仿冒）')}, 400)
  const read = (w) => w.webContents.executeJavaScript("[...document.querySelectorAll('input')].map(i => i.value)")
  setInterval(async () => {
    writeFileSync(${JSON.stringify(statePath)}, JSON.stringify({ real: await read(real), fake: await read(fake) }))
  }, 300)
})
`
  )
  const child = spawn(electronPath, [mainJs], { stdio: 'ignore' })
  return {
    child,
    async state() {
      for (let i = 0; i < 50; i++) {
        if (existsSync(statePath)) {
          try {
            return JSON.parse(readFileSync(statePath, 'utf8'))
          } catch {}
        }
        await sleep(200)
      }
      return null
    }
  }
}

function watch(extra, parentPid = process.pid) {
  const child = spawn(
    helper,
    [
      '-Op',
      'watch',
      '-Target',
      target,
      '-ParentPid',
      String(parentPid),
      '-IntervalMs',
      '500',
      ...extra
    ],
    { windowsHide: true }
  )
  const phases = []
  let out = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    out += chunk
    for (const line of chunk.split(/\r?\n/)) {
      try {
        phases.push(JSON.parse(line).phase)
      } catch {}
    }
  })
  let err = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => (err += chunk))
  return { child, phases, output: () => out, errors: () => err }
}

async function waitFor(fn, ms) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await fn()) return true
    await sleep(250)
  }
  return false
}

let client
try {
  check('helper binary exists in resources', existsSync(helperSrc), helperSrc)

  const save = runOnce('save', `${account}\n${Buffer.from(password, 'utf8').toString('base64')}\n`)
  check('save stores the login', save.status === 0, save.stderr)
  const query = runOnce('query')
  check(
    'query reports the account without the password',
    /"saved":true/.test(query.stdout) && query.stdout.includes(account) && !query.stdout.includes(password),
    query.stdout
  )

  client = startClient(false)
  await client.state()

  const wrongPath = watch([
    '-ClientPath',
    'C:\\Program Files\\HaxunVPN\\haxun-ui.exe',
    '-WindowClass',
    'Chrome_WidgetWin_1',
    '-WindowTitle',
    title
  ])
  await sleep(4000)
  wrongPath.child.kill()
  let state = await client.state()
  check(
    'a same-titled window from another executable is not filled',
    state.real.every((v) => v === '') && wrongPath.phases.includes('no-client'),
    { state, phases: wrongPath.phases }
  )

  const wrongTitle = watch([
    '-ClientPath',
    electronPath,
    '-WindowClass',
    'Chrome_WidgetWin_1',
    '-WindowTitle',
    '别的窗口'
  ])
  await sleep(4000)
  wrongTitle.child.kill()
  state = await client.state()
  check(
    'a window with a different title is not filled',
    state.real.every((v) => v === '') && state.fake.every((v) => v === ''),
    state
  )

  const good = watch([
    '-ClientPath',
    electronPath,
    '-WindowClass',
    'Chrome_WidgetWin_1',
    '-WindowTitle',
    title
  ])
  const filled = await waitFor(() => good.phases.includes('filled'), 20000)
  await sleep(800)
  state = await client.state()
  check(
    'the matching login window gets the email and password',
    filled && state.real[0] === account && state.real[1] === password,
    { phases: good.phases, state, err: good.errors().slice(0, 600) }
  )
  check('the look-alike window stays empty', state.fake.every((v) => v === ''), state)
  await sleep(1500)
  check(
    'a filled form is left alone afterwards',
    good.phases.at(-1) === 'present' || good.phases.at(-1) === 'filled',
    good.phases
  )
  check('helper output never contains the password', !good.output().includes(password), 'leaked')
  good.child.kill()
  client.child.kill()

  client = startClient(true)
  await client.state()
  const codeTick = runOnce(
    'tick',
    `${totp}\n`,
    ['-ClientPath', electronPath, '-WindowClass', 'Chrome_WidgetWin_1', '-WindowTitle', title]
  )
  const codeOk = await waitFor(async () => {
    const current = await client.state()
    return current?.real?.[0] === totp
  }, 8000)
  state = await client.state()
  check(
    'the MFA page gets the totp code and does not need a click',
    codeTick.status === 0 && /code-filled/.test(codeTick.stdout) && codeOk && state.fake.every((v) => v === ''),
    { stdout: codeTick.stdout, stderr: codeTick.stderr, state }
  )
  check('totp is not echoed in helper output', !codeTick.stdout.includes(totp), codeTick.stdout)

  const parent = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1500)'])
  const orphan = watch(
    ['-ClientPath', electronPath, '-WindowClass', 'Chrome_WidgetWin_1', '-WindowTitle', '别的窗口'],
    parent.pid
  )
  const exited = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 15000)
    orphan.child.on('exit', () => {
      clearTimeout(timer)
      resolve(true)
    })
  })
  check('watcher exits after Private Pocket goes away', exited, 'still running')
} finally {
  client?.child.kill()
  const forget = runOnce('forget')
  const after = runOnce('query')
  check('forget removes the stored login', forget.status === 0 && /"saved":false/.test(after.stdout), after.stdout)
  rmSync(work, { recursive: true, force: true })
}

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed > 0 ? 1 : 0)
