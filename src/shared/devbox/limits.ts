/** 开发工具箱的输入上限。超过后保留原文，不生成新结果。 */
export const DEVBOX_MAX_BYTES = 5 * 1024 * 1024
export const DEVBOX_MAX_DEPTH = 128
export const DEVBOX_MAX_NODES = 100_000

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

export function limitMessage(text: string): string | null {
  if (byteLength(text) > DEVBOX_MAX_BYTES) {
    return '单份文本超过 5 MiB。请缩小输入后再试，原文已保留。'
  }
  return null
}
