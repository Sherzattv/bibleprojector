/**
 * Телефон и ролик на компьютере: что компьютер докладывает и что телефон
 * просит. Всё едет внутри общего состояния пультов (remote/session), поэтому
 * комната и Worker о роликах ничего не знают.
 *
 * Состояние целиком ролик не запускает — запускает только просьба: у неё есть
 * номер и срок. Опоздавшая (телефон был без связи) не выполняется: ролик не
 * должен заиграть сам через минуту после нажатия.
 * Чистый модуль — покрыт tests/video/remote.test.ts.
 */
import {
  normalizeAirVideo,
  normalizePlayerCommand,
  normalizePlayerStatus,
  type AirVideo,
  type PlayerCommand,
  type PlayerSnapshot,
} from './protocol'

export type RemoteCommand =
  | PlayerCommand
  /** Показать открытый ролик (или включить открытую музыку) */
  | { type: 'show' }
  /** Песню вывели на экран: пора включить её музыку, если она связана */
  | { type: 'first-slide' }

/** Один и тот же ролик бывает и видео в зале, и музыкой в пульте */
export interface Target {
  videoId: string
  role: PlayerSnapshot['role']
}

export interface Ask {
  id: string
  /** Когда нажали; по сети едет по часам сервера */
  at: number
  /**
   * О каком ролике речь: сменился — просьба уже ни о чём. null — не о ролике:
   * громкость и «без звука» у пульта общие
   */
  target: Target | null
  command: RemoteCommand
}

/** Громкость у пульта одна на все ролики */
export function isSound(command: RemoteCommand): boolean {
  return command.type === 'volume' || command.type === 'mute'
}

export function sameTarget(a: Target | null, b: Target | null): boolean {
  return a !== null && b !== null && a.videoId === b.videoId && a.role === b.role
}

/** Плеер глазами телефона. at — момент, когда ролик был на месте time */
export interface RemotePlayer extends PlayerSnapshot {
  at: number
}

export interface VideoReport {
  air: AirVideo | null
  player: RemotePlayer | null
  /** Почему открытый ролик сейчас не показать; null — можно */
  obstacle: string | null
  /** Ответ на просьбу «показать»: text — отказ, null — выполнено */
  reply: { id: string; text: string | null } | null
  asks: Ask[]
}

export const NO_REPORT: VideoReport = { air: null, player: null, obstacle: null, reply: null, asks: [] }

/** Дольше просьба не живёт */
export const ASK_TTL_MS = 6000
const ASKS_MAX = 12
/** Насколько часы телефона могут отстать от сервера из-за дороги по сети */
const AHEAD_MS = 3000
/** Ролик ушёл от расчётного места дальше — докладываем новое */
const DRIFT_S = 1.2
const TEXT_MAX = 400

export function freshAsks(asks: readonly Ask[], now: number): Ask[] {
  return asks.filter((a) => now - a.at < ASK_TTL_MS && a.at - now < AHEAD_MS).slice(-ASKS_MAX)
}

/** Где ролик сейчас: между докладами телефон считает сам */
export function playerTime(player: RemotePlayer, now: number): number {
  const passed = player.phase === 'playing' ? Math.max(0, now - player.at) / 1000 : 0
  const time = player.time + passed
  return player.duration > 0 ? Math.min(player.duration, time) : time
}

/**
 * Новый доклад — только когда есть что сказать: пока ролик идёт как должен,
 * остаётся прежний, и в комнату ничего не уходит
 */
export function nextReport(
  previous: RemotePlayer | null,
  current: PlayerSnapshot | null,
  now: number,
): RemotePlayer | null {
  if (!current) return null
  const next = { ...current, at: now }
  if (!previous) return next
  const drift = Math.abs(playerTime(previous, now) - current.time)
  const limit = current.phase === 'playing' ? DRIFT_S : 0.15
  const same = JSON.stringify({ ...previous, time: 0, at: 0 }) === JSON.stringify({ ...next, time: 0, at: 0 })
  return same && drift < limit ? previous : next
}

/** Телефон показывает результат нажатия сразу, не дожидаясь компьютера */
export function optimistic(player: RemotePlayer, command: RemoteCommand, now: number): RemotePlayer {
  const time = playerTime(player, now)
  const at = { ...player, time, at: now }
  const end = player.duration > 1 ? player.duration - 1 : Infinity
  switch (command.type) {
    case 'pause':
      return { ...at, phase: 'paused' }
    case 'play':
      return { ...at, phase: 'starting' }
    case 'toggle':
      return { ...at, phase: isRunning(player) ? 'paused' : 'starting' }
    case 'seek':
      return { ...at, time: Math.min(end, Math.max(0, command.to)) }
    case 'skip':
      return { ...at, time: Math.min(end, Math.max(0, time + command.by)) }
    case 'volume':
      return { ...at, volume: command.value, muted: false }
    case 'mute':
      return { ...at, muted: command.on }
    default:
      return player
  }
}

export function isRunning(player: RemotePlayer): boolean {
  return player.phase === 'playing' || player.phase === 'starting' || player.phase === 'buffering'
}

/** Моменты времени — по часам сервера или по своим */
export function shiftReport(report: VideoReport, ms: number): VideoReport {
  return {
    ...report,
    player: report.player && { ...report.player, at: report.player.at + ms },
    asks: report.asks.map((a) => ({ ...a, at: a.at + ms })),
  }
}

// ── Проверка чужих данных ────────────────────────────────

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
const text = (v: unknown): string | null => (typeof v === 'string' ? v.slice(0, TEXT_MAX) : null)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function normalizeTarget(value: unknown): Target | null {
  const { videoId, role } = record(value)
  if (typeof videoId !== 'string' || (role !== 'screen' && role !== 'desk')) return null
  return { videoId: videoId.slice(0, 20), role }
}

function normalizeAsk(value: unknown): Ask | null {
  const r = record(value)
  if (typeof r.id !== 'string' || !num(r.at)) return null
  const { type } = record(r.command)
  const command: RemoteCommand | null =
    type === 'show' || type === 'first-slide' ? { type } : normalizePlayerCommand(r.command)
  return command && { id: r.id.slice(0, 40), at: r.at, target: normalizeTarget(r.target), command }
}

function normalizePlayer(value: unknown): RemotePlayer | null {
  const r = record(value)
  const status = normalizePlayerStatus({ ...r, session: 'remote' })
  if (!status || typeof r.videoId !== 'string' || !num(r.at)) return null
  return {
    role: r.role === 'desk' ? 'desk' : 'screen',
    videoId: r.videoId.slice(0, 20),
    title: status.title,
    phase: status.phase,
    time: status.time,
    duration: status.duration,
    volume: num(r.volume) ? Math.min(100, Math.max(0, r.volume)) : 100,
    muted: r.muted === true,
    error: status.error,
    at: r.at,
  }
}

export function normalizeReport(value: unknown): VideoReport {
  const r = record(value)
  const reply = record(r.reply)
  return {
    air: normalizeAirVideo(r.air),
    player: normalizePlayer(r.player),
    obstacle: text(r.obstacle),
    reply: typeof reply.id === 'string' ? { id: reply.id, text: text(reply.text) } : null,
    asks: Array.isArray(r.asks)
      ? r.asks.map(normalizeAsk).filter((a): a is Ask => a !== null).slice(-ASKS_MAX)
      : [],
  }
}
