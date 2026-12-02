import { formatFeedClock } from '../../../shared/home-feed-cache'

export type FeedMetaView = {
  source: string
  fetchedAt: number
  stale?: boolean
}

export function formatOnlineFeedMeta(meta: FeedMetaView, refreshing = false): string {
  const clock = formatFeedClock(meta.fetchedAt)
  const source = meta.source || '联网数据'
  const stale = meta.stale ? '（缓存）' : ''
  const refresh = refreshing ? ' · 刷新中' : ''
  return `联网数据 · ${source} · 更新于 ${clock}${stale}${refresh}`
}
