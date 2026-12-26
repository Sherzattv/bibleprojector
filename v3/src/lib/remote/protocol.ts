/**
 * Протокол связи телефон ↔ комната ↔ экран. Общий для пульта на телефоне,
 * страницы экрана (/tv/) и Worker'а (worker/room.ts): формат сообщений
 * меняется сразу у всех. Чистый модуль — покрыт tests/remote/protocol.test.ts.
 *
 * Комната — это один экран и его телефоны. Её id неугадываем (128 бит) и живёт
 * только в QR-коде и в памяти подключённых устройств.
 */

/** Версия протокола — первый subprotocol WebSocket */
export const PROTOCOL = 'bp1'
/** Путь, который обслуживает Worker; всё остальное на сайте — статика */
export const API_PREFIX = '/api/'
/** Проверка связи: по ответу видно, исчерпан ли дневной лимит */
export const HEALTH_PATH = '/api/health'
/** Шесть цифр с экрана → комната и код, как в QR (POST) */
export const SHORT_PATH = '/api/code'

/** Признак жизни: на него отвечает сама платформа, не будя комнату */
export const PING = 'p'
export const PONG = 'P'

/** Больше этого комната не принимает: слайд — это килобайты */
export const MAX_MESSAGE = 128 * 1024

const ROOM_BYTES = 16
const KEY_BYTES = 16
const CODE_BYTES = 6
const ROOM_RE = /^[A-Za-z0-9_-]{22}$/
const CODE_RE = /^[A-Za-z0-9_-]{8}$/

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** Случайная строка base64url без дополнения */
export function randomId(bytes: number): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes))
  let out = ''
  for (let i = 0; i < raw.length; i += 3) {
    const n = (raw[i] << 16) | ((raw[i + 1] ?? 0) << 8) | (raw[i + 2] ?? 0)
    const chars = Math.min(raw.length - i, 3) + 1
    for (let c = 0; c < chars; c++) out += ALPHABET[(n >> (18 - 6 * c)) & 63]
  }
  return out
}

export const newRoomId = () => randomId(ROOM_BYTES)
/** Ключ устройства: его придумывает само устройство и предъявляет при каждом входе */
export const newKey = () => randomId(KEY_BYTES)
/** Код сопряжения: одноразовый, лежит в QR рядом с id комнаты */
export const newCode = () => randomId(CODE_BYTES)

export const isRoomId = (v: unknown): v is string => typeof v === 'string' && ROOM_RE.test(v)
export const isKey = isRoomId
export const isCode = (v: unknown): v is string => typeof v === 'string' && CODE_RE.test(v)

// ── Ссылка из QR-кода ──────────────────────────────────

/** Страница пульта на телефоне */
export const PHONE_PATH = '/p/'

/**
 * Адрес сайта для ссылки. На телевизоре адрес набирают без https, а телефону
 * нужна защищённая страница: без неё нет ни блокировки сна, ни «поделиться».
 * Локальную сеть (проверка с настоящим телефоном) не трогаем.
 */
export function publicOrigin(origin: string): string {
  const local = /^http:\/\/(localhost|[\d.]+|\[.*\]|[^/:]+\.local)(:\d+)?$/.test(origin)
  return local ? origin : origin.replace(/^http:/, 'https:')
}

/**
 * Комната и код едут после «#»: эту часть адреса браузер не отправляет на
 * сервер, поэтому она не оседает в журналах и превью мессенджеров
 */
export function pairingUrl(origin: string, room: string, code: string): string {
  return `${publicOrigin(origin)}${PHONE_PATH}#${room}${code}`
}

export function parsePairing(hash: string): { room: string; code: string | null } | null {
  const raw = hash.replace(/^#/, '')
  const room = raw.slice(0, 22)
  if (!isRoomId(room)) return null
  const code = raw.slice(22)
  return { room, code: isCode(code) ? code : null }
}

// ── Кто подключается ───────────────────────────────────

/**
 * screen — экран; phone — уже знакомый пульт; join — новый телефон с кодом;
 * host — пульт на компьютере, который сам открывает комнату
 */
export type Credentials =
  | { role: 'screen'; key: string }
  | { role: 'phone'; key: string }
  | { role: 'host'; key: string }
  | { role: 'join'; key: string; code: string }

const ROLE_LETTER = { screen: 's', phone: 'k', host: 'h', join: 'j' } as const

/**
 * Ключи едут в Sec-WebSocket-Protocol, а не в адресе: адреса попадают в
 * журналы запросов, заголовок — нет
 */
export function credentialProtocols(c: Credentials): string[] {
  const secret = c.role === 'join' ? `${c.key}.${c.code}` : c.key
  return [PROTOCOL, `${ROLE_LETTER[c.role]}.${secret}`]
}

export function parseCredentials(header: string | null): Credentials | null {
  const [version, auth] = (header ?? '').split(',').map((s) => s.trim())
  if (version !== PROTOCOL || !auth) return null
  const [letter, key, code] = auth.split('.')
  if (!isKey(key)) return null
  if (letter === 's') return { role: 'screen', key }
  if (letter === 'k') return { role: 'phone', key }
  if (letter === 'h') return { role: 'host', key }
  if (letter === 'j' && isCode(code)) return { role: 'join', key, code }
  return null
}

export function roomSocketUrl(origin: string, room: string): string {
  return `${origin.replace(/^http/, 'ws')}${API_PREFIX}room/${room}`
}

// ── Сообщения ──────────────────────────────────────────

/** Почему комната закрыла соединение — код закрытия WebSocket */
export const CLOSE = {
  /** Код из QR уже использован или устарел, просить разрешения тоже нельзя */
  badCode: 4401,
  /** Этого пульта в комнате больше нет: отключили или передали экран другому */
  gone: 4403,
  /** Комнаты нет: истекла или её никогда не было */
  noRoom: 4404,
  /** Тот же пульт открыт в другой вкладке */
  replaced: 4409,
  /** Хозяин отказал */
  refused: 4410,
  /** Слишком много устройств или ожидающих */
  full: 4429,
} as const

/** Что видит зал: содержимое и настройки — ровно то, что понимает экран */
export interface Air {
  content: unknown
  settings: unknown
}

export interface PhoneInfo {
  id: string
  name: string
  owner: boolean
  online: boolean
}

/**
 * Почему экран упрощённый: old — браузер не умеет живые фоны, slow — не
 * хватает мощности, chosen — так открыли сами
 */
export type SimpleReason = 'old' | 'slow' | 'chosen'

/** Экран на связи; mode — полный вид, упрощённый или окно компьютера */
export interface ScreenInfo {
  online: boolean
  mode: 'full' | 'simple' | 'computer' | null
  why?: SimpleReason
}

/** Пульт → комната */
export type FromPhone =
  /** Новое состояние эфира и пульта целиком; n — номер для подтверждения */
  | { t: 'put'; n: number; air: Air; session: unknown }
  /** Ответ хозяина на просьбу второго телефона */
  | { t: 'answer'; id: string; ok: boolean }
  /** Код для ещё одного телефона */
  | { t: 'invite' }
  | { t: 'kick'; id: string }
  /** Попробовать на экране полный вид ещё раз */
  | { t: 'full' }
  /** Уйти самому; последний ушедший возвращает экран к QR-коду */
  | { t: 'leave' }
  /** Отключить экран: все пульты уходят, экран снова ждёт код */
  | { t: 'end' }

/** Экран → комната */
export type FromScreen =
  | { t: 'mode'; mode: 'full' | 'simple'; why?: SimpleReason }
  /** Слайд номер rev действительно показан */
  | { t: 'seen'; rev: number }
  /** Человек у экрана просит код для другого телефона (или передумал) */
  | { t: 'code'; on: boolean }
  /** Код всё ещё на экране, а срок цифр подходит — продлить */
  | { t: 'short' }

/** Комната → пульт */
export type ToPhone =
  | {
      t: 'hi'
      id: string
      owner: boolean
      /** Часы сервера: у телевизора и телефона время расходится */
      now: number
      rev: number
      seen: number
      air: Air | null
      session: unknown
      screen: ScreenInfo
      phones: PhoneInfo[]
      asks: Array<{ id: string; name: string }>
    }
  | { t: 'ok'; n: number; rev: number }
  | { t: 'seen'; rev: number }
  /** Другой пульт изменил эфир */
  | { t: 'sync'; rev: number; air: Air; session: unknown }
  | { t: 'screen'; screen: ScreenInfo }
  | { t: 'phones'; phones: PhoneInfo[]; owner: boolean }
  | { t: 'asks'; asks: Array<{ id: string; name: string }> }
  | { t: 'invite'; code: string; until: number }
  /** Те же права, что у кода, цифрами — продиктовать или набрать */
  | { t: 'short'; code: string; short: string }
  /** Ждём разрешения хозяина */
  | { t: 'wait' }

/** Комната → экран */
export type ToScreen =
  | { t: 'room'; now: number; code: string | null; paired: boolean; rev: number; air: Air | null }
  | { t: 'code'; code: string | null; paired: boolean; name?: string }
  | { t: 'air'; rev: number; air: Air | null }
  | { t: 'short'; code: string; short: string; until: number }
  /** Оператор просит попробовать полный вид */
  | { t: 'full' }

export function parseMessage(raw: unknown): { t: string; [k: string]: unknown } | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) return null
  try {
    const v = JSON.parse(raw) as unknown
    return v && typeof v === 'object' && typeof (v as { t?: unknown }).t === 'string'
      ? (v as { t: string })
      : null
  } catch {
    return null
  }
}

/** Как назвать телефон хозяину: «Samsung просит управлять экраном» */
export function deviceName(userAgent: string | null): string {
  const ua = userAgent ?? ''
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) {
    if (/SamsungBrowser|SM-[A-Z]/.test(ua)) return 'Samsung'
    if (/Redmi|Xiaomi|POCO|\bMi\b/i.test(ua)) return 'Xiaomi'
    if (/Huawei|Honor/i.test(ua)) return 'Huawei'
    if (/Pixel/.test(ua)) return 'Pixel'
    return 'Android'
  }
  if (/Windows/.test(ua)) return 'Компьютер Windows'
  if (/Macintosh/.test(ua)) return 'Mac'
  return 'Телефон'
}
