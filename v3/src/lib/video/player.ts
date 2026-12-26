/**
 * Управление одним плеером: приводит его к плану пульта и докладывает, что
 * происходит. Один и тот же код ведёт ролик на экране зала, музыку в пульте
 * и проверку в превью.
 *
 * Два правила YouTube, из-за которых он устроен именно так:
 * - плеер нельзя запускать, пока его не видно, поэтому сначала показываем,
 *   потом просим играть;
 * - плеер нельзя ничем закрывать, поэтому на паузе, в конце и при ошибке он
 *   уходит с экрана целиком, а под ним остаётся наш фон.
 *
 * Не знает ни про Svelte, ни про YouTube: сам плеер приходит драйвером.
 * Покрыт tests/video/player.test.ts.
 */
import {
  PLAYER_ERROR,
  type PlayerPhase,
  type PlayerStatus,
  type VideoPlan,
} from './protocol'

export interface DriverOptions {
  videoId: string
  start: number
  /** Кнопки самого YouTube: нужны только в превью */
  controls: boolean
}

export interface DriverEvents {
  ready(): void
  /** Код состояния YouTube: −1, 0, 1, 2, 3, 5 */
  state(code: number): void
  error(code: number): void
  /** Браузер не дал запустить */
  blocked(): void
}

export interface PlayerDriver {
  play(): void
  pause(): void
  seek(to: number): void
  /** Поставить другой ролик в тот же плеер, не запуская */
  cue(videoId: string, start: number): void
  setVolume(volume: number): void
  setMuted(muted: boolean): void
  time(): number
  duration(): number
  title(): string
  destroy(): void
}

export type DriverFactory = (
  host: HTMLElement,
  options: DriverOptions,
  events: DriverEvents,
) => PlayerDriver

const YT = { unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 } as const

/** Как часто спрашиваем у плеера время */
export const TICK_MS = 250
/** Плеер загрузился, но так и не ответил */
export const READY_TIMEOUT_MS = 20_000
/** Перемотка на миг ставит ролик на паузу — это ещё не «оператор нажал паузу» */
const OUTSIDE_PAUSE_MS = 700
/** Время стоит дольше — ролик не идёт: реклама или нет интернета */
const STALL_MS = 1500
/** Запоздалое «играет» после нашей паузы — эхо, а не нажатие оператора */
const PAUSE_ECHO_MS = 1000
/** Не дождались подтверждения «ролик поставлен» — запускаем всё равно */
const CUE_TIMEOUT_MS = 1500

export interface VideoPlayerOptions {
  host: HTMLElement
  createDriver: DriverFactory
  controls?: boolean
  onStatus: (status: PlayerStatus) => void
  /** Показать или убрать плеер — вызывается до запуска и сразу после конца */
  onShown?: (shown: boolean) => void
  /** Есть ли у окна право на звук; без ответа считаем, что есть */
  canSound?: () => boolean
  now?: () => number
}

export class VideoPlayer {
  private driver: PlayerDriver | null = null
  private plan: VideoPlan | null = null
  private visible = false
  private phase: PlayerPhase = 'loading'
  private error: number | null = null
  private ready = false
  /** Ролик заменён, ждём, пока плеер его поставит */
  private cueing = false
  private shown = false
  private code: number = YT.unstarted
  private lastSeek = 0
  /** Место в ролике, которое показываем оператору */
  private lastTime = 0
  /** Последний ответ плеера: по нему видно, движется ли ролик */
  private seenTime = 0
  private movedAt = 0
  /** Время ролика хоть раз сдвинулось: дальше остановка — это не запуск */
  private moved = false
  private pausedAt: number | null = null
  private ourPauseAt = -Infinity
  private createdAt = 0
  private cuedAt = 0
  private lastSent = ''
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(private options: VideoPlayerOptions) {}

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  /** Новое состояние пульта; visible — экран сейчас отдан ролику */
  update(plan: VideoPlan | null, visible: boolean) {
    // На каждый план — свежий ответ: пульт мог уже показать, что нажатие принято
    this.lastSent = ''
    this.visible = visible
    if (!plan) {
      this.plan = null
      this.teardown()
      return
    }
    const previous = this.plan
    this.plan = plan
    if (!previous || previous.session !== plan.session) {
      this.load(plan)
      return
    }
    if (!this.ready || this.phase === 'error') {
      this.report()
      return
    }
    if (previous.volume !== plan.volume || previous.muted !== plan.muted) this.applySound()
    if (plan.seek && plan.seek.n !== this.lastSeek) this.applySeek(plan.seek)
    this.settle()
  }

  /** В этом окне нажали — звук теперь разрешён, пробуем снова */
  retryBlocked() {
    if (this.phase !== 'blocked') return
    this.phase = 'ready'
    this.settle()
  }

  destroy() {
    this.plan = null
    this.teardown()
  }

  private wants(): boolean {
    return this.plan !== null && this.plan.play && this.visible
  }

  private load(plan: VideoPlan) {
    this.lastSeek = plan.seek?.n ?? 0
    this.moved = false
    this.pausedAt = null
    this.lastTime = plan.startAt
    this.show(false)
    // Живой плеер берёт следующий ролик сам — это быстрее, чем создавать новый
    if (this.driver && this.ready && this.phase !== 'error') {
      this.pause()
      this.cue(plan.videoId, plan.startAt)
      this.applySound()
      this.report()
      return
    }
    this.teardown()
    this.phase = 'loading'
    this.error = null
    this.createdAt = this.now()
    this.driver = this.options.createDriver(
      this.options.host,
      {
        videoId: plan.videoId,
        start: plan.startAt,
        controls: this.options.controls ?? false,
      },
      {
        ready: () => this.onReady(),
        state: (code) => this.onState(code),
        error: (code) => this.fail(code),
        blocked: () => this.block(),
      },
    )
    this.timer = setInterval(() => this.tick(), TICK_MS)
    this.report()
  }

  private teardown() {
    this.show(false)
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.driver?.destroy()
    this.driver = null
    this.ready = false
    this.cueing = false
    this.code = YT.unstarted
    this.lastSent = ''
  }

  private onReady() {
    if (!this.plan || this.phase === 'error') return
    this.ready = true
    this.phase = 'ready'
    // Пока плеер загружался, пульт мог перемотать
    if (this.plan.seek && this.plan.seek.n !== this.lastSeek) this.applySeek(this.plan.seek)
    this.applySound()
    this.settle()
  }

  /** Поставить ролик заново, не запуская: дальше он ждёт в состоянии «готов» */
  private cue(videoId: string, start: number) {
    this.phase = 'ready'
    this.moved = false
    this.cueing = true
    this.cuedAt = this.now()
    this.driver?.cue(videoId, start)
  }

  private pause() {
    this.ourPauseAt = this.now()
    this.driver?.pause()
  }

  private applySound() {
    if (!this.plan) return
    this.driver?.setVolume(this.plan.volume)
    this.driver?.setMuted(this.plan.muted)
  }

  private applySeek(seek: { n: number; to: number }) {
    this.lastSeek = seek.n
    this.lastTime = seek.to
    this.movedAt = this.now()
    // Перемотка стоящего ролика сама его запускает — пока плеер скрыт, так
    // нельзя. Поэтому такой ролик ставим заново с нужного места
    if (this.phase === 'paused' || this.phase === 'playing' || this.phase === 'buffering') {
      this.driver?.seek(seek.to)
    } else if (this.plan) this.cue(this.plan.videoId, seek.to)
  }

  /** Привести плеер к плану: играть или стоять */
  private settle() {
    if (!this.driver || !this.ready || this.phase === 'error' || this.phase === 'ended') {
      this.report()
      return
    }
    const active = this.phase !== 'ready' && this.phase !== 'paused' && this.phase !== 'blocked'
    if (!this.wants()) {
      if (active) {
        this.pause()
        this.phase = this.moved ? 'paused' : 'ready'
      }
      this.pausedAt = null
      this.show(false)
      this.report()
      return
    }
    if (this.cueing) {
      this.report()
      return
    }
    // Со звуком без разрешения браузер не запустит: не показываем залу
    // стоящий плеер, а сразу говорим оператору. Без звука — можно всегда
    if (!this.plan!.muted && this.options.canSound?.() === false) {
      // Ролик шёл без звука, и звук попросили посреди показа
      if (active) this.pause()
      this.phase = 'blocked'
      this.show(false)
      this.report()
      return
    }
    if (this.phase === 'ready' || this.phase === 'paused' || this.phase === 'blocked') {
      this.phase = 'starting'
      this.movedAt = this.now()
      this.seenTime = this.driver.time()
      this.pausedAt = null
      this.show(true)
      this.driver.play()
    }
    this.report()
  }

  private onState(code: number) {
    this.code = code
    if (!this.plan || !this.ready || this.phase === 'error') return
    if (this.cueing) {
      if (code === YT.cued) this.finishCue()
      return
    }
    if (code === YT.ended) {
      if (!this.moved && this.phase !== 'playing') return
      this.phase = 'ended'
      this.show(false)
      this.report()
      return
    }
    if (code === YT.paused) {
      if (this.wants()) this.pausedAt ??= this.now()
      else if (this.phase !== 'ready' && this.phase !== 'ended') this.phase = 'paused'
      this.report()
      return
    }
    this.pausedAt = null
    if (code === YT.playing && !this.wants()) {
      const echo = this.now() - this.ourPauseAt < PAUSE_ECHO_MS
      if (!this.visible || echo) {
        this.driver?.pause()
        return
      }
      // Нажали прямо на плеер в пульте: он заиграл сам, докладываем как есть
      this.phase = 'playing'
      this.movedAt = this.now()
      this.seenTime = this.driver?.time() ?? 0
    }
    this.report()
  }

  private finishCue() {
    this.cueing = false
    this.settle()
  }

  private block() {
    if (!this.plan || this.phase === 'error') return
    this.phase = 'blocked'
    this.show(false)
    this.pause()
    this.report()
  }

  private fail(code: number) {
    this.phase = 'error'
    this.error = code
    this.show(false)
    this.pause()
    this.report()
  }

  private tick() {
    if (!this.plan || this.phase === 'error') return
    const now = this.now()
    if (!this.ready) {
      if (now - this.createdAt > READY_TIMEOUT_MS) this.fail(PLAYER_ERROR.noAnswer)
      return
    }
    if (this.cueing) {
      if (now - this.cuedAt > CUE_TIMEOUT_MS) this.finishCue()
      return
    }
    // Паузу нажали мимо пульта — на самом плеере. Дальше она наша
    if (this.pausedAt !== null && now - this.pausedAt >= OUTSIDE_PAUSE_MS && this.wants()) {
      this.pausedAt = null
      this.phase = 'paused'
      this.show(false)
      this.report()
      return
    }
    if (this.phase === 'starting' || this.phase === 'playing' || this.phase === 'buffering') {
      const time = this.driver?.time() ?? 0
      if (Math.abs(time - this.seenTime) > 0.05) {
        this.seenTime = time
        this.lastTime = time
        this.movedAt = now
        this.moved = true
        if (this.code === YT.playing) this.phase = 'playing'
      } else if (this.phase === 'playing' && now - this.movedAt > STALL_MS) {
        this.phase = 'buffering'
      }
    }
    this.report()
  }

  private show(shown: boolean) {
    if (this.shown === shown) return
    this.shown = shown
    this.options.onShown?.(shown)
  }

  /** Доклад уходит только когда есть что сказать нового */
  private report() {
    if (!this.plan) return
    const status: PlayerStatus = {
      session: this.plan.session,
      phase: this.phase,
      time: Math.round(this.lastTime * 10) / 10,
      duration: this.cueing ? 0 : Math.round((this.driver?.duration() ?? 0) * 10) / 10,
      asked: this.plan.play,
      error: this.error,
      title: this.driver?.title() ?? '',
    }
    const key = JSON.stringify(status)
    if (key === this.lastSent) return
    this.lastSent = key
    this.options.onStatus(status)
  }
}
