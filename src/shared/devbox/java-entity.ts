import type { JsonNode } from './json-view'

export function jsonToJava(node: JsonNode, rootName = 'Payload'): string {
  const classes: string[] = []
  const used = new Set<string>()
  const declare = (name: string): string => {
    let next = name
    let suffix = 2
    while (used.has(next)) {
      next = `${name}${suffix}`
      suffix += 1
    }
    used.add(next)
    return next
  }
  const javaName = (key: string): string => {
    const cleaned = key.replace(/[^A-Za-z0-9]+/g, ' ').trim()
    const pascal = cleaned
      .split(/\s+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join('')
    return /^[A-Za-z]/.test(pascal) ? pascal : `Field${pascal}`
  }
  const fieldName = (key: string): string => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : `field${javaName(key)}`)
  const walk = (current: JsonNode, name: string): string => {
    if (current.kind === 'string') return 'String'
    if (current.kind === 'boolean') return 'Boolean'
    if (current.kind === 'null') return 'Object'
    if (current.kind === 'number') return /[.eE]/.test(current.literal) ? 'Double' : 'Long'
    if (current.kind === 'array') {
      const first = current.items[0]
      return first ? `List<${walk(first, name)}>` : 'List<Object>'
    }
    const className = declare(name)
    const fields = current.entries.map((entry) => {
      const type = walk(entry.value, javaName(entry.key))
      return `    private ${type} ${fieldName(entry.key)};`
    })
    classes.push(`public static class ${className} {\n${fields.join('\n')}\n}`)
    return className
  }
  if (node.kind !== 'object') {
    return `public class ${declare(rootName)} {\n    private ${walk(node, 'Value')} value;\n}`
  }
  const root = declare(rootName)
  const fields = node.entries.map((entry) => `    private ${walk(entry.value, javaName(entry.key))} ${fieldName(entry.key)};`)
  const nested = classes.filter((block) => !block.startsWith(`public static class ${root} `))
  return `public class ${root} {\n${fields.join('\n')}\n\n${nested.join('\n\n')}\n}`
}
