import { describe, expect, it } from 'vitest'
import {
  appendKinshipToken,
  calculateKinship,
  popKinshipToken
} from '../src/shared/kinship'

describe('kinship calculator', () => {
  it('resolves common relative chains', () => {
    const result = calculateKinship({ text: '妈妈的哥哥' })
    expect(result.ok).toBe(true)
    expect(result.answers.some((item) => item.includes('舅'))).toBe(true)
  })

  it('supports chip append and pop', () => {
    expect(appendKinshipToken('', '妈妈')).toBe('妈妈')
    expect(appendKinshipToken('妈妈', '哥哥')).toBe('妈妈的哥哥')
    expect(popKinshipToken('妈妈的哥哥')).toBe('妈妈')
  })
})
