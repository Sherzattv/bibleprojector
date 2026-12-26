import { describe, it, expect, beforeEach } from 'vitest'
import { commands } from '../../src/lib/show/commands.svelte'
import { edits } from '../../src/lib/show/edits.svelte'
import { history } from '../../src/lib/show/history.svelte'
import { setlist } from '../../src/lib/show/setlist.svelte'
import { show } from '../../src/lib/show/show.svelte'
import { data } from '../../src/lib/data/db.svelte'
import { projSettings } from '../../src/lib/projection/settings.svelte'
import { serviceScreen } from '../../src/lib/projection/service-screen.svelte'
import { createMemoryStore } from '../../src/lib/utils/storage'
import { rstDb, nrtDb, songs } from '../fixtures'

beforeEach(() => {
  data.bibles = { RST: rstDb, NRT: nrtDb }
  data.translation = 'RST'
  data.songs = songs
  show.clear()
  show.blackout = false
  show.secondaryCode = null
  edits.reset()
  history.clear()
  projSettings.reset()
  serviceScreen.resetStore()
  setlist.reset(createMemoryStore())
})

/** Песня 1 («Благодать»: куплет и припев) в эфире первым слайдом */
function songOnAir() {
  commands.openSong(1)
  commands.go()
  return show.liveSlide!
}

describe('открытие другого элемента не меняет эфир', () => {
  it('песня, глава, заметка и пункт порядка — в эфире прежний слайд', () => {
    const live = songOnAir()
    setlist.add({ kind: 'song', id: 2, title: '1000 рук' })
    const openers = [
      () => commands.openRef('JHN', 3, 2),
      () => commands.openSong(2),
      () => commands.openNote('Объявления', 'текст'),
      () => setlist.open(0),
    ]
    for (const open of openers) {
      open()
      expect(show.liveSlide).toEqual(live)
      expect(show.liveKind).toBe('song')
      // Ни один слайд нового элемента не помечен эфирным
      expect(show.liveIdx).toBe(-1)
    }
  })

  it('листание превью эфир не трогает, GO отправляет новое', () => {
    const live = songOnAir()
    commands.openRef('JHN', 3, 1)
    commands.next()
    expect(show.liveSlide).toEqual(live)
    commands.go()
    expect(show.liveKind).toBe('bible')
    expect(show.liveSlide!.verse).toBe(2)
    expect(show.liveIdx).toBe(1)
  })

  it('«Очистить» гасит эфир и при другом открытом элементе', () => {
    songOnAir()
    commands.openRef('JHN', 3, 1)
    commands.clearLive()
    expect(show.liveSlide).toBeNull()
    expect(show.liveKind).toBeNull()
  })

  it('историю пишет только GO', () => {
    songOnAir()
    commands.openRef('JHN', 3, 1)
    expect(history.items).toHaveLength(1)
    commands.go()
    expect(history.items[0].reference).toBe('От Иоанна 3:1')
  })
})

describe('вернулись к элементу, который в эфире', () => {
  it('слайд снова помечен эфирным, а превью — где попросили', () => {
    commands.openRef('JHN', 3, 1)
    commands.go()
    commands.openSong(1)
    commands.openRef('JHN', 3, 2)
    expect([show.liveIdx, show.previewIdx]).toEqual([0, 1])
  })

  it('та же глава в другом переводе эфирной не помечается', () => {
    commands.openRef('JHN', 3, 1)
    commands.go()
    commands.openSong(1)
    commands.setTranslation('NRT')
    commands.openRef('JHN', 3, 1)
    expect(show.liveIdx).toBe(-1)
  })
})

describe('смена перевода и правки', () => {
  it('открыт другой элемент — эфир остаётся в прежнем переводе', () => {
    commands.openRef('JHN', 3, 1)
    commands.go()
    const live = show.liveSlide
    commands.openSong(1)
    commands.setTranslation('NRT')
    commands.setSecondaryTranslation('RST')
    expect(show.liveSlide).toEqual(live)
  })

  it('открыта эфирная глава — второй перевод появляется и в эфире', () => {
    commands.openRef('JHN', 3, 1)
    commands.go()
    commands.setSecondaryTranslation('NRT')
    expect(show.liveSlide!.secondary?.text).toContain('Никодим')
    expect(show.liveIdx).toBe(0)
  })

  it('правка нового элемента эфир не меняет, правка эфирного слайда — меняет', () => {
    const live = songOnAir()
    commands.openRef('JHN', 3, 1)
    show.updateSlideText(0, 'Правка стиха')
    expect(show.liveSlide).toEqual(live)
    commands.go()
    show.updateSlideText(0, 'Исправлено')
    expect(show.liveSlide!.text).toBe('Исправлено')
    expect(show.liveIdx).toBe(0)
  })
})

describe('подсветка строк, пока готовится другое', () => {
  beforeEach(() => projSettings.setText({ lineHighlight: true }))

  it('GO сразу отправляет новую песню, а не шагает по строкам старой', () => {
    commands.openSong(4) // «Строка один / Строка два»
    commands.go()
    commands.openSong(1)
    expect(show.liveLine).toBe(0)
    commands.go()
    expect(show.liveSlide!.reference).toContain('Благодать')
  })

  it('та же песня открыта заново — первый GO отправляет слайд, дальше строки', () => {
    commands.openSong(4)
    commands.go()
    commands.go()
    expect(show.liveLine).toBe(1)
    commands.openSong(4)
    expect(show.liveLine).toBe(1) // открытие подсветку не сбрасывает
    commands.go()
    expect(show.liveLine).toBe(0)
    commands.go()
    expect(show.liveLine).toBe(1)
  })
})
