import { describe, expect, it } from 'vitest'
import { parseJson, renderJsonDocument } from '../src/shared/devbox/json-view'

const sample = '{"data":{"result":[{"id":1,"note":"hello-hello-hello-hello"}]}}'

function visibleText(html: string): string {
  return html.replace(/\s(?:title|data-copy|data-path)="[^"]*"/g, '').replace(/<[^>]+>/g, '')
}

describe('json document view', () => {
  it('renders colored json with fold buttons and search marks', () => {
    const parsed = parseJson(sample)
    expect(parsed.node).not.toBeNull()
    if (!parsed.node) return
    const view = renderJsonDocument(parsed.node, { keepEscapes: false, query: 'hello', current: 1, collapsed: new Set() })
    expect(view.html).toContain('class="tok j-key"')
    expect(view.html).toContain('class="tok j-string"')
    expect(view.html).toContain('class="tok j-number"')
    expect(view.html).toContain('⊖')
    expect(view.html).toContain('<mark class="current">')
    expect(view.hits).toBe(4)
    expect(visibleText(view.html)).not.toContain('$.data.result[0].id')
    expect(view.html).toContain('title="$.data.result[0].id"')
    const folded = renderJsonDocument(parsed.node, {
      keepEscapes: false,
      query: '',
      current: 0,
      collapsed: new Set(['$.data.result'])
    })
    expect(folded.html).toContain('⊕')
    expect(folded.html).toContain('class="j-count">1<')
  })

  it('keeps unicode escapes only when asked', () => {
    const parsed = parseJson('{"name":"\\u4e2d"}')
    expect(parsed.node).not.toBeNull()
    if (!parsed.node) return
    const kept = renderJsonDocument(parsed.node, { keepEscapes: true, query: '', current: 0, collapsed: new Set() })
    const plain = renderJsonDocument(parsed.node, { keepEscapes: false, query: '', current: 0, collapsed: new Set() })
    expect(kept.html).toContain('\\u4e2d')
    expect(plain.html).toContain('中')
    expect(plain.html).not.toContain('\\u4e2d')
  })
})
