/**
 * Связь контроллер ↔ экран проектора. Канал абстрагирован
 * (в рантайме BroadcastChannel, в тестах фейк).
 * Статус «подключён» честный: ping/pong с таймаутом.
 */

export interface Channel {
  post(msg: unknown): void
  onmessage: ((msg: unknown) => void) | null
}

import { MEDIA_SLOTS, isMediaPayload, type MediaPayload, type MediaSlot } from '../media/protocol'
import {
  normalizePlayerStatus,
  normalizeVideoPlan,
  type PlayerStatus,
  type VideoPlan,
} from '../video/protocol'

/** Команды пульта окну проектора */
export type DisplayCommand = 'fullscreen' | 'close' | 'reload' | 'ask-sound'

interface LinkMsg {
  type:
    | 'ping'
    | 'pong'
    | 'hello'
    | 'state'
    | 'cmd'
    | 'fullscreen-failed'
    | 'media-request'
    | 'media'
    | 'video-status'
  content?: unknown
  settings?: unknown
  cmd?: DisplayCommand
  /** Экран сообщает вместе с признаком жизни, развёрнут ли он */
  fullscreen?: boolean
  /** Почему не вышло развернуть — имя и текст DOMException как есть */
  reason?: string
  /** Контраст белого текста с живым фоном по замеру экрана; null — фона нет */
  contrast?: number | null
  /** Какой свой файл нужен экрану */
  slot?: MediaSlot
  /** Сам файл — ответ пульта на media-request */
  media?: MediaPayload
  /** Ролик YouTube для плеера экрана — едет вместе с состоянием */
  video?: unknown
  /** Доклад плеера экрана */
  status?: unknown
  /** Разрешит ли браузер экрану звук без нажатия в самом окне */
  sound?: boolean
  /** Экран открыт браузером через Presentation API */
  presentation?: boolean
}

/** Сторона контроллера */
export class ProjectorLink {
  connected = $state(false)
  /** Развёрнут ли экран на весь монитор — по докладу самого экрана */
  displayFullscreen = $state(false)
  /** Контраст текста с живым фоном по замеру экрана; null — фона нет или не мерили */
  displayContrast = $state<number | null>(null)
  /** Может ли экран включить звук без нажатия на нём; null — не сообщил */
  displaySound = $state<boolean | null>(null)
  /** Экран открыт через диалог Chrome: отдельный профиль, без входа в YouTube */
  displayPresentation = $state(false)
  /** Экран поздоровался: окно загрузилось и готово принимать команды */
  onReady: (() => void) | null = null
  /** Экран не смог развернуться даже с переданным правом — тихо промолчать нельзя */
  onFullscreenFailed: ((reason?: string) => void) | null = null
  /** Экрану нужен свой файл оператора (фон или логотип) */
  onMediaRequest: ((slot: MediaSlot) => void) | null = null
  /** Плеер на экране сообщил о себе */
  onVideoStatus: ((status: PlayerStatus) => void) | null = null
  /** План ролика для только что открытого экрана — с того места, где он был */
  videoOnHello: (() => VideoPlan | null) | null = null

  private channel: Channel
  private pingIntervalMs: number
  private timeoutMs: number
  private timer: ReturnType<typeof setInterval> | null = null
  private lastAlive = -Infinity
  private lastState: { content: unknown; settings: unknown; video?: VideoPlan | null } | null = null

  constructor(channel: Channel, opts: { pingIntervalMs?: number; timeoutMs?: number } = {}) {
    this.channel = channel
    this.pingIntervalMs = opts.pingIntervalMs ?? 2000
    this.timeoutMs = opts.timeoutMs ?? 5000
    channel.onmessage = (msg) => this.onMessage(msg as LinkMsg)
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => {
      this.channel.post({ type: 'ping' })
      if (Date.now() - this.lastAlive > this.timeoutMs) {
        this.connected = false
        // Об экране, который молчит, мы ничего не знаем — в том числе про fullscreen
        this.forgetDisplay()
      }
    }, this.pingIntervalMs)
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private forgetDisplay() {
    this.displayFullscreen = false
    this.displayContrast = null
    this.displaySound = null
    this.displayPresentation = false
  }

  /**
   * Окно проектора закрыто по нашей же команде — ждать пяти секунд молчания
   * heartbeat незачем, иначе кнопки управления ещё живут и ничего не делают.
   * Если окно всё-таки уцелело, ближайший pong вернёт признак обратно.
   */
  markDisconnected() {
    this.lastAlive = -Infinity
    this.connected = false
    this.forgetDisplay()
  }

  sendState(content: unknown, settings: unknown, video?: VideoPlan | null) {
    this.lastState = video === undefined ? { content, settings } : { content, settings, video }
    this.channel.post({ type: 'state', ...this.lastState })
  }

  /** Свой файл в ответ на запрос экрана. Не кэшируется в lastState: большой */
  sendMedia(media: MediaPayload) {
    this.channel.post({ type: 'media', media })
  }

  /** Развернуть экран / закрыть окно — исполняет сама страница проектора */
  command(cmd: DisplayCommand) {
    this.channel.post({ type: 'cmd', cmd })
  }

  private markAlive(msg: LinkMsg) {
    this.lastAlive = Date.now()
    this.connected = true
    if (typeof msg.fullscreen === 'boolean') this.displayFullscreen = msg.fullscreen
    if (msg.contrast === null) this.displayContrast = null
    else if (typeof msg.contrast === 'number' && Number.isFinite(msg.contrast)) {
      this.displayContrast = msg.contrast
    }
    if (typeof msg.sound === 'boolean') this.displaySound = msg.sound
    if (typeof msg.presentation === 'boolean') this.displayPresentation = msg.presentation
  }

  private onMessage(msg: LinkMsg) {
    if (msg.type === 'pong') {
      this.markAlive(msg)
    } else if (msg.type === 'hello') {
      // Экран открылся (возможно, позже нас) — он жив, и ему нужно текущее состояние
      this.markAlive(msg)
      if (this.lastState) {
        const video = this.videoOnHello?.()
        this.channel.post({
          type: 'state',
          ...this.lastState,
          ...(video === undefined ? {} : { video }),
        })
      }
      this.onReady?.()
    } else if (msg.type === 'fullscreen-failed') {
      this.onFullscreenFailed?.(msg.reason)
    } else if (msg.type === 'media-request' && MEDIA_SLOTS.includes(msg.slot as MediaSlot)) {
      this.onMediaRequest?.(msg.slot as MediaSlot)
    } else if (msg.type === 'video-status') {
      const status = normalizePlayerStatus(msg.status)
      if (status) this.onVideoStatus?.(status)
    }
  }
}

/** Сторона экрана */
export class DisplayReceiver {
  content = $state<unknown>({ kind: 'empty' })
  settings = $state<unknown | null>(null)
  /** Ролик для плеера: приходит и заранее, пока он ещё в превью у пульта */
  video = $state.raw<VideoPlan | null>(null)
  /**
   * Развёрнут ли экран. Поле обычное, не рантайм-состояние: его пишет
   * страница проектора, а читаем мы только в ответ на ping.
   */
  fullscreen = false
  /** Последний замер контраста живого фона — тоже едет с pong */
  contrast: number | null = null
  /** Может ли этот экран включить звук и как он открыт — тоже для пульта */
  sound: boolean | undefined = undefined
  presentation: boolean | undefined = undefined
  /** Пульт прислал команду — исполняет страница проектора */
  onCommand: ((cmd: DisplayCommand) => void) | null = null
  /** Пришёл свой файл оператора */
  onMedia: ((media: MediaPayload) => void) | null = null

  private channel: Channel

  constructor(channel: Channel) {
    this.channel = channel
    channel.onmessage = (msg) => this.onMessage(msg as LinkMsg)
    this.hello()
  }

  /**
   * Поздороваться: пульт в ответ пришлёт текущее состояние. Кроме старта
   * нужно и при подключении нового контроллера (Presentation API): его
   * соединение поднимается позже, и стартовое hello ушло в пустоту.
   */
  hello() {
    this.channel.post({ type: 'hello', ...this.vitals() })
  }

  /** Состояние окна, которое едет с каждым признаком жизни */
  private vitals() {
    return {
      fullscreen: this.fullscreen,
      contrast: this.contrast,
      ...(this.sound === undefined ? {} : { sound: this.sound }),
      ...(this.presentation === undefined ? {} : { presentation: this.presentation }),
    }
  }

  /** Сообщить о себе не дожидаясь пинга: например, звук только что разрешили */
  reportVitals() {
    this.channel.post({ type: 'pong', ...this.vitals() })
  }

  /** Доклад плеера YouTube */
  reportVideo(status: PlayerStatus) {
    this.channel.post({ type: 'video-status', status })
  }

  /** Попросить у пульта свой файл оператора */
  requestMedia(slot: MediaSlot) {
    this.channel.post({ type: 'media-request', slot })
  }

  /**
   * Развернуться не вышло — пусть пульт скажет оператору, а не молчит.
   * Причину везём как есть: без неё «не сработало» не отличить от
   * «браузер не даёт», и чинить нечего.
   */
  reportFullscreenFailed(reason?: string) {
    this.channel.post({ type: 'fullscreen-failed', reason })
  }

  private onMessage(msg: LinkMsg) {
    if (msg.type === 'ping') {
      this.reportVitals()
    } else if (msg.type === 'state') {
      this.content = msg.content
      this.settings = msg.settings ?? null
      this.video = normalizeVideoPlan(msg.video)
    } else if (msg.type === 'cmd' && msg.cmd) {
      this.onCommand?.(msg.cmd)
    } else if (msg.type === 'media' && isMediaPayload(msg.media)) {
      this.onMedia?.(msg.media)
    }
  }
}
