import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { nextRestSceneIndex } from '../src/shared/rest-scenes'

describe('rest scenes', () => {
  it('advances one scenery each rest and wraps', () => {
    expect(nextRestSceneIndex(-1, 4)).toBe(0)
    expect(nextRestSceneIndex(0, 4)).toBe(1)
    expect(nextRestSceneIndex(3, 4)).toBe(0)
    expect(nextRestSceneIndex(2, 1)).toBe(0)
    expect(nextRestSceneIndex(0, 0)).toBe(0)
  })

  it('keeps several local scenery files in the repo', () => {
    const dir = join(__dirname, '../resources/rest-scenes')
    const files = readdirSync(dir).filter((name) => name.endsWith('.jpg'))
    expect(files.length).toBeGreaterThanOrEqual(4)
    for (const name of files) {
      expect(existsSync(join(dir, name))).toBe(true)
    }
  })
})