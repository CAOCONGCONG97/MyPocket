/** 二十四节气、干支、生肖、星座等万年历辅助信息（本地计算，无外网）。 */

export const SOLAR_TERM_NAMES = [
  '小寒',
  '大寒',
  '立春',
  '雨水',
  '惊蛰',
  '春分',
  '清明',
  '谷雨',
  '立夏',
  '小满',
  '芒种',
  '夏至',
  '小暑',
  '大暑',
  '立秋',
  '处暑',
  '白露',
  '秋分',
  '寒露',
  '霜降',
  '立冬',
  '小雪',
  '大雪',
  '冬至'
] as const

const STEM = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const
const BRANCH = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const
const ZODIAC = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪'] as const
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const

/**
 * 1900 起各节气相对基准的分钟偏移（常见开源万年历表）。
 * 与 Date.UTC(1900,0,6,2,5) 组合可得到节气时刻。
 */
const SOLAR_TERM_INFO = [
  0, 21208, 42467, 63836, 85337, 107014, 128867, 150921, 173149, 195551, 218072, 240693, 263343, 285989,
  308563, 331033, 353350, 375494, 397447, 419210, 440795, 462224, 483532, 504758
]

function ymdKey(year: number, month: number, day: number): string {
  return `${year}-${month}-${day}`
}

function dateKeyFromDate(date: Date): string {
  return ymdKey(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

/** 返回公历年指定节气（0–23）的公历日（本地日期）。 */
export function solarTermDay(year: number, termIndex: number): number {
  const index = ((termIndex % 24) + 24) % 24
  const offDate = new Date(
    31556925974.7 * (year - 1900) + SOLAR_TERM_INFO[index]! * 60000 + Date.UTC(1900, 0, 6, 2, 5)
  )
  return offDate.getUTCDate()
}

/** 某公历年全部节气：key=YYYY-M-D → 节气名 */
export function solarTermsForYear(year: number): Map<string, string> {
  const map = new Map<string, string>()
  for (let i = 0; i < 24; i++) {
    const month = Math.floor(i / 2) + 1
    const day = solarTermDay(year, i)
    map.set(ymdKey(year, month, day), SOLAR_TERM_NAMES[i]!)
  }
  return map
}

export function solarTermOnDate(date: Date): string | null {
  const year = date.getFullYear()
  const key = dateKeyFromDate(date)
  return solarTermsForYear(year).get(key) ?? solarTermsForYear(year - 1).get(key) ?? null
}

export function ganZhiByIndex(index: number): string {
  const n = ((index % 60) + 60) % 60
  return `${STEM[n % 10]}${BRANCH[n % 12]}`
}

/** 立春所在公历日（当年）。 */
export function lichunDay(year: number): number {
  return solarTermDay(year, 2)
}

/** 以立春分界的年柱索引（甲子=0 对应 1984）。 */
export function yearPillarIndex(date: Date): number {
  let year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  if (month < 2 || (month === 2 && day < lichunDay(year))) {
    year -= 1
  }
  return year - 1984
}

export function yearGanZhi(date: Date): string {
  return ganZhiByIndex(yearPillarIndex(date))
}

export function yearZodiac(date: Date): string {
  const index = ((yearPillarIndex(date) % 12) + 12) % 12
  return ZODIAC[index]!
}

/** 节气月序：立春起寅月=0 … 小寒起丑月=11。 */
export function solarMonthIndex(date: Date): number {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  const lichun = lichunDay(year)
  if (month < 2 || (month === 2 && day < lichun)) {
    return 11
  }
  let index = 0
  for (let step = 1; step <= 10; step++) {
    const jie = 2 + step * 2
    const jieMonth = Math.floor(jie / 2) + 1
    const jieDay = solarTermDay(year, jie)
    if (month > jieMonth || (month === jieMonth && day >= jieDay)) {
      index = step
    }
  }
  return index
}

export function monthGanZhi(date: Date): string {
  const monthIndex = solarMonthIndex(date)
  const yearStem = ((yearPillarIndex(date) % 10) + 10) % 10
  const stem = (yearStem * 2 + 2 + monthIndex) % 10
  const branch = (2 + monthIndex) % 12
  return `${STEM[stem]}${BRANCH[branch]}`
}

/** 日柱：以公历公元纪日，1900-01-01 为甲戌（index=10）。 */
export function dayPillarIndex(date: Date): number {
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  const base = Date.UTC(1900, 0, 1)
  const days = Math.floor((utc - base) / 86400000)
  return days + 10
}

export function dayGanZhi(date: Date): string {
  return ganZhiByIndex(dayPillarIndex(date))
}

export function constellationOf(date: Date): string {
  const m = date.getMonth() + 1
  const d = date.getDate()
  const table: Array<[number, number, string]> = [
    [1, 20, '水瓶座'],
    [2, 19, '双鱼座'],
    [3, 21, '白羊座'],
    [4, 20, '金牛座'],
    [5, 21, '双子座'],
    [6, 22, '巨蟹座'],
    [7, 23, '狮子座'],
    [8, 23, '处女座'],
    [9, 23, '天秤座'],
    [10, 24, '天蝎座'],
    [11, 23, '射手座'],
    [12, 22, '摩羯座']
  ]
  for (let i = 0; i < table.length; i++) {
    const [month, day, name] = table[i]!
    const [nextMonth, nextDay] = table[(i + 1) % table.length]!
    if (m === month && d >= day) return name
    if (m === nextMonth && d < nextDay) return name
  }
  return '摩羯座'
}

export type AlmanacDayDetail = {
  dateKey: string
  solarLabel: string
  weekdayLabel: string
  dayNumber: number
  lunarLabel: string
  yearGanZhi: string
  monthGanZhi: string
  dayGanZhi: string
  zodiac: string
  constellation: string
  solarTerm: string | null
  weekOfYear: number
  dayOfYear: number
  ganZhiLine: string
}

function weekOfYear(date: Date): number {
  const first = new Date(date.getFullYear(), 0, 1)
  const diff = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(first.getFullYear(), 0, 1)
  return Math.floor(diff / 86400000 / 7) + 1
}

function dayOfYear(date: Date): number {
  const start = Date.UTC(date.getFullYear(), 0, 1)
  const current = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  return Math.floor((current - start) / 86400000) + 1
}

export function buildAlmanacDayDetail(
  date: Date,
  lunarLabel: string | null | undefined
): AlmanacDayDetail {
  const y = date.getFullYear()
  const m = date.getMonth() + 1
  const d = date.getDate()
  const yearGZ = yearGanZhi(date)
  const monthGZ = monthGanZhi(date)
  const dayGZ = dayGanZhi(date)
  const zodiac = yearZodiac(date)
  const solarTerm = solarTermOnDate(date)
  return {
    dateKey: ymdKey(y, m, d),
    solarLabel: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    weekdayLabel: `周${WEEKDAYS[date.getDay()]}`,
    dayNumber: d,
    lunarLabel: lunarLabel ? lunarLabel.replace(/^农历/, '') : '—',
    yearGanZhi: yearGZ,
    monthGanZhi: monthGZ,
    dayGanZhi: dayGZ,
    zodiac,
    constellation: constellationOf(date),
    solarTerm,
    weekOfYear: weekOfYear(date),
    dayOfYear: dayOfYear(date),
    ganZhiLine: `${yearGZ}（${zodiac}）年 ${monthGZ}月 ${dayGZ}日`
  }
}
