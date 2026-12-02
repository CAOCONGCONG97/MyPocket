import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const settingsDir = join(__dirname, '../src/renderer/settings')
const html = readFileSync(join(settingsDir, 'index.html'), 'utf8')
const script = readFileSync(join(settingsDir, 'main.ts'), 'utf8')

describe('pocket home entries', () => {
  it('shows a card for every tool, including the clipboard', () => {
    const cards = [...html.matchAll(/class="entry-card" id="(\w+)"/g)].map((match) => match[1])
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
    expect(html).toContain('<strong>助手</strong>')
    expect(html).toContain('<strong>备份</strong>')
    expect(html).toContain('<strong>密码</strong>')
    expect(html).toContain('<strong>开发</strong>')
    expect(html).not.toContain('<strong>超拼 iOA</strong>')
    expect(html).not.toContain('class="home-actions"')
    expect(script).toContain('haxunSave')
    expect(html).not.toContain('type="text" id="haxunPassword"')
  })
})
