export type CodecError = { message: string; index: number }

function fail(message: string, index: number): CodecError {
  return { message, index }
}

export function decodeUrlComponent(text: string): { ok: true; text: string } | { ok: false; error: CodecError } {
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '%') continue
    const hex = text.slice(index + 1, index + 3)
    if (!/^[0-9a-fA-F]{2}$/.test(hex)) return { ok: false, error: fail('非法百分号序列', index) }
  }
  try {
    return { ok: true, text: decodeURIComponent(text) }
  } catch {
    return { ok: false, error: fail('百分号序列不是合法的 UTF-8', 0) }
  }
}

export function encodeUrlComponent(text: string): string {
  return encodeURIComponent(text)
}

export function decodeForm(text: string): { ok: true; text: string } | { ok: false; error: CodecError } {
  return decodeUrlComponent(text.replace(/\+/g, ' '))
}

export function encodeForm(text: string): string {
  return encodeURIComponent(text).replace(/%20/g, '+')
}

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function encodeBase64(text: string, alphabet: 'standard' | 'url', padding: boolean): string {
  const encoded = bytesToBase64(utf8Bytes(text))
  const body = alphabet === 'url' ? encoded.replace(/\+/g, '-').replace(/\//g, '_') : encoded
  return padding ? body : body.replace(/=+$/, '')
}

export function decodeBase64(text: string, alphabet: 'standard' | 'url'): { ok: true; bytes: Uint8Array; text: string | null; hex: string } | { ok: false; error: CodecError } {
  const compact = text.replace(/\s+/g, '')
  const standard = alphabet === 'url' ? compact.replace(/-/g, '+').replace(/_/g, '/') : compact
  if (alphabet === 'url' && /[+/]/.test(compact)) return { ok: false, error: fail('URL 安全字母表不含 + 或 /', compact.search(/[+/]/)) }
  if (alphabet === 'standard' && /[-_]/.test(compact)) return { ok: false, error: fail('标准字母表不含 - 或 _', compact.search(/[-_]/)) }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(standard)) return { ok: false, error: fail('含有字母表之外的字符', 0) }
  if (standard.length % 4 === 1) return { ok: false, error: fail('Base64 长度不正确', standard.length - 1) }
  const padded = standard.padEnd(Math.ceil(standard.length / 4) * 4, '=')
  if ((compact.includes('=') && !/=*$/.test(compact)) || (compact.endsWith('=') && padded !== standard && standard.includes('='))) {
    return { ok: false, error: fail('padding 位置不正确', compact.indexOf('=')) }
  }
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  const asText = new TextDecoder().decode(bytes)
  const roundTrip = utf8Bytes(asText)
  const textOk = roundTrip.length === bytes.length && roundTrip.every((byte, index) => byte === bytes[index])
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return { ok: true, bytes, text: textOk ? asText : null, hex }
}

export function encodeJsonString(text: string, quotes: boolean): string {
  const encoded = JSON.stringify(text)
  return quotes ? encoded : encoded.slice(1, -1)
}

export function decodeJsonString(text: string, mode: 'full' | 'content'): { ok: true; text: string } | { ok: false; error: CodecError } {
  const source = mode === 'full' ? text : `"${text}"`
  if (mode === 'full' && !text.startsWith('"')) return { ok: false, error: fail('完整字符串模式需要外层双引号', 0) }
  try {
    const parsed: unknown = JSON.parse(source)
    if (typeof parsed !== 'string') return { ok: false, error: fail('这不是 JSON 字符串', 0) }
    return { ok: true, text: parsed }
  } catch {
    return { ok: false, error: fail('引号、反斜杠或 Unicode 转义不合法', Math.max(0, text.length - 1)) }
  }
}

export function encodeJavaString(text: string): string {
  let body = ''
  for (const char of text) {
    if (char === '\\') body += '\\\\'
    else if (char === '"') body += '\\"'
    else if (char === '\n') body += '\\n'
    else if (char === '\r') body += '\\r'
    else if (char === '\t') body += '\\t'
    else body += char
  }
  return `"${body}"`
}

export function decodeJavaString(text: string): { ok: true; text: string } | { ok: false; error: CodecError } {
  const trimmed = text.trim()
  if (trimmed.includes('"""')) return { ok: false, error: fail('文本块不能按普通字符串还原', trimmed.indexOf('"""')) }
  if (/\+\s*"/.test(trimmed)) return { ok: false, error: fail('字符串拼接不能按单个字面量还原', trimmed.indexOf('+')) }
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"') || trimmed.length < 2) {
    return { ok: false, error: fail('需要一个完整的 Java 字符串字面量', 0) }
  }
  let result = ''
  const body = trimmed.slice(1, -1)
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index] ?? ''
    if (char !== '\\') {
      result += char
      continue
    }
    const next = body[index + 1]
    if (next === undefined) return { ok: false, error: fail('转义没有结束', index) }
    const mapped: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\', "'": "'" }
    if (next in mapped) {
      result += mapped[next]
      index += 1
      continue
    }
    if (next === 'u') {
      const hex = body.slice(index + 2, index + 6)
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) return { ok: false, error: fail('Unicode 转义无法核对', index) }
      result += String.fromCharCode(Number.parseInt(hex, 16))
      index += 5
      continue
    }
    return { ok: false, error: fail('无法安全还原的转义', index) }
  }
  return { ok: true, text: result }
}
