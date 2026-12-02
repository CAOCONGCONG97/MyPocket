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
      'openRestSettings',
      'openFood'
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
    expect(html).toContain('常用工具')
    expect(html).toContain('id="allToolsToggle"')
    expect(html).toContain('查看全部')
    expect(html).toContain('延后 10 分钟')
    expect(html).toContain('home-feed-refresh')
    expect(html).toContain('id="allToolsToggle"')
    expect(html).not.toContain('今日下一件事')
    expect(html).not.toContain('id="homeNextCard"')
    expect(html).not.toContain('本地优先')
    expect(html).not.toContain('本地 · 离线')
    expect(html).not.toContain('class="badge"')
    expect(html).not.toContain('id="restStatus"')
    expect(html).not.toContain('id="vaultStatus"')
    expect(html).not.toContain('class="status-lines"')
    expect(script).toContain('haxunSave')
    expect(script).toContain('homeToolsSave')
    expect(script).toContain('homeHotkeysSave')
    expect(script).toContain('pocketExtendWork')
    expect(script).not.toContain('pickTodayNextAction')
    expect(html).not.toContain('type="text" id="haxunPassword"')
    expect(css).toContain('max-width: min(1100px, 100%)')
    expect(css).toContain('.home-tools-fold:hover')
    expect(css).toContain('grid-template-columns: repeat(4, minmax(0, 1fr))')
    expect(css).toContain('font-size: 48px')
    expect(css).toContain('.home-grid.is-collapsed')
    expect(script).toContain("allToolsToggle.textContent = allToolsOpen ? '收起全部工具' : '展开全部工具'")
    expect(script).not.toContain('pinnedCount === 0 && !allToolsOpen')
    expect(html).toContain('id="toolsManageDialog" class="pocket-dialog"')
    expect(html).toContain('class="tools-manage-form"')
    expect(html).toContain('class="tools-manage-list"')
    expect(css).toContain('#toolsManageDialog')
    expect(css).toContain('border: none')
    expect(css).toContain('.tools-manage-actions')
    expect(css).toContain('grid-template-columns: minmax(78px, 0.85fr) minmax(110px, 1.35fr) auto')
    expect(html).toContain('class="almanac-layout"')
    expect(html).toContain('id="almanacDetailPane"')
    expect(html).toContain('id="almanacDetailGanzhi"')
    expect(css).toContain('.almanac-layout')
    expect(css).toContain('.almanac-detail-pane')
    expect(script).toContain('buildAlmanacDayDetail')
    expect(script).toContain('cell.subText')
    expect(html).toContain('id="almanacDetailYi"')
    expect(html).toContain('id="almanacDetailJi"')
    expect(script).toContain('almanacGetDay')
    expect(css).toContain('.almanac-yiji')
    expect(html).toContain('id="almanacHistory"')
    expect(html).toContain('历史上的今天')
    expect(html).toContain('id="almanacDetailHolidayTag"')
    expect(script).toContain('timelessqHolidays')
    expect(script).toContain('timelessqHistory')
    expect(html).toContain('id="foodView"')
    expect(html).toContain('id="openFood"')
    expect(script).toContain('timelessqNutrition')
    expect(script).toContain('timelessqRecipe')
    expect(css).toContain('.almanac-badge')
    expect(css).toContain('.food-card')
  })
})
