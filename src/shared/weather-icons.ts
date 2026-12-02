/** 首页天气简洁 SVG：按中文描述归类。 */

export type WeatherIconKind =
  | 'sunny'
  | 'partly'
  | 'cloudy'
  | 'rain'
  | 'heavyrain'
  | 'snow'
  | 'fog'
  | 'thunder'
  | 'unknown'

export function weatherIconKindFromText(text: string): WeatherIconKind {
  const t = String(text ?? '').trim()
  if (!t || t === '未知' || t === '暂不可用' || t === '加载中…') {
    return 'unknown'
  }
  if (/雷/.test(t)) {
    return 'thunder'
  }
  if (/雪|冰粒|冻雨/.test(t)) {
    return 'snow'
  }
  if (/雾|霾|烟/.test(t)) {
    return 'fog'
  }
  if (/暴雨|大雨|强阵雨|强雨/.test(t)) {
    return 'heavyrain'
  }
  if (/雨|毛毛雨/.test(t)) {
    return 'rain'
  }
  if (/阴/.test(t)) {
    return 'cloudy'
  }
  if (/多云|少云|晴间/.test(t)) {
    return 'partly'
  }
  if (/晴/.test(t)) {
    return 'sunny'
  }
  return 'unknown'
}

function svg(body: string, size: number): string {
  return (
    `<svg class="weather-icon-svg" viewBox="0 0 24 24" width="${size}" height="${size}" ` +
    `aria-hidden="true" focusable="false">${body}</svg>`
  )
}

/** 返回 inline SVG HTML（浅色卡用 slate 填充）。 */
export function weatherIconSvg(kind: WeatherIconKind, size = 24): string {
  const sun = `<circle cx="12" cy="12" r="4.2" fill="currentColor"/>` +
    `<g stroke="currentColor" stroke-width="1.7" stroke-linecap="round">` +
    `<path d="M12 2.8v2.2M12 19v2.2M2.8 12h2.2M19 12h2.2M5.1 5.1l1.6 1.6M17.3 17.3l1.6 1.6M5.1 18.9l1.6-1.6M17.3 6.7l1.6-1.6"/>` +
    `</g>`
  const cloud =
    `<path fill="currentColor" d="M8.2 17.4h9.1a3.5 3.5 0 0 0 .4-7 5.1 5.1 0 0 0-9.7 1.5 3.4 3.4 0 0 0 .2 5.5z"/>`
  const cloudSmall =
    `<path fill="currentColor" d="M9 15.8h7.2a2.8 2.8 0 0 0 .3-5.6 4.1 4.1 0 0 0-7.8 1.2 2.7 2.7 0 0 0 .3 4.4z"/>`
  const drops =
    `<g fill="currentColor"><circle cx="9.2" cy="19.2" r="1.05"/><circle cx="12.4" cy="20.2" r="1.05"/><circle cx="15.4" cy="19.2" r="1.05"/></g>`
  const heavyDrops =
    `<g fill="currentColor"><circle cx="8.6" cy="18.6" r="1"/><circle cx="11.4" cy="20.2" r="1"/><circle cx="14.2" cy="18.6" r="1"/><circle cx="16.8" cy="20.2" r="1"/></g>`
  const snow =
    `<g stroke="currentColor" stroke-width="1.4" stroke-linecap="round">` +
    `<path d="M12 17.2v4.2M10 18.4l4 2.4M14 18.4l-4 2.4"/></g>`
  const bolt =
    `<path fill="currentColor" d="M12.8 14.2 11 18.8h2.2l-1.1 3.4 4.2-5.8h-2.4l1.4-2.2z"/>`
  const fogLines =
    `<g stroke="currentColor" stroke-width="1.6" stroke-linecap="round">` +
    `<path d="M5 14.2h14M6.5 17h11M8 19.8h8"/></g>`

  switch (kind) {
    case 'sunny':
      return svg(sun, size)
    case 'partly':
      return svg(
        `<g transform="translate(-2.2,-2.4) scale(0.72)">${sun}</g>${cloudSmall}`,
        size
      )
    case 'cloudy':
      return svg(cloud, size)
    case 'rain':
      return svg(`${cloudSmall}${drops}`, size)
    case 'heavyrain':
      return svg(`${cloudSmall}${heavyDrops}`, size)
    case 'snow':
      return svg(`${cloudSmall}${snow}`, size)
    case 'thunder':
      return svg(`${cloudSmall}${bolt}`, size)
    case 'fog':
      return svg(`${cloudSmall}${fogLines}`, size)
    default:
      return svg(
        `<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/>` +
          `<path d="M12 8.2v5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>` +
          `<circle cx="12" cy="16.4" r="1" fill="currentColor"/>`,
        size
      )
  }
}

export function weatherIconHtml(text: string, size = 24): string {
  return weatherIconSvg(weatherIconKindFromText(text), size)
}
