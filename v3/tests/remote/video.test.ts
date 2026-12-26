import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { data } from '../../src/lib/data/db.svelte'
import { serviceScreen } from '../../src/lib/projection/service-screen.svelte'
import { projSettings } from '../../src/lib/projection/settings.svelte'
import { currentContent } from '../../src/lib/projector/sync.svelte'
import { applyLive, applyOpen, normalizeSession, takeSession } from '../../src/lib/remote/session.svelte'
import { commands } from '../../src/lib/show/commands.svelte'
import { history } from '../../src/lib/show/history.svelte'
import { setlist } from '../../src/lib/show/setlist.svelte'
import { show } from '../../src/lib/show/show.svelte'
import { ui } from '../../src/lib/ui/notices.svelte'
import { videoDeck } from '../../src/lib/video/deck.svelte'
import { videoLibrary } from '../../src/lib/video/library.svelte'
import type { PlayerCommand } from '../../src/lib/video/protocol'
import { rstDb, songs } from '../fixtures'

/**
 * Ролик в эфире и два пульта. Хранилища у пультов общие для процесса, поэтому
 * «другой пульт» — это тот же модуль с чистым состоянием, а обмен — снимок,
 * прошедший через JSON, как по сети.
 */
const CLIP = { videoId: 'aaaaaaaaaaa', start: 0, title: 'Свидетельство' }
const TUNE = { videoId: 'bbbbbbbbbbb', start: 0, title: 'Минусовка' }

function clean() {
  data.bibles = { RST: rstDb }
  data.translation = 'RST'
  data.songs = songs
  show.source = null
  show.kind = null
  show.slides = []
  show.restoreAir(null, 0)
  show.blackout = false
  serviceScreen.resetStore()
  projSettings.reset()
  videoLibrary.reset()
  videoDeck.reset()
  setlist.reset()
  history.clear()
  ui.clearNotice()
}

const wire = () => JSON.parse(JSON.stringify(takeSession())) as unknown

async function receive(raw: unknown) {
  const session = normalizeSession(raw)!
  applyLive(session, projSettings.snapshot())
  await applyOpen(session, async () => true, () => false, () => {})
}

/** Состояние компьютера, где идёт ролик */
function computerWithVideo() {
  commands.openVideo(CLIP, 'video')
  commands.go()
  const plan = videoDeck.screen.plan!
  videoDeck.acceptScreen(
    { session: plan.session, phase: 'playing', time: 3, duration: 60, asked: true, error: null, title: '' },
    false,
  )
}

/** Телефон принял состояние, что-то сделал и отправил своё */
async function phone(state: unknown, act: () => void): Promise<unknown> {
  clean()
  videoDeck.viewer = videoDeck.atComputer = videoDeck.reachable = true
  await receive(state)
  act()
  return wire()
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('нет сети'))))
  clean()
})
afterEach(() => {
  clean()
  vi.unstubAllGlobals()
})

describe('телефон видит ролик на компьютере', () => {
  it('знает, что идёт, и показывает это, а не пустоту', async () => {
    computerWithVideo()
    await phone(wire(), () => {
      expect(show.liveSlide?.reference).toBe(CLIP.title)
      expect(videoDeck.airVideo).toBe('shown')
      expect(currentContent()).toEqual({ kind: 'video', videoId: CLIP.videoId, title: CLIP.title })
    })
  })

  it('на паузе и после конца говорит правду: в зале фон', async () => {
    computerWithVideo()
    commands.player({ type: 'pause' })
    await phone(wire(), () => {
      expect(videoDeck.airVideo).toBe('paused')
      expect(currentContent()).toEqual({ kind: 'empty' })
    })
  })

  it('время ролика в комнату не уходит: иначе она получала бы сообщения без конца', () => {
    computerWithVideo()
    const before = JSON.stringify(takeSession())
    videoDeck.acceptScreen({ ...videoDeck.screen.status!, time: 4 }, false)
    expect(JSON.stringify(takeSession())).toBe(before)
  })
})

describe('действия с телефона', () => {
  /** Компьютер с идущим роликом принимает то, что сделал телефон */
  async function afterPhone(act: () => void) {
    computerWithVideo()
    const { ref, plan, status } = videoDeck.screen
    const mine = wire()
    const theirs = await phone(mine, act)
    clean()
    // Компьютер всё это время жил своей жизнью: возвращаем его как был
    show.loadVideo(CLIP, 'video')
    show.go()
    videoDeck.restoreAir({ ref: ref!, plan: plan!, time: status!.time })
    await receive(theirs)
  }

  it('готовит следующее — ролик идёт дальше', async () => {
    await afterPhone(() => {
      commands.openSong(1)
      setlist.add({ kind: 'note', title: 'Объявления', text: 'Текст' })
    })
    expect(videoDeck.showsVideo).toBe(true)
    expect(show.kind).toBe('song')
    expect(setlist.items).toHaveLength(1)
  })

  it('показал слайд — ролик уступает экран', async () => {
    await afterPhone(() => {
      commands.openSong(1)
      commands.go()
    })
    expect(videoDeck.onAir).toBe(false)
    expect(currentContent().kind).toBe('slide')
  })

  it('убрал картинку — ролик снят', async () => {
    await afterPhone(() => commands.clearLive())
    expect(videoDeck.onAir).toBe(false)
    expect(currentContent()).toEqual({ kind: 'empty' })
  })

  it('чёрный экран и обратно — ролик на паузе, потом на том же месте', async () => {
    await afterPhone(() => commands.toggleBlackout())
    expect(currentContent()).toEqual({ kind: 'blackout' })
    expect(videoDeck.screenPlan(true)!.play).toBe(false)
    expect(videoDeck.onAir).toBe(true)
  })

  it('открыл ролик — на компьютере он в превью и сам не запускается', async () => {
    const theirs = await phone(wire(), () => commands.openVideo(CLIP, 'video'))
    clean()
    await receive(theirs)
    expect(show.source).toMatchObject({ kind: 'video', videoId: CLIP.videoId })
    expect(videoDeck.preview.ref).toEqual(CLIP)
    expect(videoDeck.onAir).toBe(false)
  })

  it('«Показать» — компьютер запускает ролик один раз и отвечает', async () => {
    const theirs = await phone(wire(), () => {
      commands.openVideo(CLIP, 'video')
      commands.go()
      expect(videoDeck.pending).toBe(true)
      expect(show.liveSlide).toBeNull()
    })
    clean()
    await receive(theirs)
    expect(videoDeck.onAir).toBe(true)
    expect(videoDeck.showsVideo).toBe(true)
    commands.player({ type: 'stop' })
    // То же состояние пришло ещё раз (переподключение) — просьба уже выполнена
    await receive(theirs)
    expect(videoDeck.onAir).toBe(false)
  })

  it('просьба опоздала: телефон был без связи — ролик сам не заиграет', async () => {
    const theirs = (await phone(wire(), () => {
      commands.openVideo(CLIP, 'video')
      commands.go()
    })) as { video: { asks: Array<{ at: number }> } }
    theirs.video.asks[0].at -= 30_000
    clean()
    await receive(theirs)
    expect(videoDeck.onAir).toBe(false)
  })

  it('показать нельзя — телефон узнаёт причину', async () => {
    let request: unknown
    const phoneState = await phone(wire(), () => {
      commands.openVideo(CLIP, 'video')
      commands.go()
      request = wire()
    })
    void phoneState
    clean()
    videoDeck.online = false
    await receive(request)
    expect(videoDeck.onAir).toBe(false)
    const answer = wire() as { video: { reply: { text: string }; obstacle: string } }
    expect(answer.video.reply.text).toMatch(/Нет интернета/)
    expect(answer.video.obstacle).toMatch(/Нет интернета/)
  })

  it('пауза, перемотка, громкость и стоп', async () => {
    const press = async (...list: PlayerCommand[]) => {
      const { ref, plan, status } = videoDeck.screen
      const theirs = await phone(wire(), () => list.forEach((c) => commands.player(c)))
      clean()
      show.loadVideo(CLIP, 'video')
      show.go()
      videoDeck.restoreAir({ ref: ref!, plan: plan!, time: 20 })
      videoDeck.acceptScreen({ ...status!, time: 20 }, false)
      await receive(theirs)
    }
    computerWithVideo()
    await press({ type: 'skip', by: 10 }, { type: 'skip', by: 10 }, { type: 'volume', value: 30 })
    expect(videoDeck.screen.plan!.seek).toEqual({ n: 2, to: 40 })
    expect(videoDeck.volume).toBe(30)
    computerWithVideo()
    await press({ type: 'pause' })
    expect(videoDeck.airVideo).toBe('paused')
    computerWithVideo()
    await press({ type: 'stop' })
    expect(videoDeck.onAir).toBe(false)
  })

  it('нет связи — говорит об этом, а не делает вид, что нажалось', async () => {
    computerWithVideo()
    await phone(wire(), () => {
      videoDeck.reachable = false
      commands.player({ type: 'pause' })
      expect(ui.lastNotice).toMatch(/Нет связи/)
      expect(videoDeck.airVideo).toBe('shown')
    })
  })

  it('перед экраном /tv/ говорит, что роликов там нет', () => {
    videoDeck.viewer = true
    commands.openVideo(CLIP, 'video')
    commands.go()
    expect(ui.lastNotice).toMatch(/На этом экране ролики YouTube не показываются/)
    expect(currentContent()).toEqual({ kind: 'empty' })
  })
})

describe('опоздавшее состояние', () => {
  it('ролик, который уже остановили, сам не запускается', async () => {
    computerWithVideo()
    const old = wire()
    commands.player({ type: 'stop' })
    await receive(old)
    expect(videoDeck.onAir).toBe(false)
    expect(show.liveSlide).toBeNull()
  })
})

describe('музыка песни', () => {
  it('первый слайд с телефона включает музыку; старое состояние — нет', async () => {
    commands.openSong(1)
    commands.linkMusic(TUNE)
    const mine = wire()
    const theirs = (await phone(mine, () => {
      commands.go()
      videoDeck.ask({ type: 'first-slide' }, null)
    })) as { video: { asks: unknown[] } }
    const computer = async (state: unknown) => {
      clean()
      commands.openSong(1)
      commands.linkMusic(TUNE)
      await receive(state)
    }
    await computer(theirs)
    expect(show.liveSlide).not.toBeNull()
    expect(videoDeck.desk.playing).toBe(true)
    await computer({ ...theirs, video: { ...theirs.video, asks: [] } })
    expect(show.liveSlide).not.toBeNull()
    expect(videoDeck.desk.playing).toBe(false)
  })

  it('песня, открытая с телефона, приносит на компьютере свою музыку, а не прежнюю', async () => {
    commands.openSong(1)
    commands.linkMusic(TUNE)
    const theirs = await phone(wire(), () => commands.openSong(2))
    clean()
    commands.openSong(1)
    commands.linkMusic(TUNE)
    await receive(theirs)
    expect(show.source).toEqual({ kind: 'song', id: 2 })
    expect(videoDeck.openMusic).toBeNull()
  })
})
