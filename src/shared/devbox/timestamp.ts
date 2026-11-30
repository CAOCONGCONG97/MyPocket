export type TimeZoneChoice = { utcMs: number; offset: string; label: string }

export type TimeResult = {
  unit: 'seconds' | 'milliseconds'
  ambiguous: boolean
  utc: string
  beijing: string
  selected: string
  selectedZone: string
  offset: string
  discardedMs: number
  integerSeconds: string
  choices: TimeZoneChoice[]
  warning: string | null
}

const BEIJING = 'Asia/Shanghai'

export function detectUnit(raw: string): { unit: 'seconds' | 'milliseconds' | null; ambiguous: boolean } {
  const text = raw.trim()
  if (!/^[+-]?\d+$/.test(text)) return { unit: null, ambiguous: true }
  const digits = text.replace(/^[+-]/, '')
  if (digits.length === 10) return { unit: 'seconds', ambiguous: false }
  if (digits.length === 13) return { unit: 'milliseconds', ambiguous: false }
  return { unit: null, ambiguous: true }
}

export function convertUnix(raw: string, unit: 'seconds' | 'milliseconds' | 'auto', zone: string): TimeResult | { error: string } {
  const text = raw.trim()
  if (!/^[+-]?\d+$/.test(text)) return { error: '时间戳需要是整数' }
  const detected = detectUnit(text)
  const chosen = unit === 'auto' ? detected.unit : unit
  if (!chosen) return { error: '位数有歧义，请选择秒或毫秒' }
  let millis = BigInt(text)
  if (chosen === 'seconds') millis *= 1000n
  if (millis > 8640000000000000n || millis < -8640000000000000n) return { error: '超出可表示的时间范围' }
  const utcMs = Number(millis)
  const discarded = chosen === 'seconds' ? 0 : negativeMod(utcMs, 1000)
  const integerSeconds = floorDiv(millis, 1000n).toString()
  return {
    unit: chosen,
    ambiguous: unit === 'auto' && detected.ambiguous,
    utc: formatInstant(utcMs, 'UTC'),
    beijing: formatInstant(utcMs, BEIJING),
    selected: formatInstant(utcMs, zone),
    selectedZone: zone,
    offset: offsetLabel(utcMs, zone),
    discardedMs: chosen === 'milliseconds' ? discarded : 0,
    integerSeconds,
    choices: [],
    warning: null
  }
}

function negativeMod(value: number, base: number): number {
  const remainder = value % base
  return remainder < 0 ? remainder + base : remainder
}

function floorDiv(value: bigint, base: bigint): bigint {
  const quotient = value / base
  if (value < 0n && value % base !== 0n) return quotient - 1n
  return quotient
}

function formatInstant(utcMs: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    fractionalSecondDigits: 3
  }).formatToParts(new Date(utcMs))
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00'
  const hour = pick('hour') === '24' ? '00' : pick('hour')
  return `${pick('year')}-${pick('month')}-${pick('day')} ${hour}:${pick('minute')}:${pick('second')}.${pick('fractionalSecond')}`
}

function offsetLabel(utcMs: number, zone: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(utcMs))
    .find((part) => part.type === 'timeZoneName')?.value
  if (!name || name === 'GMT') return '+00:00'
  const matched = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name)
  if (!matched) return name
  return `${matched[1]}${(matched[2] ?? '0').padStart(2, '0')}:${matched[3] ?? '00'}`
}

export function localToUtc(input: string, zone: string): { choices: TimeZoneChoice[]; warning: string | null; error?: string } {
  const matched = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(input.trim())
  if (!matched) return { choices: [], warning: null, error: '日期格式应为 YYYY-MM-DD HH:mm:ss' }
  const year = Number(matched[1])
  const month = Number(matched[2])
  const day = Number(matched[3])
  const hour = Number(matched[4])
  const minute = Number(matched[5])
  const second = Number(matched[6])
  const fraction = (matched[7] ?? '').padEnd(3, '0')
  const millis = Number(fraction)
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, millis)
  const found: TimeZoneChoice[] = []
  for (let shift = -16; shift <= 16; shift += 1) {
    const probe = guess + shift * 3_600_000
    const offset = offsetMinutes(probe, zone)
    const utcMs = guess - offset * 60_000
    if (!found.some((item) => item.utcMs === utcMs) && sameWall(utcMs, zone, year, month, day, hour, minute, second, millis)) {
      const label = offsetLabel(utcMs, zone)
      found.push({ utcMs, offset: label, label: `${formatInstant(utcMs, zone)} ${label}` })
    }
  }
  if (found.length === 0) {
    return { choices: [], warning: '这个本地时间落在夏令时空档里，请改一个存在的时间', error: '这个本地时间不存在' }
  }
  return { choices: found, warning: found.length > 1 ? '夏令时重叠，请选择其中一个偏移' : null }
}

function offsetMinutes(utcMs: number, zone: string): number {
  const label = offsetLabel(utcMs, zone)
  const matched = /^([+-])(\d{2}):(\d{2})$/.exec(label)
  if (!matched) return 0
  const sign = matched[1] === '-' ? -1 : 1
  return sign * (Number(matched[2]) * 60 + Number(matched[3]))
}

function sameWall(utcMs: number, zone: string, year: number, month: number, day: number, hour: number, minute: number, second: number, millis: number): boolean {
  const formatted = formatInstant(utcMs, zone)
  const target = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.${String(millis).padStart(3, '0')}`
  return formatted === target
}
