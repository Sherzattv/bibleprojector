import { describe, expect, it } from 'vitest'
import {
  applyPlayerCommand,
  createPlan,
  isPlaying,
  normalizePlayerCommand,
  normalizePlayerStatus,
  normalizeVideoPlan,
  normalizeVideoRef,
  timeLeft,
  type PlayerStatus,
} from '../../src/lib/video/protocol'

const ID = 'M7lc1UVf-VE'
const plan = () => createPlan('s1', { videoId: ID, start: 10 }, { volume: 80, muted: false })
const status = (patch: Partial<PlayerStatus> = {}): PlayerStatus => ({
  session: 's1',
  phase: 'playing',
  time: 30,
  duration: 100,
  asked: true,
  error: null,
  title: '',
  ...patch,
})

describe('команды плеера', () => {
  it('новый план стоит на месте', () => {
    expect(plan()).toEqual({
      session: 's1',
      videoId: ID,
      startAt: 10,
      play: false,
      seek: null,
      volume: 80,
      muted: false,
    })
  })

  it('toggle играет и ставит на паузу', () => {
    const playing = applyPlayerCommand(plan(), { type: 'toggle' }, null)
    expect(playing.play).toBe(true)
    expect(applyPlayerCommand(playing, { type: 'toggle' }, status()).play).toBe(false)
  })

  it('play после конца возвращает ролик к месту, с которого его начинали', () => {
    const ended = { ...plan(), play: true }
    const next = applyPlayerCommand(ended, { type: 'play' }, status({ phase: 'ended', time: 100 }))
    expect(next).toMatchObject({ play: true, seek: { n: 1, to: 10 } })
  })

  it('перемотка: каждая новая — с новым номером и не за край', () => {
    const one = applyPlayerCommand(plan(), { type: 'skip', by: 10 }, status())
    expect(one.seek).toEqual({ n: 1, to: 40 })
    const two = applyPlayerCommand(one, { type: 'skip', by: -500 }, status())
    expect(two.seek).toEqual({ n: 2, to: 0 })
    expect(applyPlayerCommand(two, { type: 'seek', to: 5000 }, status()).seek).toEqual({ n: 3, to: 99 })
  })

  it('перемотка по состоянию чужой сессии считает от начала ролика', () => {
    const next = applyPlayerCommand(plan(), { type: 'skip', by: 10 }, status({ session: 'old' }))
    expect(next.seek).toEqual({ n: 1, to: 20 })
  })

  it('громкость включает звук, mute её не сбивает', () => {
    const muted = applyPlayerCommand(plan(), { type: 'mute', on: true }, null)
    expect(muted).toMatchObject({ muted: true, volume: 80 })
    expect(applyPlayerCommand(muted, { type: 'volume', value: 140 }, null)).toMatchObject({
      muted: false,
      volume: 100,
    })
  })

  it('isPlaying: запрошенный запуск считается, конец, ошибка и блокировка — нет', () => {
    const on = { ...plan(), play: true }
    expect(isPlaying(plan(), status())).toBe(false)
    expect(isPlaying(on, null)).toBe(true)
    expect(isPlaying(on, status({ phase: 'starting' }))).toBe(true)
    for (const phase of ['ended', 'error', 'blocked'] as const) {
      expect(isPlaying(on, status({ phase }))).toBe(false)
    }
  })

  it('timeLeft: без длительности — null', () => {
    expect(timeLeft(status())).toBe(70)
    expect(timeLeft(status({ duration: 0 }))).toBeNull()
    expect(timeLeft(null)).toBeNull()
  })
})

describe('проверка чужих данных', () => {
  it('всё проходит через JSON без потерь', () => {
    const p = { ...plan(), seek: { n: 2, to: 5 } }
    expect(normalizeVideoPlan(JSON.parse(JSON.stringify(p)))).toEqual(p)
    expect(normalizePlayerStatus(JSON.parse(JSON.stringify(status())))).toEqual(status())
  })

  it('мусор отбрасывается', () => {
    expect(normalizeVideoPlan(null)).toBeNull()
    expect(normalizeVideoPlan({ session: 's', videoId: '"><script>' })).toBeNull()
    expect(normalizeVideoPlan({ videoId: ID })).toBeNull()
    expect(normalizePlayerStatus({ session: 's', phase: 'dancing' })).toBeNull()
    expect(normalizeVideoRef({ videoId: 'no' })).toBeNull()
    expect(normalizeVideoRef({ videoId: ID, start: -5, title: ' ' })).toEqual({
      videoId: ID,
      start: 0,
      title: 'Ролик YouTube',
    })
  })

  it('команды с телефона: понятные проходят, остальные — null', () => {
    expect(normalizePlayerCommand({ type: 'pause', extra: 1 })).toEqual({ type: 'pause' })
    expect(normalizePlayerCommand({ type: 'volume', value: 250 })).toEqual({ type: 'volume', value: 100 })
    expect(normalizePlayerCommand({ type: 'seek', to: 'x' })).toBeNull()
    expect(normalizePlayerCommand({ type: 'mute', on: true })).toEqual({ type: 'mute', on: true })
    expect(normalizePlayerCommand({ type: 'format-disk' })).toBeNull()
    expect(normalizePlayerCommand('stop')).toBeNull()
  })
})
