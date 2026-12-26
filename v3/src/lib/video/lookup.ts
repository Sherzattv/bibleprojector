/**
 * Название и доступность ролика до загрузки плеера — открытая справка
 * YouTube (oEmbed), ключ не нужен. Справка только помогает: не ответила или
 * браузер её не пустил — «unknown», а ролик всё равно проверит сам плеер.
 */
import type { LookupResult } from './messages'

export interface VideoLookup {
  result: LookupResult
  title: string
  author: string
}

const TIMEOUT_MS = 6000

export async function lookupVideo(videoId: string): Promise<VideoLookup> {
  const none = (result: LookupResult): VideoLookup => ({ result, title: '', author: '' })
  const page = `https://www.youtube.com/watch?v=${videoId}`
  try {
    const response = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(page)}`,
      { signal: AbortSignal.timeout(TIMEOUT_MS), credentials: 'omit' },
    )
    if (response.status === 401 || response.status === 403) return none('forbidden')
    if (response.status === 400 || response.status === 404) return none('missing')
    if (!response.ok) return none('unknown')
    const data = (await response.json()) as { title?: unknown; author_name?: unknown }
    return {
      result: 'found',
      title: typeof data.title === 'string' ? data.title : '',
      author: typeof data.author_name === 'string' ? data.author_name : '',
    }
  } catch {
    return none('unknown')
  }
}
