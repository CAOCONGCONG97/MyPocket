import { describe, expect, it } from 'vitest'
import { weatherIconHtml, weatherIconKindFromText } from '../src/shared/weather-icons'

describe('weather icons', () => {
  it('maps Chinese weather text to icon kinds', () => {
    expect(weatherIconKindFromText('晴')).toBe('sunny')
    expect(weatherIconKindFromText('少云')).toBe('partly')
    expect(weatherIconKindFromText('多云')).toBe('partly')
    expect(weatherIconKindFromText('阴')).toBe('cloudy')
    expect(weatherIconKindFromText('小雨')).toBe('rain')
    expect(weatherIconKindFromText('大雨')).toBe('heavyrain')
    expect(weatherIconKindFromText('小雪')).toBe('snow')
    expect(weatherIconKindFromText('雾霾')).toBe('fog')
    expect(weatherIconKindFromText('雷阵雨')).toBe('thunder')
  })

  it('builds inline svg markup', () => {
    const html = weatherIconHtml('晴', 24)
    expect(html).toContain('<svg')
    expect(html).toContain('viewBox="0 0 24 24"')
    expect(html).toContain('width="24"')
  })
})
