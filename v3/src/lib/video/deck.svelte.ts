/**
 * Ролики YouTube в пульте. Три плеера:
 * - screen — на экране зала. Пока ролик в превью, он там уже загружен, но
 *   скрыт и стоит: GO тогда показывает его сразу;
 * - desk — музыка, маленький видимый плеер в самом пульте;
 * - preview — тот же ролик в карточке «Превью»: проверка до GO.
 *
 * Здесь только состояние роликов. Что при этом происходит со слайдами,
 * историей и порядком служения, решает show/commands.svelte.ts.
 */
import {
  asRecord,
  createBrowserStore,
  createMemoryStore,
  readJson,
  writeJson,
  type TextStore,
} from '../utils/storage'
import { lookupVideo, type VideoLookup } from './lookup'
import { videoLibrary } from './library.svelte'
import type { LookupResult } from './messages'
import {
  ASK_TTL_MS,
  freshAsks,
  nextReport,
  optimistic,
  type Ask,
  type RemoteCommand,
  type RemotePlayer,
  type Target,
  type VideoReport,
} from './remote'
import { PlayerSlot, type Sound } from './slot.svelte'
import {
  clampVolume,
  FALLBACK_TITLE,
  type AirVideo,
  type PlayerCommand,
  type PlayerSnapshot,
  type PlayerStatus,
  type VideoMode,
  type VideoPlan,
  type VideoRef,
} from './protocol'

const KEY = 'bp3-video'
/** Музыка по «Стоп» затихает плавно */
export const FADE_MS = 1500
const FADE_STEPS = 15

/** Ролик в эфире — запись на случай перезагрузки пульта */
export interface SavedAir {
  ref: VideoRef
  plan: VideoPlan
  time: number
}

export class VideoDeck {
  readonly screen = new PlayerSlot()
  readonly desk = new PlayerSlot()
  readonly preview = new PlayerSlot()

  /** Экран отдан ролику: он в эфире, даже если стоит на паузе */
  onAir = $state(false)
  /** Музыка открытого пункта; играет ли она — в desk */
  openMusic = $state.raw<VideoRef | null>(null)
  /** Запускать музыку песни вместе с её первым GO */
  startWithGo = $state(true)
  volume = $state(100)
  muted = $state(false)
  online = $state(true)
  /** Справка YouTube об открытом ролике */
  lookup = $state.raw<{ videoId: string } & VideoLookup | null>(null)
  /** Музыка затихает после «Стоп» */
  fading = $state(false)

  /**
   * Этот пульт — телефон: плееров у него нет, ролик он только видит. Чужой
   * ролик остаётся в его состоянии нетронутым, иначе любое действие с
   * телефона обрывало бы показ
   */
  viewer = $state(false)
  /** Телефон работает вместе с компьютером, а не с экраном /tv/ */
  atComputer = $state(false)
  /** Компьютер на связи и ответит на просьбу */
  reachable = $state(false)
  /** Что с роликом на компьютере — приходит телефону вместе с состоянием */
  remoteAir = $state.raw<AirVideo | null>(null)
  /** Плеер на компьютере; телефон правит его сразу по нажатию, не дожидаясь ответа */
  remotePlayer = $state.raw<RemotePlayer | null>(null)
  /** Почему открытый ролик не показать — знает компьютер */
  obstacle = $state.raw<string | null>(null)
  /** «Показать» нажали, компьютер ещё не ответил */
  pending = $state(false)
  private asks = $state.raw<Ask[]>([])
  private reply = $state.raw<VideoReport['reply']>(null)
  private done = new Set<string>()
  private waiting: string | null = null
  private waitTimer: ReturnType<typeof setTimeout> | null = null
  private lastReport: RemotePlayer | null = null

  /** Ролик на экране доиграл */
  onEnded: (() => void) | null = null
  /** Стало известно настоящее название */
  onTitle: ((videoId: string, title: string) => void) | null = null

  private store: TextStore
  private fadeTimer: ReturnType<typeof setInterval> | null = null
  /** Ролик открытого пункта — его готовим, когда экран освободится */
  private openVideo: VideoRef | null = null

  constructor(store: TextStore = createBrowserStore()) {
    this.store = store
    this.load()
  }

  private load() {
    const saved = asRecord(readJson(this.store, KEY))
    this.volume = typeof saved.volume === 'number' ? clampVolume(saved.volume) : 100
    this.startWithGo = saved.startWithGo !== false
    this.muted = false
  }

  private persist() {
    // «Без звука» не запоминаем: на следующем служении это была бы загадка
    writeJson(this.store, KEY, { volume: this.volume, startWithGo: this.startWithGo })
  }

  private get sound(): Sound {
    return { volume: this.volume, muted: this.muted }
  }

  setStartWithGo(on: boolean) {
    this.startWithGo = on
    this.persist()
  }

  // ─── Открытый пункт ────────────────────────────────────────────────

  /** Открыли ролик: проверяем его в превью и заранее грузим на экран */
  openAsVideo(ref: VideoRef) {
    if (this.viewer) return
    this.openVideo = ref
    this.setOpenMusic(null)
    this.preview.load(ref, { volume: this.volume, muted: true })
    if (!this.onAir) this.screen.load(ref, this.sound)
    this.identify(ref)
  }

  /** Открыли музыку без песни или песню с музыкой; null — пункт без музыки */
  openAsMusic(ref: VideoRef | null) {
    if (this.viewer) return
    this.closeVideo()
    this.setOpenMusic(ref)
    if (ref) this.identify(ref)
  }

  private closeVideo() {
    this.openVideo = null
    this.preview.clear()
    if (!this.onAir) this.screen.clear()
  }

  private setOpenMusic(ref: VideoRef | null) {
    this.openMusic = ref
    // Музыка, которую включили, играет, пока её не остановят
    if (this.desk.busy || this.fading) return
    if (!ref) this.desk.clear()
    else if (!this.desk.holds(ref) || this.desk.phase === 'ended' || this.desk.phase === 'error') {
      this.desk.load(ref, this.sound)
    }
  }

  private identify(ref: VideoRef) {
    if (this.lookup?.videoId === ref.videoId && this.lookup.result === 'found') {
      this.name(ref.videoId, this.lookup.title)
      return
    }
    this.lookup = { videoId: ref.videoId, result: 'unknown', title: '', author: '' }
    if (!this.online) return
    void lookupVideo(ref.videoId).then((found) => {
      if (this.lookup?.videoId !== ref.videoId) return
      this.lookup = { videoId: ref.videoId, ...found }
      this.name(ref.videoId, found.title)
    })
  }

  private name(videoId: string, title: string) {
    const clean = title.trim()
    if (!clean) return
    for (const slot of [this.screen, this.desk, this.preview]) {
      if (slot.ref?.videoId === videoId && slot.ref.title === FALLBACK_TITLE) {
        slot.ref = { ...slot.ref, title: clean }
      }
    }
    if (this.openMusic?.videoId === videoId && this.openMusic.title === FALLBACK_TITLE) {
      this.openMusic = { ...this.openMusic, title: clean }
    }
    videoLibrary.rename(videoId, clean)
    this.onTitle?.(videoId, clean)
  }

  /** Попробовать ещё раз после ошибки сети */
  retry() {
    if (this.openVideo) this.openAsVideo(this.openVideo)
    if (this.onAir && this.screen.phase === 'error' && this.screen.ref) {
      this.takeAir(this.screen.ref)
    }
    if (this.desk.phase === 'error' && this.desk.ref) this.desk.load(this.desk.ref, this.sound)
  }

  /**
   * Интернет вернулся: готовим то, что не загрузилось. Ролик в эфире сам не
   * возобновляем — зал уже занят другим, решает оператор
   */
  recover() {
    const broken = [this.preview, this.desk].some((s) => s.phase === 'error')
    if (broken && !this.onAir) this.retry()
  }

  // ─── Эфир ──────────────────────────────────────────────────────────

  /** GO по ролику: экран зала отдан ему */
  takeAir(ref: VideoRef) {
    this.haltMusic()
    const prepared =
      !this.onAir && this.screen.holds(ref) && this.screen.phase !== 'error' && !this.screen.busy
    if (!prepared) this.screen.load(ref, this.sound)
    this.onAir = true
    this.screen.command({ type: 'play' })
  }

  /** Экран отдают другому: ролик уходит совсем */
  leaveAir() {
    if (!this.onAir) return
    this.onAir = false
    // Открытый в превью ролик снова готовим к показу
    if (this.openVideo) this.screen.load(this.openVideo, this.sound)
    else this.screen.clear()
  }

  /** Что справочная YouTube знает о ролике */
  lookupOf(videoId: string | undefined): LookupResult {
    return this.lookup && this.lookup.videoId === videoId ? this.lookup.result : 'unknown'
  }

  /** Что нужно, чтобы вернуть ролик после перезагрузки пульта; null — нечего */
  airSnapshot(covered: boolean): SavedAir | null {
    const { ref, plan, phase } = this.screen
    if (!this.onAir || !ref || !plan || covered || phase === 'ended' || phase === 'error') return null
    return { ref, plan, time: this.screen.status?.time ?? plan.startAt }
  }

  /**
   * Пульт перезагрузили посреди ролика. Сессия прежняя, поэтому плеер на
   * экране даже не заметит; startAt пригодится, если перезагрузился и он.
   */
  restoreAir(saved: SavedAir) {
    this.screen.resume(saved.ref, { ...saved.plan, startAt: saved.time })
    this.volume = saved.plan.volume
    this.muted = saved.plan.muted
    this.onAir = true
  }

  /** Что с роликом в эфире; null — в эфире не ролик */
  readonly airVideo: AirVideo | null = $derived.by(() => {
    if (this.viewer) return this.remoteAir
    if (!this.onAir) return null
    const { phase, plan } = this.screen
    if (phase === 'ended' || phase === 'error') return phase
    return plan?.play ? 'shown' : 'paused'
  })

  /** Плеер сейчас должен быть на экране — остальное время там наш фон */
  get showsVideo(): boolean {
    return this.airVideo === 'shown'
  }

  /** План для экрана: пока он закрыт чёрным или заставкой, ролик стоит */
  screenPlan(covered: boolean): VideoPlan | null {
    const plan = this.screen.plan
    return plan && covered ? { ...plan, play: false } : plan
  }

  /** Экран перезагрузили: ролик продолжится с того места, где был */
  screenPlanAfterReload(covered: boolean): VideoPlan | null {
    const plan = this.screenPlan(covered)
    const status = this.screen.status
    if (!plan || !status || status.phase === 'ended' || status.time <= 0) return plan
    return { ...plan, startAt: status.time }
  }

  acceptScreen(status: PlayerStatus, covered: boolean) {
    const wasEnded = this.screen.phase === 'ended'
    const sentPlay = (this.screen.plan?.play ?? false) && !covered
    if (!this.screen.accept(status, sentPlay)) return
    if (this.screen.ref) this.name(this.screen.ref.videoId, status.title)
    if (this.onAir && !wasEnded && status.phase === 'ended') this.onEnded?.()
  }

  acceptPreview(status: PlayerStatus) {
    // Кнопки в превью — самого YouTube, пульт ими не управляет
    if (status.session !== this.preview.plan?.session) return
    this.preview.status = status
    if (this.preview.ref) this.name(this.preview.ref.videoId, status.title)
  }

  // ─── Музыка ────────────────────────────────────────────────────────

  acceptDesk(status: PlayerStatus) {
    if (this.desk.accept(status) && this.desk.ref) this.name(this.desk.ref.videoId, status.title)
  }

  /** Включить музыку открытого пункта. Уже играет она же — не трогаем */
  startMusic() {
    const ref = this.openMusic
    if (!ref) return
    this.cancelFade()
    if (this.desk.holds(ref) && this.desk.playing) return
    if (!this.desk.holds(ref) || this.desk.phase === 'error' || this.desk.phase === 'ended') {
      this.desk.load(ref, this.sound)
    }
    this.desk.command({ type: 'play' })
  }

  /** «Стоп»: играющая музыка плавно затихает, потом плеер готов к повтору */
  stopMusic() {
    if (this.fading) {
      this.haltMusic()
      return
    }
    if (!this.desk.playing || this.muted) {
      this.haltMusic()
      return
    }
    this.fading = true
    let step = 0
    this.fadeTimer = setInterval(() => {
      step++
      if (step >= FADE_STEPS) this.haltMusic()
      else this.desk.setSound({ ...this.sound, volume: this.volume * (1 - step / FADE_STEPS) })
    }, FADE_MS / FADE_STEPS)
  }

  /** Музыка замолкает сразу: на экран идёт ролик со своим звуком */
  private haltMusic() {
    const fresh = this.desk.ref !== null && !this.desk.busy && !this.fading
    this.cancelFade()
    if (this.openMusic === null) this.desk.clear()
    else if (!fresh || !this.desk.holds(this.openMusic)) this.desk.load(this.openMusic, this.sound)
  }

  private cancelFade() {
    if (this.fadeTimer) clearInterval(this.fadeTimer)
    this.fadeTimer = null
    if (this.fading) this.desk.setSound(this.sound)
    this.fading = false
  }

  // ─── Команды ───────────────────────────────────────────────────────

  /** Каким плеером управляют кнопки: сначала тот, что видит зал */
  get activeRole(): 'screen' | 'desk' | null {
    if (this.onAir) return 'screen'
    return this.desk.ref ? 'desk' : null
  }

  get active(): PlayerSlot | null {
    const role = this.activeRole
    return role ? this[role] : null
  }

  command(command: Exclude<PlayerCommand, { type: 'stop' }>) {
    if (command.type === 'volume' || command.type === 'mute') {
      if (command.type === 'volume') this.volume = clampVolume(command.value)
      this.muted = command.type === 'mute' && command.on
      this.screen.setSound(this.sound)
      this.desk.setSound(this.sound)
      this.persist()
      return
    }
    this.cancelFade()
    this.active?.command(command)
  }

  // ─── Телефон ───────────────────────────────────────────────────────

  /**
   * Телефон просит компьютер о ролике target. false — просить некого,
   * просьба не ушла
   */
  ask(command: RemoteCommand, target: Target | null, onSilence?: () => void): boolean {
    if (!this.viewer || !this.reachable) return false
    const now = Date.now()
    const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    this.asks = [...freshAsks(this.asks, now), { id, at: now, target, command }]
    if (this.remotePlayer) this.remotePlayer = optimistic(this.remotePlayer, command, now)
    if (command.type === 'show') {
      this.pending = true
      this.waiting = id
      if (this.waitTimer) clearTimeout(this.waitTimer)
      this.waitTimer = setTimeout(() => {
        if (this.waiting !== id) return
        this.settleAsk()
        onSilence?.()
      }, ASK_TTL_MS)
    }
    return true
  }

  private settleAsk() {
    this.pending = false
    this.waiting = null
    if (this.waitTimer) clearTimeout(this.waitTimer)
    this.waitTimer = null
  }

  /** Ролик, которым управляют кнопки: у телефона — тот, что он видит */
  get target(): Target | null {
    if (this.viewer) {
      return this.remotePlayer && { videoId: this.remotePlayer.videoId, role: this.remotePlayer.role }
    }
    const role = this.activeRole
    const ref = this.active?.ref
    return role && ref ? { videoId: ref.videoId, role } : null
  }

  /** Телефон прислал пункт под запасным именем, а настоящее здесь уже знают */
  retitle() {
    if (this.lookup?.result === 'found') this.name(this.lookup.videoId, this.lookup.title)
  }

  /** Просьбы, которых ещё не выполняли и которые не устарели */
  takeAsks(asks: readonly Ask[]): Ask[] {
    const fresh = freshAsks(asks, Date.now()).filter((a) => !this.done.has(a.id))
    for (const { id } of fresh) this.done.add(id)
    if (this.done.size > 200) this.done = new Set([...this.done].slice(-50))
    return fresh
  }

  answerAsk(id: string, text: string | null) {
    this.reply = { id, text }
  }

  /** Часть общего состояния пультов */
  report(obstacle: string | null): VideoReport {
    if (this.viewer) {
      return {
        air: this.remoteAir,
        player: this.remotePlayer,
        obstacle: this.obstacle,
        reply: this.reply,
        asks: this.asks,
      }
    }
    this.lastReport = nextReport(this.lastReport, this.snapshot(), Date.now())
    return { air: this.airVideo, player: this.lastReport, obstacle, reply: this.reply, asks: [] }
  }

  /** Телефон принял доклад компьютера. Возвращает отказ на свою просьбу */
  receive(report: VideoReport): string | null {
    if (!this.viewer) return null
    this.remoteAir = report.air
    this.remotePlayer = report.player
    this.obstacle = report.obstacle
    this.asks = report.asks
    this.reply = report.reply
    if (!this.waiting || report.reply?.id !== this.waiting) return null
    this.settleAsk()
    return report.reply.text
  }

  /** Состояние для чужого пульта: простой объект, проходит через JSON */
  snapshot(): PlayerSnapshot | null {
    const role = this.activeRole
    const slot = this.active
    if (!role || !slot?.ref) return null
    return {
      role,
      videoId: slot.ref.videoId,
      title: slot.ref.title,
      phase: slot.phase,
      time: slot.status?.time ?? slot.ref.start,
      duration: slot.status?.duration ?? 0,
      volume: this.volume,
      muted: this.muted,
      error: slot.status?.error ?? null,
    }
  }

  /** Для тестов: чистое состояние */
  reset(store: TextStore = createMemoryStore()) {
    this.store = store
    this.cancelFade()
    this.openVideo = null
    this.openMusic = null
    this.onAir = false
    this.lookup = null
    this.online = true
    this.viewer = this.atComputer = this.reachable = false
    this.remoteAir = null
    this.remotePlayer = this.lastReport = null
    this.obstacle = this.reply = null
    this.asks = []
    this.settleAsk()
    for (const slot of [this.screen, this.desk, this.preview]) slot.clear()
    this.load()
  }
}

export const videoDeck = new VideoDeck()

export type { VideoMode }
