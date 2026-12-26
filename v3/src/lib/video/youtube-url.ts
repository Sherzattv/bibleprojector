/**
 * Разбор ссылок YouTube, которые вставляет оператор: обычные, youtu.be,
 * shorts, live, код для вставки — и время начала.
 * Чистый модуль — покрыт tests/video/youtube-url.test.ts.
 */

export interface VideoLink {
  kind: 'video'
  videoId: string
  /** С какой секунды начать; 0 — с начала */
  start: number
}

/** Ссылка ведёт на YouTube, но это не ролик: объясняем, а не ищем её в Библии */
export interface UnsupportedLink {
  kind: 'unsupported'
  reason: string
}

const VIDEO_ID = /^[\w-]{11}$/
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
])
const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be'])
/** Пути вида /shorts/<id> */
const ID_PATHS = new Set(['shorts', 'live', 'embed', 'v', 'e'])

/** Больше суток ролик не начинают — защита от мусора в адресе */
const START_MAX = 24 * 60 * 60

/** Ссылка внутри текста: «Смотри: https://youtu.be/…» или код <iframe src="…"> */
const LINK_IN_TEXT =
  /(?<![\w.-])(?:https?:\/\/)?(?:[\w-]+\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)(?:\/[^\s"'<>]*)?/i

/** «90», «90s», «1m30s», «1h2m3s», «1:30», «1:02:03» → секунды; не время — null */
export function parseTime(raw: string): number | null {
  const text = raw.trim().toLowerCase()
  if (!text) return null
  if (/^\d+(\.\d+)?s?$/.test(text)) return clampStart(parseFloat(text))
  if (/^\d+(:\d{1,2}){1,2}$/.test(text)) {
    return clampStart(text.split(':').reduce((acc, part) => acc * 60 + Number(part), 0))
  }
  const units = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text)
  if (!units) return null
  const [, h = '0', m = '0', s = '0'] = units
  return clampStart(Number(h) * 3600 + Number(m) * 60 + Number(s))
}

function clampStart(seconds: number): number {
  return Math.min(START_MAX, Math.max(0, Math.floor(seconds)))
}

/** 0:05, 4:05, 1:02:03 */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

function startFrom(url: URL): number {
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''))
  for (const value of [
    url.searchParams.get('t'),
    url.searchParams.get('start'),
    url.searchParams.get('time_continue'),
    hash.get('t'),
  ]) {
    const seconds = value === null ? null : parseTime(value)
    if (seconds !== null) return seconds
  }
  return 0
}

/** null — это не ссылка YouTube, пусть запрос ищется как обычно */
export function parseYouTubeLink(input: string): VideoLink | UnsupportedLink | null {
  const found = LINK_IN_TEXT.exec(input)?.[0].replaceAll('&amp;', '&')
  if (!found) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(found) ? found : `https://${found}`)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)

  let id: string | null = null
  if (SHORT_HOSTS.has(host)) id = parts[0] ?? null
  else if (YOUTUBE_HOSTS.has(host)) {
    id = ID_PATHS.has(parts[0]) ? (parts[1] ?? null) : url.searchParams.get('v')
  } else return null

  // Прощаем хвост от предложения: «…/dQw4w9WgXcQ.» или «…WgXcQ)»
  const clean = id?.replace(/[.,;:!?)\]]+$/, '') ?? ''
  if (VIDEO_ID.test(clean)) return { kind: 'video', videoId: clean, start: startFrom(url) }

  if (parts[0] === 'playlist' || url.searchParams.has('list')) {
    return {
      kind: 'unsupported',
      reason: 'Это ссылка на плейлист. Откройте в нём нужный ролик и скопируйте его ссылку.',
    }
  }
  if (parts[0] === 'clip') {
    return {
      kind: 'unsupported',
      reason: 'Это ссылка на клип. Откройте полный ролик и скопируйте его ссылку.',
    }
  }
  if (parts[0]?.startsWith('@') || parts[0] === 'channel' || parts[0] === 'c') {
    return {
      kind: 'unsupported',
      reason: 'Это ссылка на канал. Откройте сам ролик и скопируйте его ссылку.',
    }
  }
  return {
    kind: 'unsupported',
    reason: 'В ссылке нет ролика. Скопируйте её ещё раз: «Поделиться» → «Копировать».',
  }
}

/** Картинка ролика без чёрных полос — для карточек пульта */
export function posterUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
}
