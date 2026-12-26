/**
 * Пульт в комнате: вход, обмен состоянием с экраном и другими пультами,
 * разрешения. Одинаков для телефона и для компьютера, который пустил телефон
 * к себе. Покрыто tests/remote/control.test.ts.
 */
import { CLOSE, credentialProtocols, type Credentials, type PhoneInfo, type ScreenInfo } from './protocol'
import { RoomSocket, type LinkStatus, type RoomSocketOptions, type Trouble } from './socket'
import { clockOffset, shiftClock } from './clock'
import {
  applyLive,
  applyOpen,
  normalizeSession,
  shiftSession,
  takeSession,
  type EnsureSource,
  type Session,
} from './session.svelte'
import { performAsks } from '../show/commands.svelte'
import { videoDeck } from '../video/deck.svelte'

/** Пульт меняет ползунок десятки раз в секунду — экрану столько не нужно */
const SEND_GAP_MS = 70

export type Phase =
  /** Входим первый раз */
  | 'joining'
  /** Ждём разрешения хозяина */
  | 'asking'
  /** Управляем (связь при этом может пропадать и возвращаться) */
  | 'ready'
  /** Не пустили или отключили — причина в refused */
  | 'closed'

interface Snapshot {
  content: unknown
  settings: unknown
  session: Session
}

export interface ControlOptions {
  url: string
  credentials: Credentials
  ensure: EnsureSource
  /** Содержимое и настройки экрана прямо сейчас */
  air: () => { content: unknown; settings: unknown }
  /** Вошли; empty — в комнате ещё ничего нет. Зовём до того, как принять состояние */
  onJoin?: (empty: boolean) => void
  create?: RoomSocketOptions['create']
  health?: RoomSocketOptions['health']
}

export class RemoteControl {
  phase = $state<Phase>('joining')
  link = $state<LinkStatus>('connecting')
  trouble = $state<Trouble | null>(null)
  refused = $state<number | null>(null)
  owner = $state(false)
  id = $state('')
  phones = $state.raw<PhoneInfo[]>([])
  asks = $state.raw<Array<{ id: string; name: string }>>([])
  screen = $state.raw<ScreenInfo>({ online: false, mode: null })
  /** Код для помощника, который сейчас показывает этот пульт */
  invite = $state.raw<{ code: string; until: number; short?: string } | null>(null)
  private rev = $state(0)
  private seen = $state(0)
  /** Комната была пустой: состояние экрана начинается с этого пульта */
  fresh = $state(false)
  /** Последнее изменение ещё не подтверждено комнатой */
  private unsent = $state(false)

  private socket: RoomSocket
  private offset = 0
  private n = 0
  /** Что комната уже знает: одинаковое не отправляем и чужое не возвращаем эхом */
  private known = ''
  private sentN = 0
  private entered = false
  private applying = 0
  /** То же без доклада плеера: по нему видно, действовал ли человек */
  private knownRest = ''
  /** В неподтверждённом есть действие человека, а не только доклад плеера */
  private actioned = false
  /** Открываем присланный пункт — доклад плеера подождёт */
  private opening = false
  private gapTimer: ReturnType<typeof setTimeout> | null = null
  private again = false
  private unwatch: (() => void) | null = null

  constructor(private o: ControlOptions) {
    this.socket = new RoomSocket({
      url: o.url,
      protocols: () => credentialProtocols(this.credentials()),
      onMessage: (m) => this.onMessage(m),
      onStatus: (s) => {
        this.link = s
        if (s === 'online') this.trouble = null
      },
      onRefused: (code) => {
        this.refused = code
        this.phase = 'closed'
      },
      onTrouble: (t) => (this.trouble = t),
      create: o.create,
      health: o.health,
    })
  }

  /** Вошли — код больше не нужен, дальше узнают по ключу */
  private credentials(): Credentials {
    const c = this.o.credentials
    return this.entered && c.role === 'join' ? { role: 'phone', key: c.key } : c
  }

  start(): void {
    this.unwatch ??= $effect.root(() => {
      $effect(() => this.publish())
    })
    this.socket.start()
  }

  stop(): void {
    this.unwatch?.()
    this.unwatch = null
    this.socket.stop()
  }

  /** Экран подтвердил, что показывает именно последнее изменение */
  get delivered(): boolean {
    return !this.unsent && this.seen >= this.rev
  }

  /** Вернуть управление себе: этот же пульт открыт в другой вкладке */
  resume(): void {
    this.refused = null
    this.phase = 'joining'
    this.socket.start()
  }

  // ── Действия хозяина ─────────────────────────────────

  answer(id: string, ok: boolean): void {
    this.asks = this.asks.filter((a) => a.id !== id)
    this.socket.send({ t: 'answer', id, ok })
  }
  requestInvite(): void {
    this.socket.send({ t: 'invite' })
  }
  closeInvite(): void {
    this.invite = null
  }
  kick(id: string): void {
    this.socket.send({ t: 'kick', id })
  }
  /** Попросить экран открыть полный вид: живые фоны и все переходы */
  tryFull(): void {
    this.socket.send({ t: 'full' })
  }
  /** Хозяин отключает экран целиком, помощник — только себя */
  disconnect(): void {
    this.socket.send({ t: this.owner ? 'end' : 'leave' })
    this.socket.stop()
    this.refused = CLOSE.gone
    this.phase = 'closed'
  }

  // ── Обмен состоянием ─────────────────────────────────

  /**
   * Живёт в $effect: читает всё состояние пульта и, если оно изменилось,
   * отправляет. Первое изменение уходит сразу, следующие — не чаще SEND_GAP_MS.
   */
  private publish(): void {
    const snap = this.snapshot()
    if (!this.entered) return
    if (JSON.stringify(snap) === this.known) return
    const byHand = videoDeck.viewer || withoutReport(snap) !== this.knownRest
    // Плеер докладывает сам по себе. Пока присланный пункт не открыт, доклад
    // увёз бы в комнату прежний — подождёт до конца
    if (this.opening && !byHand) return
    if (byHand) this.actioned = true
    this.agree(snap)
    this.flush(snap)
  }

  /** Комната знает (или вот-вот узнает) это состояние */
  private agree(snap: Snapshot): void {
    this.known = JSON.stringify(snap)
    this.knownRest = withoutReport(snap)
  }

  private snapshot(): Snapshot {
    return { ...this.o.air(), session: takeSession() }
  }

  private flush(snap: Snapshot): void {
    this.unsent = true
    if (this.gapTimer) {
      this.again = true
      return
    }
    this.again = false
    this.put(snap)
    this.gapTimer = setTimeout(() => {
      this.gapTimer = null
      // Открываем присланное: отправит apply(), когда закончит
      if (!this.again || (this.opening && !this.actioned)) return
      this.flush(this.snapshot())
    }, SEND_GAP_MS)
  }

  private put(snap: Snapshot): void {
    this.sentN = ++this.n
    this.socket.send({
      t: 'put',
      n: this.sentN,
      air: { content: shiftClock(snap.content, this.offset), settings: snap.settings },
      session: shiftSession(snap.session, this.offset),
    })
  }

  private onMessage(m: { t: string; [k: string]: unknown }): void {
    switch (m.t) {
      case 'hi':
        return this.enter(m)
      case 'wait':
        this.phase = 'asking'
        return
      case 'ok':
        this.rev = m.rev as number
        if (m.n === this.sentN && !this.again) this.unsent = this.actioned = false
        return
      case 'seen':
        this.seen = m.rev as number
        return
      case 'sync':
        this.rev = m.rev as number
        // Своё изменение ещё в пути: оно новее, комната отдаст его всем.
        // Доклад плеера — не изменение: нажатие на телефоне важнее него
        if (this.unsent && this.actioned) this.obey(m)
        else this.apply(m)
        return
      case 'screen':
        this.screen = m.screen as ScreenInfo
        return
      case 'phones':
        this.phones = m.phones as PhoneInfo[]
        this.owner = m.owner === true
        return
      case 'asks':
        this.asks = m.asks as Array<{ id: string; name: string }>
        return
      case 'invite':
        this.invite = { code: m.code as string, until: (m.until as number) - this.offset }
        return
      case 'short':
        if (this.invite?.code === m.code) {
          this.invite = { ...this.invite!, short: m.short as string }
        }
    }
  }

  private enter(m: { [k: string]: unknown }): void {
    this.offset = clockOffset(m.now)
    this.id = m.id as string
    this.owner = m.owner === true
    this.phones = m.phones as PhoneInfo[]
    this.asks = m.asks as Array<{ id: string; name: string }>
    this.screen = m.screen as ScreenInfo
    this.rev = m.rev as number
    this.seen = m.seen as number
    const empty = !normalizeSession(m.session)
    if (!this.entered) {
      this.o.onJoin?.(empty)
      this.fresh = empty
    }
    this.entered = true
    this.phase = 'ready'

    // Без связи оператор что-то успел сделать — это новее того, что в комнате.
    // В пустую комнату отдаём своё: порядок служения уже может быть собран
    if ((this.unsent && this.actioned) || empty) {
      const snap = this.snapshot()
      this.agree(snap)
      this.unsent = this.actioned = true
      this.put(snap)
    } else this.apply(m)
  }

  private received(m: { [k: string]: unknown }): Session | null {
    const session = normalizeSession(m.session)
    return session && shiftSession(session, -this.offset)
  }

  /** Состояние устарело, но просьбы о ролике в нём — нажатия, их не теряем */
  private obey(m: { [k: string]: unknown }): void {
    performAsks(this.received(m)?.video.asks ?? [])
  }

  /** Принять состояние комнаты */
  private apply(m: { [k: string]: unknown }): void {
    const mine = this.received(m)
    if (!mine) return
    const settings = (m.air as { settings?: unknown } | null)?.settings
    const turn = ++this.applying
    // Наш доклад разминулся с присланным и увёз прежний пункт: повторим целиком
    const crossed = this.unsent
    applyLive(mine, settings)
    this.agree(this.snapshot())
    this.opening = true
    const { n } = this
    const stale = () => turn !== this.applying || this.actioned || n !== this.n
    void applyOpen(mine, this.o.ensure, stale, () => {
      // О ролике комната знает то, что прислала. С ним стало иначе — например,
      // ушёл с экрана под стих с телефона — значит, компьютер доложит
      const snap = this.snapshot()
      this.agree({ ...snap, session: { ...snap.session, video: mine.video } })
    }).finally(() => {
      if (turn !== this.applying) return
      this.opening = false
      if (crossed) this.known = ''
      this.publish()
    })
  }
}

/** Что в зале (content), следует из остального и из того, как там ролик */
function withoutReport(snap: Snapshot): string {
  return JSON.stringify({ ...snap, content: null, session: { ...snap.session, video: null } })
}
