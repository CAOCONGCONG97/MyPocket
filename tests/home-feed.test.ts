import { describe, expect, it } from 'vitest'
import {
  HOT_LIST_LIMIT,
  formatHeat,
  ithomeArticleUrl,
  normalizeHomeFeedPrefs,
  parseWttrWeather,
  weatherTextFromCode,
  zhihuQuestionUrl
} from '../src/shared/home-feed'

describe('home feed helpers', () => {
  it('maps weather codes and formats heat', () => {
    expect(HOT_LIST_LIMIT).toBe(5)
    expect(weatherTextFromCode(113)).toBe('晴')
    expect(weatherTextFromCode(308)).toBe('大雨')
    expect(formatHeat(12345)).toBe('1.2万')
    expect(ithomeArticleUrl(1035602)).toBe('https://www.ithome.com/0/1035/602.htm')
    expect(
      zhihuQuestionUrl({ url: 'https://api.zhihu.com/questions/2110360942190109969', id: 2110360942190109969 })
    ).toBe('https://www.zhihu.com/question/2110360942190109969')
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

  it('parses wttr payload into a compact snapshot', () => {
    const result = parseWttrWeather(
      {
        current_condition: [{ temp_C: '12', weatherCode: '113' }],
        nearest_area: [{ areaName: [{ value: 'Hangzhou' }], region: [{ value: 'Zhejiang' }] }],
        weather: [
          {
            date: '2026-12-02',
            maxtempC: '15',
            mintempC: '8',
            hourly: [{ weatherCode: '113' }, {}, {}, {}, { weatherCode: '116' }]
          },
          {
            date: '2026-12-03',
            maxtempC: '14',
            mintempC: '7',
            hourly: [{ weatherCode: '119' }]
          }
        ]
      },
      '杭州',
      1
    )
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.data.temp).toBe(12)
    expect(result.data.text).toBe('晴')
    expect(result.data.days).toHaveLength(2)
    expect(result.data.days[0]?.text).toBe('少云')
  })
})
