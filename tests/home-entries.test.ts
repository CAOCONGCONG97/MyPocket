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
      'openRestSettings'
    ])
    for (const id of cards) {
      expect(script).toContain(`getElementById('${id}')`)
    }
    expect(script).toContain('haxunSave')
    expect(html).not.toContain('type="text" id="haxunPassword"')
  })
})
