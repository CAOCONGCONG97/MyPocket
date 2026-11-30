export type JwtView = {
  header: string
  payload: string
  algorithm: string
  verified: 'unchecked' | 'match' | 'mismatch' | 'unsupported'
  note: string
}

function decodePart(part: string): string {
  const padded = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function formatPart(part: string): string {
  return JSON.stringify(JSON.parse(part), null, 2)
}

export async function inspectJwt(token: string, secret: string): Promise<JwtView | { error: string }> {
  const parts = token.trim().split('.')
  if (parts.length !== 3 || parts.some((part) => !part)) return { error: 'JWT 需要 header.payload.signature 三段' }
  let headerText = ''
  let payloadText = ''
  try {
    headerText = formatPart(decodePart(parts[0] ?? ''))
    payloadText = formatPart(decodePart(parts[1] ?? ''))
  } catch {
    return { error: 'header 或 payload 不是合法的 Base64URL JSON' }
  }
  const header = JSON.parse(headerText) as { alg?: string }
  const algorithm = header.alg ?? ''
  if (!secret.trim()) {
    return { header: headerText, payload: payloadText, algorithm, verified: 'unchecked', note: '未校验签名' }
  }
  const hash = algorithm === 'HS256' ? 'SHA-256' : algorithm === 'HS384' ? 'SHA-384' : algorithm === 'HS512' ? 'SHA-512' : ''
  if (!hash) {
    return { header: headerText, payload: payloadText, algorithm, verified: 'unsupported', note: `${algorithm || '未知算法'} 需要对应密钥，当前只解码` }
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash }, false, ['sign'])
  const signed = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${parts[0]}.${parts[1]}`)))
  const given = Uint8Array.from(atob((parts[2] ?? '').replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - ((parts[2] ?? '').length % 4)) % 4)), (char) => char.charCodeAt(0))
  const match = signed.length === given.length && signed.every((byte, index) => byte === given[index])
  return {
    header: headerText,
    payload: payloadText,
    algorithm,
    verified: match ? 'match' : 'mismatch',
    note: match ? '签名相符' : '签名不符'
  }
}
