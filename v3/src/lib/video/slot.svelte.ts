/**
 * Один плеер глазами пульта: какой ролик в нём, чего мы от него хотим
 * (план) и что он ответил. Плеер может стоять где угодно — на экране зала
 * или в самом пульте, слоту всё равно.
 */
import {
  applyPlayerCommand,
  createPlan,
  isPlaying,
  type PlayerCommand,
  type PlayerPhase,
  type PlayerStatus,
  type VideoPlan,
  type VideoRef,
} from './protocol'

/** Сессии не должны повторяться и после перезагрузки пульта: экран её переживает */
const RUN = Math.random().toString(36).slice(2, 8)
let sessions = 0

export interface Sound {
  volume: number
  muted: boolean
}

export class PlayerSlot {
  ref = $state.raw<VideoRef | null>(null)
  plan = $state.raw<VideoPlan | null>(null)
  status = $state.raw<PlayerStatus | null>(null)
  /** Когда началось нынешнее состояние — для подсказки про рекламу */
  since = $state(0)

  constructor(private now: () => number = () => Date.now()) {}

  get phase(): PlayerPhase {
    return this.status?.phase ?? 'loading'
  }

  get playing(): boolean {
    return this.plan !== null && isPlaying(this.plan, this.status)
  }

  /** Ролик начали и не закончили: другой на его место сам не встанет */
  get busy(): boolean {
    return this.playing || this.phase === 'paused'
  }

  holds(ref: VideoRef | null): boolean {
    return (
      this.ref !== null && ref !== null &&
      this.ref.videoId === ref.videoId && this.ref.start === ref.start
    )
  }

  /** Поставить ролик, не запуская */
  load(ref: VideoRef, sound: Sound) {
    this.ref = ref
    this.plan = createPlan(`${RUN}-${++sessions}`, ref, sound)
    this.status = null
    this.since = this.now()
  }

  /** Вернуть ролик, который плеер уже показывает, — с прежней сессией */
  resume(ref: VideoRef, plan: VideoPlan) {
    this.ref = ref
    this.plan = plan
    this.status = null
    this.since = this.now()
  }

  clear() {
    this.ref = null
    this.plan = null
    this.status = null
  }

  command(command: Exclude<PlayerCommand, { type: 'stop' }>) {
    if (!this.plan) return
    const before = this.plan
    this.plan = applyPlayerCommand(before, command, this.status)
    if (!this.status) return
    // Пульт отвечает на нажатие сразу, не дожидаясь плеера
    let { phase, time } = this.status
    if (this.plan.seek && this.plan.seek.n !== before.seek?.n) time = this.plan.seek.to
    if (this.plan.play && !isPlaying(before, this.status)) phase = 'starting'
    else if (!this.plan.play && before.play && this.playingPhase()) phase = 'paused'
    this.setStatus({ ...this.status, phase, time, asked: this.plan.play })
  }

  private playingPhase(): boolean {
    return this.phase === 'starting' || this.phase === 'playing' || this.phase === 'buffering'
  }

  /** Громкость у пульта одна — применяется без смены состояния */
  setSound(sound: Sound) {
    if (this.plan) this.plan = { ...this.plan, ...sound }
  }

  /**
   * Доклад плеера. sentPlay — что пульт просил последним: доклад о прежнем
   * желании устарел в пути, и его пропускаем. Возвращает, принят ли он.
   */
  accept(status: PlayerStatus, sentPlay: boolean = this.plan?.play ?? false): boolean {
    if (!this.plan || status.session !== this.plan.session || status.asked !== sentPlay) return false
    this.setStatus(status)
    // Доиграл или нажали на самом плеере: план должен говорить то же, что
    // видно. Иначе перемотка кончившегося ролика сама бы его запустила
    if (status.phase === 'ended' && status.asked) this.plan = { ...this.plan, play: false }
    else if (status.phase === 'paused' && status.asked) this.plan = { ...this.plan, play: false }
    else if (status.phase === 'playing' && !status.asked) this.plan = { ...this.plan, play: true }
    return true
  }

  private setStatus(status: PlayerStatus) {
    if (status.phase !== this.status?.phase) this.since = this.now()
    this.status = status
  }
}
