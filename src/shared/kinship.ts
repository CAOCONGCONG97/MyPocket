import relationship from 'relationship.js'

export type KinshipSex = 0 | 1 | -1

export type KinshipQuery = {
  text: string
  sex?: KinshipSex
  reverse?: boolean
  type?: 'default' | 'chain'
}

export type KinshipResult = {
  ok: boolean
  answers: string[]
  message?: string
}

const REL_TOKEN =
  /^(爸爸|父亲|爸|爹|妈妈|母亲|妈|娘|老公|丈夫|妻|老婆|妻子|儿子|女儿|哥哥|兄|弟弟|弟|姐姐|姐|妹妹|妹|爷爷|奶奶|外公|外婆|姥爷|姥姥|叔叔|舅舅|姑姑|姨妈|侄|甥)/

/** 快捷关系按钮：追加「的X」。 */
export const KINSHIP_CHIPS: Array<{ label: string; token: string }> = [
  { label: '父', token: '爸爸' },
  { label: '母', token: '妈妈' },
  { label: '夫', token: '老公' },
  { label: '妻', token: '老婆' },
  { label: '子', token: '儿子' },
  { label: '女', token: '女儿' },
  { label: '兄', token: '哥哥' },
  { label: '弟', token: '弟弟' },
  { label: '姐', token: '姐姐' },
  { label: '妹', token: '妹妹' }
]

export function appendKinshipToken(current: string, token: string): string {
  const base = String(current ?? '').trim()
  if (!base) return token
  if (base.endsWith('的')) return `${base}${token}`
  return `${base}的${token}`
}

export function popKinshipToken(current: string): string {
  const raw = String(current ?? '').trim()
  if (!raw) return ''
  const parts = raw.split('的').filter(Boolean)
  if (parts.length <= 1) return ''
  return parts.slice(0, -1).join('的')
}

export function calculateKinship(query: KinshipQuery): KinshipResult {
  const text = String(query.text ?? '').trim()
  if (!text) {
    return { ok: false, answers: [], message: '请输入关系，例如：妈妈的哥哥' }
  }
  try {
    const answers = relationship({
      text,
      sex: query.sex ?? -1,
      reverse: Boolean(query.reverse),
      type: query.type ?? 'default'
    })
    const list = Array.isArray(answers)
      ? answers.map((item) => String(item).trim()).filter(Boolean)
      : []
    if (list.length === 0) {
      return { ok: false, answers: [], message: '未找到对应称呼，可换一种说法试试' }
    }
    return { ok: true, answers: list }
  } catch (error) {
    return {
      ok: false,
      answers: [],
      message: error instanceof Error ? error.message : '计算失败'
    }
  }
}

export function looksLikeKinshipText(text: string): boolean {
  const value = String(text ?? '').trim()
  if (!value) return false
  return REL_TOKEN.test(value) || value.includes('的')
}
