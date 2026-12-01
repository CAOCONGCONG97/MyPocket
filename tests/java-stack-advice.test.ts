import { describe, expect, it } from 'vitest'
import { explainLog, locateBusinessFrame, parseJavaStack } from '../src/shared/devbox/java-stack'

const springLog = [
  'APPLICATION FAILED TO START',
  '',
  'Description:',
  '',
  "Parameter 0 of constructor in com.chaopin.order.OrderService required a bean of type 'com.chaopin.order.mapper.OrderMapper' that could not be found.",
  '',
  'Action:',
  '',
  "Consider defining a bean of type 'com.chaopin.order.mapper.OrderMapper' in your configuration."
].join('\n')

describe('startup and stack advice', () => {
  it('explains a Spring missing bean without stack frames', () => {
    const text = explainLog(springLog, [])
    expect(text).toContain('哪里报错')
    expect(text).toContain('OrderService')
    expect(text).toContain('第 1 个参数')
    expect(text).toContain('OrderMapper')
    expect(text).toContain('@Mapper')
    expect(text).toContain('怎么修')
  })

  it('gives Chinese hints for common failures', () => {
    const npe = explainLog('java.lang.NullPointerException: null\n\tat com.foo.OrderService.create(OrderService.java:18)\n\tat org.springframework.aop.framework.CglibAopProxy.invoke(CglibAopProxy.java:1)', [])
    expect(npe).toContain('空指针')
    expect(npe).toContain('OrderService.create')
    const missing = explainLog('java.lang.ClassNotFoundException: com.mysql.cj.jdbc.Driver\n\tat java.base/java.net.URLClassLoader.findClass(URLClassLoader.java:1)', [])
    expect(missing).toContain('找不到类')
    expect(missing).toContain('com.mysql.cj.jdbc.Driver')
    const port = explainLog('Web server failed to start. Port 8080 was already in use.', [])
    expect(port).toContain('8080')
    expect(port).toContain('端口')
    const source = explainLog("APPLICATION FAILED TO START\n\nDescription:\n\nFailed to configure a DataSource: 'url' attribute is not specified.", [])
    expect(source).toContain('数据源')
  })

  it('guesses the first business frame when no prefix is configured', () => {
    const sample = 'java.lang.IllegalStateException: boom\n\tat org.springframework.boot.SpringApplication.run(SpringApplication.java:1)\n\tat com.foo.shop.OrderApp.main(OrderApp.java:9)'
    const blocks = parseJavaStack(sample)
    const hit = locateBusinessFrame(blocks[0]!.root, [])
    expect(hit?.frame.className).toBe('com.foo.shop.OrderApp')
    expect(hit?.layer).toContain('猜测')
    expect(locateBusinessFrame(blocks[0]!.root, ['com.other'])).toBeNull()
  })

  it('does not leave an empty explanation when the text cannot be parsed', () => {
    expect(explainLog('', []).length).toBeGreaterThan(0)
    expect(explainLog('just some notes', [])).toContain('没有解析出')
  })
})
