import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commands, watchScreen } from '../../src/lib/show/commands.svelte'
import { history } from '../../src/lib/show/history.svelte'
import { setlist } from '../../src/lib/show/setlist.svelte'
import { show } from '../../src/lib/show/show.svelte'
import { data } from '../../src/lib/data/db.svelte'
import { ui } from '../../src/lib/ui/notices.svelte'
import { projSettings } from '../../src/lib/projection/settings.svelte'
import { serviceScreen } from '../../src/lib/projection/service-screen.svelte'
import { buildContent } from '../../src/lib/projection/content'
import { videoDeck } from '../../src/lib/video/deck.svelte'
import { videoLibrary } from '../../src/lib/video/library.svelte'
import type { PlayerPhase, PlayerStatus, VideoRef } from '../../src/lib/video/protocol'
import type { PlayerSlot } from '../../src/lib/video/slot.svelte'
import { createMemoryStore } from '../../src/lib/utils/storage'
import { rstDb, songs } from '../fixtures'

const CLIP: VideoRef = { videoId: 'aaaaaaaaaaa', start: 5, title: 'Свидетельство' }
const OTHER: VideoRef = { videoId: 'bbbbbbbbbbb', start: 0, title: 'Другой' }
const TUNE: VideoRef = { videoId: 'ccccccccccc', start: 0, title: 'Минусовка' }

const covered = () => show.blackout || serviceScreen.mode !== 'off'

/** Плеер отвечает на последнее, о чём его попросили */
function answer(slot: PlayerSlot, phase: PlayerPhase, patch: Partial<PlayerStatus> = {}) {
  const status: PlayerStatus = {
    session: slot.plan!.session,
    phase,
    time: slot.status?.time ?? 0,
    duration: 100,
    asked: slot === videoDeck.screen ? slot.plan!.play && !covered() : slot.plan!.play,
    error: null,
    title: '',
    ...patch,
  }
  if (slot === videoDeck.screen) videoDeck.acceptScreen(status, covered())
  else if (slot === videoDeck.desk) videoDeck.acceptDesk(status)
  else videoDeck.acceptPreview(status)
}

/** Что сейчас уходит на экран зала */
const onScreen = () =>
  buildContent({
    blackout: show.blackout,
    kind: show.liveKind,
    liveSlide: show.liveSlide,
    service: serviceScreen.content(),
    video: videoDeck.showsVideo ? videoDeck.screen.ref : null,
  }).kind

let connected = true

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
  connected = true
  watchScreen(() => connected)
  data.bibles = { RST: rstDb }
  data.translation = 'RST'
  data.songs = songs
  show.clear()
  show.blackout = false
  serviceScreen.resetStore()
  projSettings.reset()
  videoLibrary.reset()
  videoDeck.reset()
  setlist.reset()
  history.clear()
  ui.clearNotice()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function play(ref = CLIP) {
  commands.openVideo(ref, 'video')
  answer(videoDeck.screen, 'ready')
  commands.go()
  answer(videoDeck.screen, 'playing', { time: 6 })
}

describe('видео на экран', () => {
  it('в превью ролик уже грузится на экран, но зал видит прежнее', () => {
    commands.openSong(1)
    commands.go()
    commands.openVideo(CLIP, 'video')
    expect(videoDeck.screen.plan).toMatchObject({ videoId: CLIP.videoId, startAt: 5, play: false })
    expect(onScreen()).toBe('slide')
  })

  it('GO показывает заранее загруженный ролик, а не грузит его заново', () => {
    commands.openVideo(CLIP, 'video')
    const prepared = videoDeck.screen.plan!.session
    answer(videoDeck.screen, 'ready')
    commands.go()
    expect(videoDeck.screen.plan).toMatchObject({ session: prepared, play: true })
    expect(onScreen()).toBe('video')
    expect(history.items[0].source).toMatchObject({ kind: 'video', videoId: CLIP.videoId })
  })

  it('пульт показывает паузу сразу, а запоздалый доклад её не отменяет', () => {
    play()
    const late = { ...videoDeck.screen.status! }
    commands.go()
    expect(videoDeck.screen.phase).toBe('paused')
    expect(onScreen()).toBe('empty')
    videoDeck.acceptScreen(late, false)
    expect(videoDeck.screen.phase).toBe('paused')
    expect(videoDeck.screen.plan!.play).toBe(false)
  })

  it('паузу нажали на самом экране — пульт об этом знает', () => {
    play()
    answer(videoDeck.screen, 'paused')
    expect(videoDeck.screen.plan!.play).toBe(false)
    expect(onScreen()).toBe('empty')
    commands.go()
    expect(videoDeck.screen.plan!.play).toBe(true)
  })

  it('blackout ставит ролик на паузу и возвращает сам', () => {
    play()
    commands.toggleBlackout()
    expect(onScreen()).toBe('blackout')
    expect(videoDeck.screenPlan(covered())!.play).toBe(false)
    answer(videoDeck.screen, 'paused')
    commands.toggleBlackout()
    expect(onScreen()).toBe('video')
    expect(videoDeck.screenPlan(covered())!.play).toBe(true)
  })

  it('поставленный на паузу до blackout ролик сам не запускается', () => {
    play()
    commands.go()
    commands.toggleBlackout()
    commands.toggleBlackout()
    expect(videoDeck.screenPlan(covered())!.play).toBe(false)
  })

  it('GO под заставкой убирает её и продолжает ролик', () => {
    play()
    serviceScreen.show('welcome')
    answer(videoDeck.screen, 'paused')
    commands.go()
    expect(serviceScreen.mode).toBe('off')
    expect(onScreen()).toBe('video')
  })

  it('конец: зал видит фон, GO начинает ролик сначала', () => {
    const ended = vi.fn()
    videoDeck.onEnded = ended
    play()
    answer(videoDeck.screen, 'ended', { time: 100 })
    answer(videoDeck.screen, 'ended', { time: 100, duration: 100.1 })
    expect(onScreen()).toBe('empty')
    expect(ended).toHaveBeenCalledTimes(1)
    commands.go()
    expect(onScreen()).toBe('video')
    expect(videoDeck.screen.plan!.startAt).toBe(5)
    videoDeck.onEnded = null
  })

  it('перемотка кончившегося ролика его не запускает', () => {
    play()
    answer(videoDeck.screen, 'ended', { time: 100 })
    commands.player({ type: 'seek', to: 40 })
    answer(videoDeck.screen, 'ready', { time: 40 })
    expect(onScreen()).toBe('empty')
    commands.player({ type: 'play' })
    expect(onScreen()).toBe('video')
  })

  it('интернет вернулся: превью проверяется заново, эфир сам не запускается', () => {
    commands.openVideo(CLIP, 'video')
    answer(videoDeck.preview, 'error', { error: -1 })
    const failed = videoDeck.preview.plan!.session
    videoDeck.recover()
    expect(videoDeck.preview.plan!.session).not.toBe(failed)
    play()
    answer(videoDeck.screen, 'error', { error: -2 })
    const onAir = videoDeck.screen.plan!.session
    videoDeck.recover()
    expect(videoDeck.screen.plan!.session).toBe(onAir)
  })

  it('следующий GO отдаёт экран слайду и убирает ролик', () => {
    play()
    commands.openSong(1)
    expect(onScreen()).toBe('video')
    commands.go()
    expect(onScreen()).toBe('slide')
    expect(videoDeck.screen.plan).toBeNull()
  })

  it('второй ролик встаёт на место первого только по GO', () => {
    play()
    commands.openVideo(OTHER, 'video')
    expect(videoDeck.screen.ref!.videoId).toBe(CLIP.videoId)
    commands.go()
    expect(videoDeck.screen.ref!.videoId).toBe(OTHER.videoId)
    expect(videoDeck.screen.plan!.play).toBe(true)
  })

  it('«Стоп» и «Очистить» снимают ролик, но он остаётся готовым в превью', () => {
    for (const stop of [() => commands.player({ type: 'stop' }), () => commands.clearLive()]) {
      play()
      stop()
      expect(onScreen()).toBe('empty')
      expect(videoDeck.onAir).toBe(false)
      expect(videoDeck.screen.plan).toMatchObject({ videoId: CLIP.videoId, play: false })
    }
  })

  it('экран перезагрузили — продолжит с того места, где был', () => {
    play()
    answer(videoDeck.screen, 'playing', { time: 42 })
    expect(videoDeck.screenPlanAfterReload(false)).toMatchObject({ startAt: 42, play: true })
  })

  it('громкость одна на все плееры и запоминается', () => {
    const store = createMemoryStore()
    videoDeck.reset(store)
    play()
    commands.player({ type: 'volume', value: 40 })
    expect(videoDeck.screen.plan!.volume).toBe(40)
    videoDeck.reset(store)
    expect(videoDeck.volume).toBe(40)
  })
})

describe('GO не выпускает то, что не заиграет', () => {
  const tryGo = () => {
    commands.openSong(1)
    commands.go()
    commands.openVideo(CLIP, 'video')
  }
  it.each([100, 101, 150, 153])('ошибка %i из превью', (error) => {
    tryGo()
    answer(videoDeck.preview, 'error', { error })
    commands.go()
    expect(ui.lastNotice).toBeTruthy()
    expect(onScreen()).toBe('slide')
  })
  it('нет интернета', () => {
    tryGo()
    videoDeck.online = false
    commands.go()
    expect(ui.lastNotice).toMatch(/Нет интернета/)
    expect(onScreen()).toBe('slide')
  })
  it('экран не открыт', () => {
    tryGo()
    connected = false
    commands.go()
    expect(ui.lastNotice).toMatch(/Открыть экран/)
    expect(onScreen()).toBe('slide')
  })
  it('временная ошибка сети запуску не мешает', () => {
    tryGo()
    answer(videoDeck.preview, 'error', { error: -2 })
    commands.go()
    expect(onScreen()).toBe('video')
  })
})

describe('музыка и слайды', () => {
  const linked = () => {
    commands.openSong(1)
    commands.linkMusic(TUNE)
    answer(videoDeck.desk, 'ready')
  }

  it('первый GO включает музыку, следующие только листают', () => {
    linked()
    commands.go()
    expect(videoDeck.desk.plan!.play).toBe(true)
    expect(onScreen()).toBe('slide')
    answer(videoDeck.desk, 'playing')
    commands.player({ type: 'pause' })
    commands.go()
    expect(videoDeck.desk.plan!.play).toBe(false)
  })

  it('можно включать музыку отдельно от GO', () => {
    linked()
    videoDeck.setStartWithGo(false)
    commands.go()
    expect(videoDeck.desk.plan!.play).toBe(false)
    commands.player({ type: 'play' })
    expect(videoDeck.desk.plan!.play).toBe(true)
  })

  it('связь помнится: песня открывается со своей музыкой, другая — без', () => {
    linked()
    commands.openSong(2)
    expect(videoDeck.desk.ref).toBeNull()
    commands.openSong(1)
    expect(videoDeck.desk.ref).toEqual(TUNE)
    commands.unlinkMusic()
    commands.openSong(2)
    commands.openSong(1)
    expect(videoDeck.desk.ref).toBeNull()
  })

  it('играющую музыку открытие другой песни не трогает', () => {
    linked()
    commands.go()
    answer(videoDeck.desk, 'playing')
    commands.openSong(2)
    commands.go()
    expect(videoDeck.desk.ref).toEqual(TUNE)
    expect(videoDeck.desk.plan!.play).toBe(true)
  })

  it('«Стоп» затихает плавно, громкость потом прежняя', () => {
    linked()
    commands.go()
    answer(videoDeck.desk, 'playing')
    commands.player({ type: 'stop' })
    vi.advanceTimersByTime(800)
    expect(videoDeck.fading).toBe(true)
    expect(videoDeck.desk.plan!.volume).toBeLessThan(60)
    vi.advanceTimersByTime(1000)
    expect(videoDeck.fading).toBe(false)
    expect(videoDeck.desk.plan).toMatchObject({ play: false, volume: 100 })
  })

  it('ролик на экран глушит музыку, blackout и Esc — нет', () => {
    linked()
    commands.go()
    answer(videoDeck.desk, 'playing')
    commands.toggleBlackout()
    commands.toggleBlackout()
    commands.clearLive()
    expect(videoDeck.desk.plan!.play).toBe(true)
    play()
    expect(videoDeck.desk.plan).toBeNull()
  })

  it('музыка без песни: GO включает её и не меняет экран', () => {
    commands.openSong(1)
    commands.go()
    commands.openVideo(TUNE, 'music')
    answer(videoDeck.desk, 'ready')
    commands.go()
    answer(videoDeck.desk, 'playing')
    expect(onScreen()).toBe('slide')
    expect(videoDeck.desk.playing).toBe(true)
    commands.go()
    expect(videoDeck.desk.playing).toBe(false)
  })
})

describe('порядок служения', () => {
  it('ролик добавляется и открывается снова', () => {
    commands.openVideo(CLIP, 'video')
    expect(setlist.addCurrent()).toBe(true)
    expect(setlist.items[0]).toEqual({ kind: 'video', mode: 'video', ...CLIP })
    commands.openSong(1)
    setlist.open(0)
    expect(show.source).toEqual({ kind: 'video', mode: 'video', ...CLIP })
  })

  it('связь песни с роликом уезжает в файл и приезжает из него', () => {
    commands.openSong(1)
    commands.linkMusic(TUNE)
    setlist.addCurrent()
    expect(setlist.items[0]).not.toHaveProperty('music')
    const file = setlist.exportJson()
    videoLibrary.reset()
    setlist.reset()
    expect(setlist.importJson(file)).toBe(true)
    expect(setlist.items[0]).not.toHaveProperty('music')
    setlist.open(0)
    expect(videoDeck.openMusic).toEqual(TUNE)
  })

  it('название пришло позже — порядок и открытый пункт подписаны', () => {
    const nameless = { ...CLIP, title: 'Ролик YouTube' }
    commands.openVideo(nameless, 'video')
    setlist.addCurrent()
    show.renameVideo(CLIP.videoId, 'Настоящее')
    setlist.renameVideo(CLIP.videoId, 'Настоящее')
    expect(show.title).toBe('Настоящее')
    expect(setlist.items[0].title).toBe('Настоящее')
  })

  it('openNext ставит следующий пункт в превью, последний — на месте', () => {
    commands.openVideo(CLIP, 'video')
    setlist.addCurrent()
    commands.openSong(1)
    setlist.addCurrent()
    setlist.open(0)
    expect(setlist.nextItem?.kind).toBe('song')
    expect(setlist.openNext()).toBe(true)
    expect(show.kind).toBe('song')
    expect(setlist.openNext()).toBe(false)
  })
})

describe('состояние для другого пульта', () => {
  it('снимок проходит через JSON и говорит, что играет', () => {
    expect(videoDeck.snapshot()).toBeNull()
    play()
    const snapshot = videoDeck.snapshot()!
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual({
      role: 'screen',
      videoId: CLIP.videoId,
      title: CLIP.title,
      phase: 'playing',
      time: 6,
      duration: 100,
      volume: 100,
      muted: false,
      error: null,
    })
  })
})
