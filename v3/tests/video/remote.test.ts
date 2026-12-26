import { describe, expect, it } from 'vitest'
import {
  ASK_TTL_MS,
  freshAsks,
  nextReport,
  normalizeReport,
  NO_REPORT,
  optimistic,
  playerTime,
  sameTarget,
  shiftReport,
  type RemotePlayer,
} from '../../src/lib/video/remote'
import type { PlayerSnapshot } from '../../src/lib/video/protocol'

const T = 1_000_000
const snapshot = (patch: Partial<PlayerSnapshot> = {}): PlayerSnapshot => ({
  role: 'screen',
  videoId: 'aaaaaaaaaaa',
  title: 'Ролик',
  phase: 'playing',
  time: 10,
  duration: 100,
  volume: 80,
  muted: false,
  error: null,
  ...patch,
})
const player = (patch: Partial<RemotePlayer> = {}): RemotePlayer => ({ ...snapshot(), at: T, ...patch })

describe('доклад компьютера', () => {
  it('ролик идёт как должен — нового доклада нет: комнату не тревожим', () => {
    const first = nextReport(null, snapshot(), T)!
    expect(nextReport(first, snapshot({ time: 15.3 }), T + 5000)).toBe(first)
    expect(nextReport(first, snapshot({ time: 69.6 }), T + 60_000)).toBe(first)
  })
  it('перемотали, встал, сменилась громкость — новый', () => {
    const first = nextReport(null, snapshot(), T)!
    expect(nextReport(first, snapshot({ time: 40 }), T + 1000)).toMatchObject({ time: 40, at: T + 1000 })
    expect(nextReport(first, snapshot({ phase: 'paused', time: 11 }), T + 1000)).not.toBe(first)
    expect(nextReport(first, snapshot({ time: 11, volume: 20 }), T + 1000)).not.toBe(first)
    expect(nextReport(first, null, T)).toBeNull()
  })
  it('телефон сам считает время, но не дальше конца и не на паузе', () => {
    expect(playerTime(player(), T + 5000)).toBe(15)
    expect(playerTime(player(), T + 500_000)).toBe(100)
    expect(playerTime(player({ phase: 'paused' }), T + 5000)).toBe(10)
  })
})

describe('нажатие на телефоне', () => {
  it('видно сразу', () => {
    expect(optimistic(player(), { type: 'pause' }, T + 2000)).toMatchObject({ phase: 'paused', time: 12 })
    expect(optimistic(player(), { type: 'skip', by: 10 }, T + 2000)).toMatchObject({ time: 22, at: T + 2000 })
    expect(optimistic(player(), { type: 'skip', by: 500 }, T)).toMatchObject({ time: 99 })
    expect(optimistic(player(), { type: 'volume', value: 5 }, T)).toMatchObject({ volume: 5 })
    expect(optimistic(player({ phase: 'paused' }), { type: 'toggle' }, T)).toMatchObject({ phase: 'starting' })
  })
  it('устаревшее и из будущего не выполняется', () => {
    const ask = (at: number) => ({ id: String(at), at, target: null, command: { type: 'show' as const } })
    const list = [ask(T - ASK_TTL_MS - 1), ask(T - 1000), ask(T + 60_000)]
    expect(freshAsks(list, T).map((a) => a.at)).toEqual([T - 1000])
  })
})

describe('по сети', () => {
  it('проходит через JSON и сдвиг часов туда и обратно', () => {
    const report = {
      air: 'shown' as const,
      player: player(),
      obstacle: null,
      reply: { id: 'a', text: null },
      asks: [{ id: 'b', at: T, target: { videoId: 'aaaaaaaaaaa', role: 'screen' as const }, command: { type: 'skip' as const, by: 10 } }],
    }
    const sent = JSON.parse(JSON.stringify(shiftReport(report, 5000)))
    expect(sent.player.at).toBe(T + 5000)
    expect(shiftReport(normalizeReport(sent), -5000)).toEqual(report)
  })
  it('просьба прежней вкладки телефона без ролика читается, но ни к чему не относится', () => {
    const old = normalizeReport({ asks: [{ id: 'a', at: T, command: { type: 'stop' } }] })
    expect(old.asks).toEqual([{ id: 'a', at: T, target: null, command: { type: 'stop' } }])
    expect(sameTarget(old.asks[0].target, null)).toBe(false)
  })
  it('мусор и пульт прежней версии — просто нет ролика', () => {
    for (const bad of [undefined, null, 'shown', 5, { player: {}, asks: [{ id: 1 }, { id: 'x', at: 1, command: { type: 'rm' } }] }]) {
      expect(normalizeReport(bad)).toEqual(NO_REPORT)
    }
  })
})
