import { describe, expect, it } from 'vitest'
import {
  HOT_LIST_LIMIT,
  formatHeat,
  ithomeArticleUrl,
  localizeCityName,
  normalizeHomeFeedPrefs,
  parseMetForecast,
  parseOpenMeteoForecast,
  parseWttrWeather,
  pickGeoPlace,
  resolveWeatherText,
  weatherTextFromCode,
  zhihuQuestionUrl
} from '../src/shared/home-feed'

describe('home feed helpers', () => {
  it('maps weather codes and formats heat', () => {
    expect(HOT_LIST_LIMIT).toBe(5)
    expect(weatherTextFromCode(113)).toBe('晴')
    expect(weatherTextFromCode(149)).toBe('雾霾')
    expect(weatherTextFromCode(308)).toBe('大雨')
    expect(resolveWeatherText(149, [{ value: 'Smoky haze' }])).toBe('雾霾')
    expect(resolveWeatherText('partlycloudy_day')).toBe('多云')
    expect(resolveWeatherText('unknown', [{ value: 'Smoky haze' }])).toBe('雾霾')
    expect(formatHeat(12345)).toBe('1.2万')
    expect(ithomeArticleUrl(1035602)).toBe('https://www.ithome.com/0/1035/602.htm')
    expect(
      zhihuQuestionUrl({ url: 'https://api.zhihu.com/questions/2110360942190109969', id: 2110360942190109969 })
    ).toBe('https://www.zhihu.com/question/2110360942190109969')
  })

  it('keeps Chinese city labels', () => {
    expect(localizeCityName('北京', 'Beijing')).toBe('北京')
    expect(localizeCityName('Beijing', 'Beijing')).toBe('北京')
    expect(localizeCityName('Dizhai', '狄寨')).toBe('狄寨')
    const place = pickGeoPlace(
      [
        { name: 'Dizhai', latitude: 1, longitude: 1, country_code: 'CN' },
        { name: '狄寨', latitude: 34.2, longitude: 109.1, country_code: 'CN', admin1: '陕西', timezone: 'Asia/Shanghai' }
      ],
      'Dizhai'
    )
    expect(place?.name).toBe('狄寨')
  })

  it('normalizes hot source prefs and keeps at least known sources', () => {
    const prefs = normalizeHomeFeedPrefs({
      weatherCity: ' 杭州 ',
      hotSources: [
        { id: 'bilibili', enabled: true },
        { id: 'weibo', enabled: false },
        { id: 'unknown', enabled: true }
      ],
      activeHotSource: 'weibo'
    })
    expect(prefs.weatherCity).toBe('杭州')
    expect(prefs.hotSources[0]?.id).toBe('bilibili')
    expect(prefs.hotSources.find((item) => item.id === 'weibo')?.enabled).toBe(false)
    expect(prefs.hotSources.map((item) => item.id)).toContain('baidu')
    expect(prefs.hotSources.map((item) => item.id)).toContain('zhihu')
    expect(prefs.activeHotSource).toBe('bilibili')
  })

  it('parses wttr payload with Chinese labels only', () => {
    const result = parseWttrWeather(
      {
        current_condition: [{ temp_C: '7', weatherCode: '149', weatherDesc: [{ value: 'Smoky haze' }] }],
        nearest_area: [{ areaName: [{ value: 'Beijing' }], region: [{ value: 'Beijing' }] }],
        weather: [
          {
            date: '2026-12-02',
            maxtempC: '8',
            mintempC: '1',
            hourly: [{ weatherCode: '149', weatherDesc: [{ value: 'Smoky haze' }] }]
          },
          {
            date: '2026-12-03',
            maxtempC: '7',
            mintempC: '1',
            hourly: [{ weatherCode: '113' }]
          }
        ]
      },
      '北京',
      1
    )
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.provider).toBe('wttr.in')
    expect(result.data.city).toBe('北京')
    expect(result.data.text).toBe('雾霾')
    expect(result.data.days[0]?.text).toBe('雾霾')
    expect(result.data.days[0]?.text).not.toMatch(/[A-Za-z]/)
  })

  it('builds five-day snapshot from met.no series', () => {
    const series = [
      {
        time: '2026-12-02T04:00:00Z',
        data: {
          instant: { details: { air_temperature: 7 } },
          next_12_hours: { summary: { symbol_code: 'fog' } }
        }
      },
      {
        time: '2026-12-02T10:00:00Z',
        data: {
          instant: { details: { air_temperature: 8 } },
          next_12_hours: { summary: { symbol_code: 'fog' } }
        }
      },
      {
        time: '2026-12-03T04:00:00Z',
        data: {
          instant: { details: { air_temperature: 1 } },
          next_12_hours: { summary: { symbol_code: 'clearsky_day' } }
        }
      },
      {
        time: '2026-12-04T04:00:00Z',
        data: {
          instant: { details: { air_temperature: 0 } },
          next_12_hours: { summary: { symbol_code: 'fair_day' } }
        }
      },
      {
        time: '2026-12-05T04:00:00Z',
        data: {
          instant: { details: { air_temperature: 2 } },
          next_12_hours: { summary: { symbol_code: 'lightrain' } }
        }
      },
      {
        time: '2026-12-06T04:00:00Z',
        data: {
          instant: { details: { air_temperature: 3 } },
          next_12_hours: { summary: { symbol_code: 'cloudy' } }
        }
      }
    ]
    const result = parseMetForecast(
      series,
      { name: '北京', latitude: 39.9, longitude: 116.4, timezone: 'Asia/Shanghai' },
      '北京',
      1
    )
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.provider).toBe('met.no')
    expect(result.data.city).toBe('北京')
    expect(result.data.days).toHaveLength(5)
    expect(result.data.text).toBe('雾')
    expect(result.data.days.every((day) => !/[A-Za-z]/.test(day.text))).toBe(true)
  })

  it('parses current, hourly and daily fields from open-meteo', () => {
    const result = parseOpenMeteoForecast(
      {
        current: {
          time: '2026-12-10T10:00',
          temperature_2m: 4.2,
          relative_humidity_2m: 68,
          precipitation: 0,
          weather_code: 45,
          pressure_msl: 977.2,
          wind_speed_10m: 1.2,
          wind_direction_10m: 225
        },
        hourly: {
          time: ['2026-12-10T10:00', '2026-12-10T11:00'],
          temperature_2m: [4.2, 5.1],
          weather_code: [45, 1]
        },
        daily: {
          time: ['2026-12-10', '2026-12-11'],
          weather_code: [45, 3],
          temperature_2m_max: [8, 7],
          temperature_2m_min: [-2, -1],
          sunrise: ['2026-12-10T07:39'],
          sunset: ['2026-12-10T17:34']
        }
      },
      { name: '泾阳', latitude: 34.5, longitude: 108.8, admin1: '陕西', timezone: 'Asia/Shanghai' },
      '泾阳',
      1,
      72
    )
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.data.temp).toBe(4)
    expect(result.data.text).toBe('雾')
    expect(result.data.hours?.[0]?.time).toBe('10:00')
    expect(result.data.days).toHaveLength(2)
    expect(result.data.sunrise).toBe('07:39')
    expect(result.data.aqiLabel).toBe('良')
    expect(result.data.windText).toContain('西南')
  })
})
