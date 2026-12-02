import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const settingsDir = join(__dirname, '../src/renderer/settings')
const html = readFileSync(join(settingsDir, 'index.html'), 'utf8')
const script = readFileSync(join(settingsDir, 'main.ts'), 'utf8')
const css = readFileSync(join(settingsDir, 'style.css'), 'utf8')

describe('pocket home entries', () => {
  it('shows a card for every tool, including the clipboard', () => {
    const cards = [...html.matchAll(/class="entry-card"[^>]*id="(\w+)"/g)].map((match) => match[1])
    expect(cards).toEqual([
      'openAuthenticator',
      'openHaxun',
      'openVault',
      'openNotes',
      'openClipboard',
      'openDevbox',
      'openBackup',
      'openRestSettings'
    ])
    for (const id of cards) {
      expect(script).toContain(`getElementById('${id}')`)
    }
    expect(html).toContain('data-tool-id="authenticator"')
    expect(html).toContain('<strong>助手</strong>')
    expect(html).toContain('<strong>备份</strong>')
    expect(html).toContain('<strong>密码</strong>')
    expect(html).toContain('<strong>开发</strong>')
    expect(html).toContain('联网数据')
    expect(html).toContain('id="homeAside"')
    expect(html).toContain('id="toolsManageBtn"')
    expect(html).not.toContain('本地优先')
    expect(html).not.toContain('本地 · 离线')
    expect(html).not.toContain('class="badge"')
    expect(html).not.toContain('id="restStatus"')
    expect(html).not.toContain('id="vaultStatus"')
    expect(html).not.toContain('class="status-lines"')
    expect(html).not.toContain('<strong>超拼 iOA</strong>')
    expect(html).not.toContain('class="home-actions"')
    expect(script).toContain('haxunSave')
    expect(script).toContain('homeToolsSave')
    expect(html).not.toContain('type="text" id="haxunPassword"')
    expect(css).toContain('max-width: min(1100px, 100%)')
  })
})
