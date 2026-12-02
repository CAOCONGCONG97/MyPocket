import {
  HOT_LIST_LIMIT,
  formatHeat,
  ithomeArticleUrl,
  zhihuQuestionUrl,
  type HotItem,
  type HotListResult,
  type HotSourceId
} from '../shared/home-feed'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'User-Agent': UA,
      Accept: 'application/json,text/plain,*/*',
      ...(init?.headers ?? {})
    },
    signal: AbortSignal.timeout(12000)
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.json()
}

function takeItems(items: HotItem[], limit = HOT_LIST_LIMIT): HotItem[] {
  return items
    .filter((item) => item.title && item.url)
    .slice(0, limit)
    .map((item, index) => ({ ...item, rank: index + 1 }))
}

function collectBaiduItems(raw: unknown): HotItem[] {
  const items: HotItem[] = []
  const walk = (node: unknown): void => {
    if (!node) {
      return
    }
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    if (typeof node !== 'object') {
      return
    }
    const record = node as Record<string, unknown>
    const title = String(record.word ?? record.query ?? '').trim()
    const url = String(record.url ?? '').trim()
    if (title && url.startsWith('http')) {
      items.push({ rank: items.length + 1, title, url, heat: formatHeat(record.hotScore ?? record.rawHot) })
    }
    for (const value of Object.values(record)) {
      if (value && typeof value === 'object') {
        walk(value)
      }
    }
  }
  walk(raw)
  const dedup = new Map<string, HotItem>()
  for (const item of items) {
    if (!dedup.has(item.title)) {
      dedup.set(item.title, item)
    }
  }
  return [...dedup.values()]
}

async function fetchWeibo(): Promise<HotItem[]> {
  const raw = (await fetchJson('https://weibo.com/ajax/side/hotSearch', {
    headers: { Referer: 'https://weibo.com/' }
  })) as { data?: { realtime?: Array<Record<string, unknown>> } }
  const list = raw.data?.realtime ?? []
  return takeItems(
    list.map((item, index) => {
      const word = String(item.word ?? item.note ?? '').trim()
      return {
        rank: index + 1,
        title: word,
        url: `https://s.weibo.com/weibo?q=${encodeURIComponent(word)}`,
        heat: formatHeat(item.num)
      }
    })
  )
}

async function fetchBaidu(): Promise<HotItem[]> {
  const raw = await fetchJson('https://top.baidu.com/api/board?platform=wise&tab=realtime')
  return takeItems(collectBaiduItems(raw))
}

async function fetchToutiao(): Promise<HotItem[]> {
  const raw = (await fetchJson('https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc')) as {
    data?: Array<Record<string, unknown>>
  }
  return takeItems(
    (raw.data ?? []).map((item, index) => ({
      rank: index + 1,
      title: String(item.Title ?? '').trim(),
      url: String(item.Url ?? '').trim(),
      heat: formatHeat(item.HotValue)
    }))
  )
}

async function fetchBilibili(): Promise<HotItem[]> {
  const raw = (await fetchJson('https://api.bilibili.com/x/web-interface/popular?ps=20&pn=1')) as {
    data?: { list?: Array<Record<string, unknown>> }
  }
  return takeItems(
    (raw.data?.list ?? []).map((item, index) => {
      const bvid = String(item.bvid ?? '').trim()
      return {
        rank: index + 1,
        title: String(item.title ?? '').trim(),
        url: bvid ? `https://www.bilibili.com/video/${bvid}` : '',
        heat: formatHeat((item.stat as { view?: unknown } | undefined)?.view)
      }
    })
  )
}

async function fetchIthome(): Promise<HotItem[]> {
  const raw = (await fetchJson('https://api.ithome.com/json/newslist/news')) as {
    newslist?: Array<Record<string, unknown>>
  }
  return takeItems(
    (raw.newslist ?? []).map((item, index) => {
      const newsId = Number(item.newsid)
      return {
        rank: index + 1,
        title: String(item.title ?? '').trim(),
        url: Number.isFinite(newsId) ? ithomeArticleUrl(newsId) : ''
      }
    })
  )
}

async function fetchZhihu(): Promise<HotItem[]> {
  const raw = (await fetchJson('https://api.zhihu.com/topstory/hot-list?limit=20')) as {
    data?: Array<Record<string, unknown>>
  }
  return takeItems(
    (raw.data ?? []).map((item, index) => {
      const target = (item.target as Record<string, unknown> | undefined) ?? undefined
      const heatText = String(item.detail_text ?? '').trim()
      return {
        rank: index + 1,
        title: String(target?.title ?? '').trim(),
        url: zhihuQuestionUrl(target),
        heat: heatText || undefined
      }
    })
  )
}

const FETCHERS: Record<HotSourceId, () => Promise<HotItem[]>> = {
  weibo: fetchWeibo,
  baidu: fetchBaidu,
  toutiao: fetchToutiao,
  bilibili: fetchBilibili,
  zhihu: fetchZhihu,
  ithome: fetchIthome
}

export async function fetchHotList(source: HotSourceId): Promise<HotListResult> {
  const fetcher = FETCHERS[source]
  if (!fetcher) {
    return { ok: false, source, message: '未知热搜源' }
  }
  try {
    const items = await fetcher()
    if (items.length === 0) {
      return { ok: false, source, message: '暂无热搜数据，请稍后再试' }
    }
    return { ok: true, source, items, updatedAt: Date.now() }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/abort|timeout/i.test(message)) {
      return { ok: false, source, message: '热搜请求超时，请稍后再试' }
    }
    return { ok: false, source, message: '热搜获取失败，请检查网络后重试' }
  }
}
