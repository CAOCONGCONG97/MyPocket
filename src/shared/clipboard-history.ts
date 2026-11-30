export const CLIPBOARD_HISTORY_LIMIT = 50
const CLIPBOARD_TEXT_MAX = 20000

export type ClipboardTextItem = { kind: 'text'; text: string }
export type ClipboardImageItem = { kind: 'image'; id: string; pngBase64: string }
export type ClipboardHistoryItem = ClipboardTextItem | ClipboardImageItem

/** 最新在前。相同文字或同一张图只留一条。空文本和过长文本不记。 */
export function rememberClipboardItem(
  history: ClipboardHistoryItem[],
  item: ClipboardHistoryItem,
  limit = CLIPBOARD_HISTORY_LIMIT
): ClipboardHistoryItem[] {
  if (item.kind === 'text') {
    const normalized = item.text.replace(/\u0000/g, '')
    if (!normalized.trim() || normalized.length > CLIPBOARD_TEXT_MAX) {
      return history
    }
    const next = [
      { kind: 'text' as const, text: normalized },
      ...history.filter((entry) => entry.kind !== 'text' || entry.text !== normalized)
    ]
    return next.slice(0, Math.max(1, limit))
  }
  if (!item.id || !item.pngBase64) {
    return history
  }
  const next = [
    item,
    ...history.filter((entry) => entry.kind !== 'image' || entry.id !== item.id)
  ]
  return next.slice(0, Math.max(1, limit))
}

export function rememberClipboardText(
  history: string[],
  text: string,
  limit = CLIPBOARD_HISTORY_LIMIT
): string[] {
  const asItems = rememberClipboardItem(
    history.map((entry) => ({ kind: 'text', text: entry })),
    { kind: 'text', text },
    limit
  )
  return asItems.flatMap((entry) => (entry.kind === 'text' ? [entry.text] : []))
}
