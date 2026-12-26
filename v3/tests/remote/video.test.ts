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
  videoDeck.viewer = videoDeck.atComputer = true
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

  it('запустить ролик не может и объясняет, где это сделать', async () => {
    const item = { kind: 'video' as const, mode: 'video' as const, ...CLIP }
    const theirs = await phone(wire(), () => {
      setlist.add(item)
      setlist.open(0)
      commands.go()
      expect(ui.lastNotice).toMatch(/на компьютере/)
      expect(show.liveSlide).toBeNull()
    })
    clean()
    await receive(theirs)
    // На компьютере ролик открылся в превью и ждёт GO оператора
    expect(show.source).toMatchObject({ kind: 'video', videoId: CLIP.videoId })
    expect(videoDeck.preview.ref).toEqual(CLIP)
    expect(videoDeck.onAir).toBe(false)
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
  it('песню показали с телефона: музыка не включается сама, компьютер подсказывает', async () => {
    commands.openSong(1)
    commands.linkMusic(TUNE)
    const mine = wire()
    const theirs = await phone(mine, () => commands.go())
    clean()
    commands.openSong(1)
    commands.linkMusic(TUNE)
    ui.clearNotice()
    await receive(theirs)
    expect(show.liveSlide).not.toBeNull()
    expect(videoDeck.desk.playing).toBe(false)
    expect(ui.lastNotice).toMatch(/Музыка к песне готова/)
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
