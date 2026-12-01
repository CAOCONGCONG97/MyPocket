export type StackFrame = {
  className: string
  method: string
  location: string
  line: number | null
  raw: string
}

export type StackException = {
  type: string
  message: string
  frames: StackFrame[]
  omitted: number | null
  suppressed: StackException[]
  causedBy: StackException | null
}

export type StackBlock = {
  context: string[]
  root: StackException
  startLine: number
}

export type BusinessHit = { frame: StackFrame; layer: string }

const FRAME = /^\s*at\s+(.+)\((.*)\)\s*$/
const CAUSED = /^\s*Caused by:\s*(.+)$/
const SUPPRESSED = /^\s*Suppressed:\s*(.+)$/
const MORE = /^\s*\.\.\.\s+(\d+)\s+more\s*$/

function parseHead(text: string): { type: string; message: string } | null {
  const matched = /^([\w.$]+(?:Exception|Error|Throwable))(?::\s*(.*))?$/.exec(text.trim())
  if (!matched) return null
  return { type: matched[1] ?? 'Throwable', message: matched[2] ?? '' }
}

function parseFrame(raw: string): StackFrame | null {
  const matched = FRAME.exec(raw)
  if (!matched) return null
  const qualified = matched[1] ?? ''
  const location = matched[2] ?? ''
  const dot = qualified.lastIndexOf('.')
  const className = dot >= 0 ? qualified.slice(0, dot) : qualified
  const method = dot >= 0 ? qualified.slice(dot + 1) : ''
  const lineMatch = /:(\d+)$/.exec(location)
  return {
    className,
    method,
    location,
    line: lineMatch ? Number(lineMatch[1]) : null,
    raw: raw.trim()
  }
}

function readException(lines: string[], start: number, baseIndent: number): { node: StackException; next: number } | null {
  const head = parseHead(lines[start] ?? '')
  if (!head) return null
  const node: StackException = { ...head, frames: [], omitted: null, suppressed: [], causedBy: null }
  let index = start + 1
  while (index < lines.length) {
    const line = lines[index] ?? ''
    const indent = line.match(/^\s*/)?.[0].length ?? 0
    if (MORE.test(line)) {
      node.omitted = Number(MORE.exec(line)?.[1] ?? '0')
      index += 1
      continue
    }
    if (FRAME.test(line)) {
      const frame = parseFrame(line)
      if (frame) node.frames.push(frame)
      index += 1
      continue
    }
    if (SUPPRESSED.test(line) && indent >= baseIndent) {
      const childHead = (SUPPRESSED.exec(line)?.[1] ?? '').trim()
      const childLines = [childHead]
      let look = index + 1
      while (look < lines.length) {
        const next = lines[look] ?? ''
        const nextIndent = next.match(/^\s*/)?.[0].length ?? 0
        if (next.trim() && nextIndent <= indent) break
        childLines.push(next)
        look += 1
      }
      const child = readException(childLines, 0, indent + 1)
      if (child) node.suppressed.push(child.node)
      index = look
      continue
    }
    if (CAUSED.test(line) && indent <= baseIndent + 1) {
      const childHead = (CAUSED.exec(line)?.[1] ?? '').trim()
      const child = readException([childHead, ...lines.slice(index + 1)], 0, indent)
      if (child) {
        node.causedBy = child.node
        index += child.next
      }
      break
    }
    if (parseHead(line.trim()) && indent <= baseIndent) break
    if (line.trim() && indent < baseIndent) break
    if (!line.trim()) break
    index += 1
  }
  return { node, next: index - start }
}

export function parseJavaStack(text: string): StackBlock[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const blocks: StackBlock[] = []
  let context: string[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const head = parseHead((lines[index] ?? '').trim())
    if (!head) {
      if ((lines[index] ?? '').trim()) context.push((lines[index] ?? '').trim())
      if (context.length > 4) context = context.slice(-4)
      continue
    }
    const parsed = readException(lines, index, (lines[index] ?? '').match(/^\s*/)?.[0].length ?? 0)
    if (!parsed) continue
    blocks.push({ context: [...context], root: parsed.node, startLine: index + 1 })
    context = []
    index += parsed.next - 1
  }
  return blocks
}

export function matchesPackage(className: string, prefix: string): boolean {
  const trimmed = prefix.trim()
  if (!trimmed) return false
  return className === trimmed || className.startsWith(`${trimmed}.`)
}

const FRAMEWORK_PREFIXES = [
  'java.',
  'javax.',
  'jakarta.',
  'jdk.',
  'sun.',
  'org.springframework.',
  'org.apache.',
  'org.hibernate.',
  'org.mybatis.',
  'org.slf4j.',
  'org.tomcat.',
  'org.eclipse.',
  'org.yaml.',
  'com.sun.',
  'com.mysql.',
  'com.zaxxer.',
  'com.fasterxml.',
  'io.netty.',
  'ch.qos.',
  'kotlin.',
  'scala.'
]

export function isFrameworkFrame(className: string): boolean {
  return FRAMEWORK_PREFIXES.some((prefix) => className === prefix.slice(0, -1) || className.startsWith(prefix))
}

function exceptionChain(root: StackException): Array<{ layer: string; node: StackException }> {
  const chain: Array<{ layer: string; node: StackException }> = []
  let current: StackException | null = root
  let depth = 0
  while (current) {
    chain.push({ layer: depth === 0 ? '最外层' : `Caused by 第 ${depth} 层`, node: current })
    current = current.causedBy
    depth += 1
  }
  return chain
}

function guessBusinessFrame(root: StackException): BusinessHit | null {
  const chain = exceptionChain(root)
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const item = chain[index]
    if (!item) continue
    const frame = item.node.frames.find((candidate) => !isFrameworkFrame(candidate.className))
    if (frame) return { frame, layer: `${item.layer}（猜测）` }
  }
  return null
}

export function locateBusinessFrame(root: StackException, prefixes: string[]): BusinessHit | null {
  const usable = prefixes.map((prefix) => prefix.trim()).filter((prefix) => prefix.length > 0)
  const chain = exceptionChain(root)
  if (usable.length > 0) {
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const item = chain[index]
      if (!item) continue
      const frame = item.node.frames.find((candidate) => usable.some((prefix) => matchesPackage(candidate.className, prefix)))
      if (frame) return { frame, layer: item.layer }
    }
    return null
  }
  return guessBusinessFrame(root)
}

export type FailureHint = { where: string; fix: string }

function mapperFix(typeName: string): string {
  const mapper = /mapper/i.test(typeName) || typeName.endsWith('Mapper')
  const scan = '检查 @Mapper、@MapperScan 和 @Component 的扫描路径是否覆盖到这个类。'
  return mapper ? `这个类型没有注册成 Bean。${scan}` : `确认该类型有 @Component 或等价注解，并且组件扫描路径能扫到它。${scan}`
}

/** 从 Spring 启动失败原文里抽出缺 Bean、端口、数据源。没有 at 行也能用。 */
export function explainSpringFailure(text: string): FailureHint | null {
  if (!/APPLICATION FAILED TO START|required a bean of type|Failed to configure a DataSource|Port \d+ was already in use|Address already in use/i.test(text)) {
    return null
  }
  const constructor = /Parameter (\d+) of constructor in ([\w.$]+) required a bean of type '([\w.$]+)'/i.exec(text)
  if (constructor) {
    const index = Number(constructor[1])
    const owner = constructor[2] ?? ''
    const missing = constructor[3] ?? ''
    return {
      where: `${owner} 的构造器第 ${index + 1} 个参数缺少 ${missing}`,
      fix: mapperFix(missing)
    }
  }
  const field = /Field ([\w.$]+) in ([\w.$]+) required a bean of type '([\w.$]+)'/i.exec(text)
  if (field) {
    const missing = field[3] ?? ''
    return {
      where: `${field[2] ?? ''} 的字段 ${field[1] ?? ''} 缺少 ${missing}`,
      fix: mapperFix(missing)
    }
  }
  const bean = /required a bean of type '([\w.$]+)' that could not be found/i.exec(text)
  if (bean) {
    const missing = bean[1] ?? ''
    return { where: `缺少 Bean：${missing}`, fix: mapperFix(missing) }
  }
  const port = /Port (\d+) was already in use|Address already in use(?::\s*bind)?/i.exec(text)
  if (port || /BindException/i.test(text)) {
    const number = port?.[1] ? ` ${port[1]}` : ''
    return { where: `端口${number}已被占用`, fix: '换一个端口，或结束正在占用该端口的进程后再启动。' }
  }
  if (/Failed to configure a DataSource|datasource|jdbc/i.test(text)) {
    return { where: '数据源没有配置成功', fix: '检查数据库 url、用户名、密码和驱动类是否写对，驱动是否已加入依赖。' }
  }
  if (/APPLICATION FAILED TO START/i.test(text)) {
    const description = /Description:\s*([\s\S]*?)(?:\n\s*Action:|$)/i.exec(text)?.[1]?.trim().replace(/\s+/g, ' ') ?? ''
    return {
      where: description ? description.slice(0, 180) : 'Spring 启动失败',
      fix: '按日志里的 Action 处理。若是缺 Bean，检查对应类的注解和扫描路径。'
    }
  }
  return null
}

function exceptionHint(root: StackException): FailureHint | null {
  const deep = deepestCause(root)
  const blob = `${root.type} ${root.message}\n${deep.type} ${deep.message}`
  if (/NullPointerException/.test(blob)) {
    return { where: '出现空指针', fix: '看下面标出的业务帧。那一行多半是对象还没赋值就被调用，先判空或保证调用前已经初始化。' }
  }
  if (/ClassNotFoundException|NoClassDefFoundError/.test(blob)) {
    const name = deep.message || root.message || '未知类'
    return { where: `找不到类 ${name}`, fix: '检查依赖是否引入、是否打进包，类名有没有写错。' }
  }
  if (/BindException|Address already in use|Port \d+ was already in use/i.test(blob)) {
    return { where: '端口已被占用', fix: '换一个端口，或结束正在占用该端口的进程后再启动。' }
  }
  if (/DataSource|jdbcUrl|Failed to configure a DataSource/i.test(blob)) {
    return { where: '数据源没有配置成功', fix: '检查数据库 url、用户名、密码和驱动类是否写对。' }
  }
  return null
}

/** 给异常栈页的整段说明。解析不出时也返回提示，避免结果区空白。 */
export function explainLog(text: string, prefixes: string[]): string {
  const trimmed = text.trim()
  if (!trimmed) {
    return '还没有内容。贴 Spring 的 APPLICATION FAILED TO START（含 Description），或带 at 行的 Java 堆栈。'
  }
  const lines: string[] = []
  const spring = explainSpringFailure(trimmed)
  if (spring) {
    lines.push(`哪里报错：${spring.where}`, `怎么修：${spring.fix}`)
  }
  const blocks = parseJavaStack(trimmed)
  if (blocks.length === 0 && !spring) {
    lines.push('没有解析出 Java 异常或 Spring 启动失败说明。')
    lines.push('请贴完整日志：要有 APPLICATION FAILED TO START 的 Description，或至少一行 Exception 和 at 堆栈。')
    return lines.join('\n')
  }
  for (const block of blocks) {
    const hit = locateBusinessFrame(block.root, prefixes)
    if (!spring) {
      const hint = exceptionHint(block.root)
      if (hint) {
        lines.push(`哪里报错：${hint.where}`, `怎么修：${hint.fix}`)
      }
    }
    lines.push(stackSummary(block, hit))
    if (hit) lines.push(frameCopy(hit.frame))
  }
  if (lines.length === 0) {
    return '没有解析出可显示的内容。请贴完整的启动失败日志或堆栈。'
  }
  return lines.join('\n')
}

export function stackSummary(block: StackBlock, hit: BusinessHit | null): string {
  const deepest = deepestCause(block.root)
  const lines = [`最外层：${block.root.type}${block.root.message ? `: ${block.root.message}` : ''}`, `最深主因：${deepest.type}${deepest.message ? `: ${deepest.message}` : ''}`]
  if (hit) {
    const line = hit.frame.line === null ? hit.frame.location : hit.frame.location
    lines.push(`业务帧（${hit.layer}）：${hit.frame.className}.${hit.frame.method} (${line})`)
  } else {
    lines.push('业务帧：没有匹配到已配置的包前缀')
  }
  return lines.join('\n')
}

function deepestCause(node: StackException): StackException {
  let current = node
  while (current.causedBy) current = current.causedBy
  return current
}

export function frameCopy(frame: StackFrame): string {
  return `${frame.className}.${frame.method}(${frame.location})`
}
