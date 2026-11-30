import { describe, expect, it } from 'vitest'
import { rememberClipboardItem, rememberClipboardText } from '../src/shared/clipboard-history'
import { restHomeLabel } from '../src/core/types'

describe('clipboard history', () => {
  it('keeps the newest text first, drops duplicates, and caps the list', () => {
    const first = rememberClipboardText([], '甲')
    const second = rememberClipboardText(first, '乙')
    const again = rememberClipboardText(second, '甲')
    expect(again).toEqual(['甲', '乙'])
    expect(rememberClipboardText(again, '   ')).toEqual(again)
    const many = Array.from({ length: 51 }, (_unused, index) => `文本${index}`)
    const capped = many.reduce((history, text) => rememberClipboardText(history, text), [] as string[])
    expect(capped).toHaveLength(50)
    expect(capped[0]).toBe('文本50')
    expect(capped.includes('文本0')).toBe(false)
    const withImage = rememberClipboardItem(
      [{ kind: 'text', text: '甲' }],
      { kind: 'image', id: 'img-1', pngBase64: 'aaaa' }
    )
    expect(withImage[0]).toEqual({ kind: 'image', id: 'img-1', pngBase64: 'aaaa' })
    const sameImage = rememberClipboardItem(withImage, { kind: 'image', id: 'img-1', pngBase64: 'aaaa' })
    expect(sameImage.filter((entry) => entry.kind === 'image')).toHaveLength(1)
  })
})

describe('home rest label', () => {
  it('says how long until the next rest', () => {
    expect(restHomeLabel(null)).toBe('休息计时未开始')
    expect(
      restHomeLabel({
        phase: 'working',
        workRemainingMs: 125000,
        restRemainingMs: 0,
        sessionPaused: false
      })
    ).toContain('距下次休息')
    expect(
      restHomeLabel({
        phase: 'resting',
        workRemainingMs: 0,
        restRemainingMs: 60000,
        sessionPaused: false
      })
    ).toContain('休息中')
  })
})