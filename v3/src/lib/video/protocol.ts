/**
 * Протокол плеера YouTube: что показать, чего пульт хочет от плеера, что
 * плеер отвечает и какие команды понимает. Всё — простые объекты: они
 * проходят через BroadcastChannel, PresentationConnection и JSON, поэтому
 * тем же путём плеером сможет управлять и телефон.
 * Чистый модуль — покрыт tests/video/protocol.test.ts.
 */

/** Ролик, с которым работает оператор */
export interface VideoRef {
  videoId: string
  /** С какой секунды начинать */
  start: number
  title: string
}

/** Видео — на экран зала; музыка — плеер в пульте, на экране наши слайды */
export type VideoMode = 'video' | 'music'

export const FALLBACK_TITLE = 'Ролик YouTube'
const TITLE_MAX = 200
const VIDEO_ID = /^[\w-]{11}$/

/**
 * Чего пульт хочет от плеера — целиком, а не потоком команд: потерянное
 * сообщение или перезагруженный экран ничего не сбивают, следующее
 * состояние всё исправит.
 */
export interface VideoPlan {
  /** Один запуск ролика. Другая сессия — ролик готовится заново */
  session: string
  videoId: string
  /** С какой секунды загружать; после загрузки место меняет только seek */
  startAt: number
  play: boolean
  /** Перемотка: новый n — новая перемотка */
  seek: { n: number; to: number } | null
  /** 0…100 */
  volume: number
  muted: boolean
}

export type PlayerPhase =
  /** Плеер ещё не ответил */
  | 'loading'
  /** Готов, ждёт запуска */
  | 'ready'
  /** Запуск попросили, картинка ещё не пошла: загрузка или реклама */
  | 'starting'
  | 'playing'
  /** Шёл и встал: не хватает интернета */
  | 'buffering'
  | 'paused'
  | 'ended'
  /** Браузер не дал включить звук без нажатия в этом окне */
  | 'blocked'
  | 'error'

const PHASES: readonly PlayerPhase[] = [
  'loading',
  'ready',
  'starting',
  'playing',
  'buffering',
  'paused',
  'ended',
  'blocked',
  'error',
]

/** Что плеер сообщает о себе */
export interface PlayerStatus {
  session: string
  phase: PlayerPhase
  time: number
  /** 0 — ещё неизвестна: YouTube называет её с началом показа */
  duration: number
  /**
   * Чего от плеера хотел пульт в этот момент (plan.play). По нему видно, что
   * доклад устарел или что паузу нажали на самом плеере, мимо пульта
   */
  asked: boolean
  /** Код YouTube или свой (см. PLAYER_ERROR); null — всё в порядке */
  error: number | null
  /** Название из самого плеера; пусто — не сообщил */
  title: string
}

/** Коды YouTube (iframe_api_reference#onError) и свои — отрицательные */
export const PLAYER_ERROR = {
  badRequest: 2,
  html5: 5,
  notFound: 100,
  embedForbidden: 101,
  embedForbiddenAlias: 150,
  noReferer: 153,
  /** Не загрузился сам плеер: нет сети или youtube.com закрыт */
  noPlayer: -1,
  /** Плеер загрузился, но молчит */
  noAnswer: -2,
} as const

/** Команды плеера — их шлют кнопки, клавиши и любой другой пульт */
export type PlayerCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'toggle' }
  | { type: 'seek'; to: number }
  | { type: 'skip'; by: number }
  | { type: 'volume'; value: number }
  | { type: 'mute'; on: boolean }
  | { type: 'stop' }

/** Снимок для чужого пульта: что играет и в каком состоянии */
export interface PlayerSnapshot {
  /** screen — ролик на экране зала, desk — музыка из пульта */
  role: 'screen' | 'desk'
  videoId: string
  title: string
  phase: PlayerPhase
  time: number
  duration: number
  volume: number
  muted: boolean
  error: number | null
}

/**
 * Что с роликом в эфире — одним словом, без времени: этого хватает телефону,
 * который видит ролик, но не управляет им, и меняется оно редко
 */
export type AirVideo = 'shown' | 'paused' | 'ended' | 'error'
const AIR_VIDEO: readonly AirVideo[] = ['shown', 'paused', 'ended', 'error']

export function normalizeAirVideo(value: unknown): AirVideo | null {
  return AIR_VIDEO.includes(value as AirVideo) ? (value as AirVideo) : null
}

export const SKIP_SECONDS = 10
export const VOLUME_STEP = 5

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function clampVolume(value: number): number {
  return Math.round(Math.min(100, Math.max(0, finite(value) ? value : 0)))
}

/** Ролик из хранилища, файла или чужого сообщения; мусор — null */
export function normalizeVideoRef(value: unknown): VideoRef | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.videoId !== 'string' || !VIDEO_ID.test(raw.videoId)) return null
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, TITLE_MAX) : ''
  return {
    videoId: raw.videoId,
    start: finite(raw.start) && raw.start > 0 ? Math.floor(raw.start) : 0,
    title: title || FALLBACK_TITLE,
  }
}

/** Экран не принимает план на веру: битое сообщение не должно его ронять */
export function normalizeVideoPlan(value: unknown): VideoPlan | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.session !== 'string' || !raw.session) return null
  if (typeof raw.videoId !== 'string' || !VIDEO_ID.test(raw.videoId)) return null
  const seek = raw.seek as { n?: unknown; to?: unknown } | null | undefined
  return {
    session: raw.session,
    videoId: raw.videoId,
    startAt: finite(raw.startAt) ? Math.max(0, raw.startAt) : 0,
    play: raw.play === true,
    seek: seek && finite(seek.n) && finite(seek.to) ? { n: seek.n, to: Math.max(0, seek.to) } : null,
    volume: finite(raw.volume) ? clampVolume(raw.volume) : 100,
    muted: raw.muted === true,
  }
}

export function normalizePlayerStatus(value: unknown): PlayerStatus | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.session !== 'string' || !PHASES.includes(raw.phase as PlayerPhase)) return null
  return {
    session: raw.session,
    phase: raw.phase as PlayerPhase,
    time: finite(raw.time) ? Math.max(0, raw.time) : 0,
    duration: finite(raw.duration) ? Math.max(0, raw.duration) : 0,
    asked: raw.asked === true,
    error: finite(raw.error) ? raw.error : null,
    title: typeof raw.title === 'string' ? raw.title.slice(0, TITLE_MAX) : '',
  }
}

/** Команда от чужого пульта; непонятная — null */
export function normalizePlayerCommand(value: unknown): PlayerCommand | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  switch (raw.type) {
    case 'play':
    case 'pause':
    case 'toggle':
    case 'stop':
      return { type: raw.type }
    case 'seek':
      return finite(raw.to) ? { type: 'seek', to: Math.max(0, raw.to) } : null
    case 'skip':
      return finite(raw.by) ? { type: 'skip', by: raw.by } : null
    case 'volume':
      return finite(raw.value) ? { type: 'volume', value: clampVolume(raw.value) } : null
    case 'mute':
      return typeof raw.on === 'boolean' ? { type: 'mute', on: raw.on } : null
    default:
      return null
  }
}

/** Новый запуск ролика — стоит на месте, пока не попросят играть */
export function createPlan(
  session: string,
  ref: Pick<VideoRef, 'videoId' | 'start'>,
  sound: { volume: number; muted: boolean },
): VideoPlan {
  return {
    session,
    videoId: ref.videoId,
    startAt: ref.start,
    play: false,
    seek: null,
    volume: clampVolume(sound.volume),
    muted: sound.muted,
  }
}

function seekTo(plan: VideoPlan, to: number, duration: number): VideoPlan {
  // В самый конец не перематываем: ролик тут же закончился бы
  const end = duration > 1 ? duration - 1 : Infinity
  return { ...plan, seek: { n: (plan.seek?.n ?? 0) + 1, to: Math.min(end, Math.max(0, to)) } }
}

/**
 * Команда → новый план. stop здесь не живёт: он убирает ролик целиком, и
 * решает это владелец плана.
 */
export function applyPlayerCommand(
  plan: VideoPlan,
  command: Exclude<PlayerCommand, { type: 'stop' }>,
  status: PlayerStatus | null,
): VideoPlan {
  const current = status?.session === plan.session ? status : null
  switch (command.type) {
    case 'toggle':
      return applyPlayerCommand(plan, { type: isPlaying(plan, current) ? 'pause' : 'play' }, status)
    case 'play':
      // Закончившийся ролик играет с того же места, с какого его начинали
      return current?.phase === 'ended'
        ? { ...seekTo(plan, plan.startAt, current.duration), play: true }
        : { ...plan, play: true }
    case 'pause':
      return { ...plan, play: false }
    case 'seek':
      return seekTo(plan, command.to, current?.duration ?? 0)
    case 'skip':
      return seekTo(plan, (current?.time ?? plan.startAt) + command.by, current?.duration ?? 0)
    case 'volume':
      return { ...plan, volume: clampVolume(command.value), muted: false }
    case 'mute':
      return { ...plan, muted: command.on }
  }
}

/** Идёт ли ролик — или вот-вот пойдёт: по этому решаем, что сделает Space */
export function isPlaying(plan: VideoPlan, status: PlayerStatus | null): boolean {
  if (!plan.play) return false
  const phase = status?.session === plan.session ? status.phase : 'loading'
  return phase !== 'ended' && phase !== 'error' && phase !== 'blocked'
}

/** Сколько осталось; null — длительность ещё неизвестна или это прямой эфир */
export function timeLeft(status: PlayerStatus | null): number | null {
  if (!status || status.duration <= 0) return null
  return Math.max(0, status.duration - status.time)
}
