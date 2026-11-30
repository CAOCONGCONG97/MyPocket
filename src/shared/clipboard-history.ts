export const CLIPBOARD_HISTORY_LIMIT = 50
const CLIPBOARD_TEXT_MAX = 20000

/** 最新在前。相同文字只保留一条。空文本和过长文本不记。 */
export function rememberClipboardText(history: string[], text: string, limit = CLIPBOARD_HISTORY_LIMIT): string[] {
  const normalized = text.replace(/\u0000/g, '')
  if (!normalized.trim() || normalized.length > CLIPBOARD_TEXT_MAX) {
    return history
  }
  const next = [normalized, ...history.filter((item) => item !== normalized)]
  return next.slice(0, Math.max(1, limit))
}
