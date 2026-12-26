import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { data } from '../../src/lib/data/db.svelte'
import { projSettings } from '../../src/lib/projection/settings.svelte'
import { setlist } from '../../src/lib/show/setlist.svelte'
import { show } from '../../src/lib/show/show.svelte'
import { ui } from '../../src/lib/ui/notices.svelte'
import { videoDeck } from '../../src/lib/video/deck.svelte'
import type { RemotePlayer } from '../../src/lib/video/remote'
import { PhoneActions } from '../../src/phone/actions.svelte'
import type { PartsStore } from '../../src/phone/parts.svelte'
import { songs } from '../fixtures'

/** Телефон рядом с компьютером, в зале идёт ролик */
const CLIP = { videoId: 'aaaaaaaaaaa', start: 0, title: 'Свидетельство' }
const parts = { ensureSong: async () => true, ensureBook: async () => true } as unknown as PartsStore
let actions: PhoneActions

const player = (phase: RemotePlayer['phase']): RemotePlayer => ({
  role: 'screen', ...CLIP, phase, time: 5, duration: 60, volume: 80, muted: false, error: null, at: Date.now(),
})
const asked = () => videoDeck.report(null).asks.map((a) => [a.command.type, a.target])

beforeEach(() => {
  vi.useFakeTimers()
  data.songs = songs
  projSettings.reset()
  setlist.reset()
  videoDeck.reset()
  ui.clearNotice()
  show.blackout = false
  videoDeck.viewer = videoDeck.atComputer = videoDeck.reachable = true
  show.loadVideo(CLIP, 'video')
  show.go()
  videoDeck.remoteAir = 'shown'
  videoDeck.remotePlayer = player('playing')
  actions = new PhoneActions(parts)
})
afterEach(() => {
  videoDeck.reset()
  show.restoreAir(null, 0)
  vi.useRealTimers()
})

describe('случайное касание не обрывает ролик', () => {
  it('слайд показывается со второго нажатия', async () => {
    await actions.openSong(1, 'Песня', true)
    expect(show.air?.source.kind).toBe('video')
    expect(ui.lastNotice).toMatch(/идёт ролик/)
    actions.showSlide(0)
    expect(show.air?.source.kind).toBe('song')
  })

  it('два касания разных слайдов — это не подтверждение', async () => {
    await actions.openSong(1, 'Песня')
    actions.showSlide(0)
    actions.showSlide(1)
    expect(show.air?.source.kind).toBe('video')
    actions.showSlide(1)
    expect(show.liveIdx).toBe(1)
  })

  it('«Стоп» и «Убрать» тоже спрашивают, а через 5 секунд — заново', () => {
    actions.player({ type: 'stop' })
    vi.advanceTimersByTime(5000)
    actions.player({ type: 'stop' })
    expect(asked()).toEqual([])
    actions.clear()
    expect(show.air).not.toBeNull()
    actions.clear()
    expect(show.air).toBeNull()
  })

  it('пауза, перемотка и громкость — сразу', () => {
    actions.player({ type: 'pause' })
    actions.player({ type: 'skip', by: 10 })
    actions.player({ type: 'volume', value: 20 })
    const target = { videoId: CLIP.videoId, role: 'screen' }
    expect(asked()).toEqual([['pause', target], ['skip', target], ['volume', null]])
  })

  it('ролик стоит на паузе или кончился — слайд показывается сразу', async () => {
    videoDeck.remoteAir = 'paused'
    await actions.openSong(1, 'Песня', true)
    expect(show.air?.source.kind).toBe('song')
  })
})
