/**
 * Настоящий плеер YouTube. Скрипт youtube.com/iframe_api загружается один
 * раз и только когда плеер действительно понадобился: без роликов пульт
 * YouTube не касается вовсе, и офлайн-режим остаётся прежним.
 *
 * iframe создаём сами: так в нём сразу стоят права (звук без нажатия) и
 * политика адреса — без Referer YouTube отвечает ошибкой 153.
 */
import { PLAYER_ERROR } from './protocol'
import type { DriverEvents, DriverOptions, PlayerDriver } from './player'

const API_URL = 'https://www.youtube.com/iframe_api'
const EMBED_URL = 'https://www.youtube.com/embed/'
const API_TIMEOUT_MS = 15_000

/** Нужная нам часть YT.Player */
interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  cueVideoById(video: { videoId: string; startSeconds: number }): void
  setVolume(volume: number): void
  mute(): void
  unMute(): void
  getCurrentTime(): number
  getDuration(): number
  /** В документации метода нет, но название больше взять неоткуда */
  getVideoData?(): { title?: string } | undefined
  destroy(): void
}

interface YTNamespace {
  Player: new (
    element: HTMLIFrameElement,
    options: {
      events: {
        onReady: () => void
        onStateChange: (e: { data: number }) => void
        onError: (e: { data: number }) => void
        onAutoplayBlocked: () => void
      }
    },
  ) => YTPlayer
}

type YTWindow = Window & { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }

let apiPromise: Promise<YTNamespace> | null = null

/** Загрузить скрипт YouTube; неудача не запоминается — можно повторить */
export function loadYouTubeApi(): Promise<YTNamespace> {
  const w = window as YTWindow
  if (w.YT?.Player) return Promise.resolve(w.YT)
  apiPromise ??= new Promise<YTNamespace>((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      script.remove()
      apiPromise = null
      reject(new Error('YouTube IFrame API не загрузился'))
    }
    const timer = setTimeout(fail, API_TIMEOUT_MS)
    const previous = w.onYouTubeIframeAPIReady
    w.onYouTubeIframeAPIReady = () => {
      previous?.()
      clearTimeout(timer)
      if (w.YT) resolve(w.YT)
      else fail()
    }
    script.src = API_URL
    script.async = true
    script.onerror = () => {
      clearTimeout(timer)
      fail()
    }
    document.head.append(script)
  })
  return apiPromise
}

/** Адрес плеера: ни кнопок, ни клавиш, ни чужих роликов, насколько даёт YouTube */
export function embedUrl(options: DriverOptions, origin: string): string {
  const params = new URLSearchParams({
    enablejsapi: '1',
    origin,
    controls: options.controls ? '1' : '0',
    disablekb: '1',
    fs: '0',
    rel: '0',
    iv_load_policy: '3',
    playsinline: '1',
    hl: 'ru',
    start: String(Math.floor(options.start)),
  })
  return `${EMBED_URL}${encodeURIComponent(options.videoId)}?${params}`
}

export function createYouTubeDriver(
  host: HTMLElement,
  options: DriverOptions,
  events: DriverEvents,
): PlayerDriver {
  const frame = document.createElement('iframe')
  frame.dataset.youtubePlayer = ''
  frame.title = 'Плеер YouTube'
  frame.allow = 'autoplay; encrypted-media; picture-in-picture'
  frame.referrerPolicy = 'strict-origin-when-cross-origin'
  frame.className = 'block size-full border-0'
  frame.src = embedUrl(options, window.location.origin)
  host.append(frame)

  let player: YTPlayer | null = null
  let gone = false

  loadYouTubeApi().then(
    (YT) => {
      if (gone) return
      player = new YT.Player(frame, {
        events: {
          onReady: () => events.ready(),
          onStateChange: (e) => events.state(e.data),
          onError: (e) => events.error(Number(e.data)),
          onAutoplayBlocked: () => events.blocked(),
        },
      })
    },
    () => {
      if (!gone) events.error(PLAYER_ERROR.noPlayer)
    },
  )

  /** Методы появляются только у готового плеера, до этого их нет */
  const call = <T>(fn: (p: YTPlayer) => T, fallback: T): T => {
    try {
      return player ? (fn(player) ?? fallback) : fallback
    } catch {
      return fallback
    }
  }

  return {
    play: () => call((p) => p.playVideo(), undefined),
    pause: () => call((p) => p.pauseVideo(), undefined),
    seek: (to) => call((p) => p.seekTo(to, true), undefined),
    cue: (videoId, start) =>
      call((p) => p.cueVideoById({ videoId, startSeconds: start }), undefined),
    setVolume: (volume) => call((p) => p.setVolume(volume), undefined),
    setMuted: (muted) => call((p) => (muted ? p.mute() : p.unMute()), undefined),
    time: () => call((p) => p.getCurrentTime(), 0),
    duration: () => call((p) => p.getDuration(), 0),
    title: () => call((p) => p.getVideoData?.()?.title ?? '', ''),
    destroy() {
      gone = true
      call((p) => p.destroy(), undefined)
      frame.remove()
    },
  }
}
