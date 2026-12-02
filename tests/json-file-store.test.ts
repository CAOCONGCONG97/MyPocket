import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { JsonFileStore } from '../src/main/json-file-store'

describe('JsonFileStore', () => {
  it('migrates legacy raw json, writes atomically with version, recovers from corruption', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mypocket-store-'))
    const filePath = join(dir, 'demo.json')
    writeFileSync(filePath, JSON.stringify({ name: 'legacy' }), 'utf8')

    const store = new JsonFileStore<{ name: string }>({
      filePath,
      version: 2,
      createDefault: () => ({ name: 'default' }),
      migrate: (raw) => {
        const record = (raw && typeof raw === 'object' ? raw : {}) as { name?: string }
        return { name: String(record.name ?? 'default') }
      }
    })
    expect(store.get().name).toBe('legacy')

    let changed = ''
    store.on('change', (next) => {
      changed = next.name
    })
    store.set({ name: 'fresh' })
    expect(changed).toBe('fresh')

    const disk = JSON.parse(readFileSync(filePath, 'utf8')) as { version: number; data: { name: string } }
    expect(disk.version).toBe(2)
    expect(disk.data.name).toBe('fresh')

    writeFileSync(filePath, '{broken', 'utf8')
    const recovered = new JsonFileStore<{ name: string }>({
      filePath,
      version: 2,
      createDefault: () => ({ name: 'default' }),
      migrate: (raw) => {
        const record = (raw && typeof raw === 'object' ? raw : {}) as { name?: string }
        return { name: String(record.name ?? 'default') }
      }
    })
    expect(recovered.get().name).toBe('default')
  })
})
