/**
 * Соединение с комнатой: само переподключается, замечает мёртвую сеть и
 * просыпается вместе с телефоном. Общее для пульта и страницы экрана, поэтому
 * без Svelte и без того, чего нет в браузерах телевизоров.
 * Покрыто tests/remote/socket.test.ts.
 */
import { CLOSE, HEALTH_PATH, PING, PONG, parseMessage } from './protocol'

/**
 * connecting — идёт первое подключение; online — на связи;
 * offline — связь пропала, переподключаемся сами
 */
export type LinkStatus = 'connecting' | 'online' | 'offline'

/** network — нет интернета; limit — исчерпан дневной лимит бесплатного плана */
export type Trouble = 'network' | 'limit'

export interface RoomSocketOptions {
  url: string
  /** Спрашиваем перед каждой попыткой: после входа по коду дальше идёт ключ */
  protocols: () => string[]
  onMessage: (msg: { t: string; [k: string]: unknown }) => void
  onStatus: (status: LinkStatus) => void
  /** Комната отказала — переподключаться незачем. Код — из CLOSE */
  onRefused: (code: number) => void
  onTrouble?: (trouble: Trouble) => void
  /** Для тестов */
  create?: (url: string, protocols: string[]) => WebSocket
  health?: () => Promise<number>
}

const BACKOFF_MS = [300, 800, 1500, 3000, 6000, 10_000]
const PING_MS = 25_000
/** Сколько ждём ответа на ping; после пробуждения телефона — меньше */
const PONG_MS = 7000
const WAKE_PONG_MS = 2500
const OPEN_MS = 9000
/** С какой неудачной попытки подряд выяснять причину */
const DIAGNOSE_FROM = 3

const REFUSALS: number[] = [
  CLOSE.badCode,
  CLOSE.gone,
  CLOSE.noRoom,
  CLOSE.replaced,
  CLOSE.refused,
  CLOSE.full,
]

function defaultHealth(): Promise<number> {
  return fetch(HEALTH_PATH, { cache: 'no-store' }).then((r) => r.status)
}

export class RoomSocket {
  private ws: WebSocket | null = null
  private stopped = true
  private status: LinkStatus | null = null
  private failures = 0
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private deadTimer: ReturnType<typeof setTimeout> | undefined
  private pingTimer: ReturnType<typeof setInterval> | undefined
  private unlisten: Array<() => void> = []

  constructor(private o: RoomSocketOptions) {}

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.setStatus('connecting')
    this.listen()
    this.open()
  }

  stop(): void {
    this.stopped = true
    for (const off of this.unlisten) off()
    this.unlisten = []
    clearTimeout(this.retryTimer)
    this.drop()
  }

  /** false — связи нет, сообщение не ушло: состояние отправят после входа */
  send(msg: object): boolean {
    if (!this.ws || this.ws.readyState !== 1) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }

  /**
   * Проверить связь сейчас. После блокировки телефона сокет выглядит живым,
   * хотя его давно нет: ждать обычного таймаута — это секунды тишины в зале
   */
  poke(): void {
    if (this.stopped) return
    if (this.ws && this.ws.readyState === 1) this.ping(WAKE_PONG_MS)
    else if (!this.ws || this.ws.readyState !== 0) {
      this.failures = 0
      this.open()
    }
  }

  private listen(): void {
    if (typeof window === 'undefined') return
    const on = (target: EventTarget, name: string, fn: () => void) => {
      target.addEventListener(name, fn)
      this.unlisten.push(() => target.removeEventListener(name, fn))
    }
    const wake = () => {
      if (document.visibilityState !== 'hidden') this.poke()
    }
    on(window, 'online', wake)
    on(window, 'pageshow', wake)
    on(document, 'visibilitychange', wake)
    // Сеть пропала — не ждём, пока это заметит сам сокет
    on(window, 'offline', () => {
      if (this.ws) this.lost()
    })
  }

  private open(): void {
    clearTimeout(this.retryTimer)
    this.drop()
    let ws: WebSocket
    try {
      const protocols = this.o.protocols()
      ws = this.o.create ? this.o.create(this.o.url, protocols) : new WebSocket(this.o.url, protocols)
    } catch {
      return this.retry()
    }
    this.ws = ws
    this.deadTimer = setTimeout(() => this.lost(), OPEN_MS)
    ws.onopen = () => {
      if (this.ws !== ws) return
      clearTimeout(this.deadTimer)
      this.pingTimer = setInterval(() => this.ping(PONG_MS), PING_MS)
    }
    ws.onmessage = (e) => {
      if (this.ws !== ws) return
      clearTimeout(this.deadTimer)
      if (e.data === PONG) return
      const msg = parseMessage(e.data)
      if (!msg) return
      // «На связи» — это когда комната ответила, а не когда открылся сокет:
      // отказ приходит уже после открытия
      this.failures = 0
      this.setStatus('online')
      this.o.onMessage(msg)
    }
    ws.onclose = (e) => {
      if (this.ws !== ws) return
      if (REFUSALS.indexOf(e.code) >= 0) {
        this.stop()
        this.o.onRefused(e.code)
      } else this.lost()
    }
  }

  private ping(waitMs: number): void {
    try {
      this.ws?.send(PING)
    } catch {
      return this.lost()
    }
    clearTimeout(this.deadTimer)
    this.deadTimer = setTimeout(() => this.lost(), waitMs)
  }

  private lost(): void {
    this.drop()
    if (this.stopped) return
    this.failures++
    // До первого успеха это всё ещё «подключаемся»
    if (this.status === 'online') this.setStatus('offline')
    if (this.failures >= DIAGNOSE_FROM) this.diagnose()
    this.retry()
  }

  private retry(): void {
    if (this.stopped) return
    const base = BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length - 1)]
    clearTimeout(this.retryTimer)
    // Разброс: после сбоя сервера все экраны не должны прийти в одну секунду
    this.retryTimer = setTimeout(() => this.open(), base * (0.8 + Math.random() * 0.4))
  }

  /**
   * Браузер не говорит, почему сокет не открылся. Обычный запрос рядом
   * отвечает кодом: 429 и 5xx — исчерпан лимит, ошибка сети — нет интернета
   */
  private diagnose(): void {
    if (!this.o.onTrouble) return
    const report = this.o.onTrouble
    const health = this.o.health ?? defaultHealth
    health().then(
      (status) => {
        if (this.stopped || status === 200) return
        report(status === 429 || status >= 500 ? 'limit' : 'network')
      },
      () => {
        if (!this.stopped) report('network')
      },
    )
  }

  private drop(): void {
    clearTimeout(this.deadTimer)
    clearInterval(this.pingTimer)
    const { ws } = this
    this.ws = null
    if (!ws) return
    ws.onopen = ws.onmessage = ws.onclose = null
    try {
      ws.close()
    } catch {
      // Ещё не открылся — закроется сам
    }
  }

  private setStatus(status: LinkStatus): void {
    if (this.status === status) return
    this.status = status
    this.o.onStatus(status)
  }
}
