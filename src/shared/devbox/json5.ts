import { formatJson, parseJson } from './json-view'

export type Json5Result = { ok: true; json: string } | { ok: false; message: string; line: number; column: number }

/** 把无引号键、单引号、尾逗号和注释收成标准 JSON。字符串里的内容保持原样。 */
export function json5ToStandard(text: string): Json5Result {
  const converted = convertJson5(text)
  if (!converted.ok) return converted
  const parsed = parseJson(converted.json)
  if (!parsed.node) {
    const issue = parsed.issues[0]
    return { ok: false, message: issue?.message ?? '转换后的 JSON 无效', line: issue?.line ?? 1, column: issue?.column ?? 1 }
  }
  return { ok: true, json: formatJson(parsed.node, 2) }
}

function convertJson5(text: string): Json5Result {
  let output = ''
  let index = 0
  let line = 1
  let column = 1
  const fail = (message: string): Json5Result => ({ ok: false, message, line, column })

  const bump = (): string => {
    const char = text[index] ?? ''
    index += 1
    if (char === '\n') {
      line += 1
      column = 1
    } else {
      column += 1
    }
    return char
  }

  while (index < text.length) {
    const char = text[index] ?? ''
    if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') bump()
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      bump()
      bump()
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) bump()
      if (index >= text.length) return fail('注释没有结束')
      bump()
      bump()
      continue
    }
    if (char === "'" || char === '"') {
      const quote = char
      output += '"'
      bump()
      while (index < text.length && text[index] !== quote) {
        const current = bump()
        if (current === '\\') {
          output += `\\${bump()}`
          continue
        }
        if (current === '"' && quote === "'") {
          output += '\\"'
          continue
        }
        if (current === '\n') return fail('字符串没有结束')
        output += current
      }
      if (text[index] !== quote) return fail('字符串没有结束')
      bump()
      output += '"'
      continue
    }
    if (/[A-Za-z_$]/.test(char)) {
      const start = index
      while (index < text.length && /[A-Za-z0-9_$]/.test(text[index] ?? '')) bump()
      const word = text.slice(start, index)
      let look = index
      while (look < text.length && /\s/.test(text[look] ?? '')) look += 1
      if (text[look] === ':' && word !== 'true' && word !== 'false' && word !== 'null') {
        output += JSON.stringify(word)
      } else {
        output += word
      }
      continue
    }
    if (char === ',' ) {
      let look = index + 1
      while (look < text.length && /\s/.test(text[look] ?? '')) look += 1
      if (text[look] === '}' || text[look] === ']') {
        bump()
        continue
      }
    }
    output += bump()
  }
  return { ok: true, json: output }
}
