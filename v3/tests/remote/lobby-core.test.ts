import { beforeEach, describe, expect, it } from 'vitest'
import {
  LobbyCore,
  SHORT_MS,
  TRIES_PER_ADDRESS,
  TRIES_TOTAL,
  TRY_WINDOW_MS,
  isShort,
} from '../../src/lib/remote/lobby-core'

let data: Map<string, unknown>
let clock: number
let next: string[]
let lobby: LobbyCore

beforeEach(() => {
  data = new Map()
  clock = 1_000_000
  next = []
  lobby = new LobbyCore(
    {
      get: (k) => structuredClone(data.get(k)),
      put: (k, v) => void data.set(k, structuredClone(v)),
      clear: () => data.clear(),
    },
    () => clock,
    () => next.shift() ?? '482915',
  )
})

describe('короткий код с экрана', () => {
  it('ведёт в ту же комнату с тем же кодом, что и QR', () => {
    const { short, until } = lobby.issue('ROOM', 'CODE')
    expect(isShort(short)).toBe(true)
    expect(until).toBe(clock + SHORT_MS)
    expect(lobby.resolve(short, 'a')).toEqual({ status: 'ok', room: 'ROOM', code: 'CODE' })
  })

  it('для того же кода цифры не меняются, срок продлевается', () => {
    const first = lobby.issue('ROOM', 'CODE')
    clock += SHORT_MS - 1000
    next = ['111111']
    expect(lobby.issue('ROOM', 'CODE')).toEqual({ short: first.short, until: clock + SHORT_MS })
  })

  it('двум экранам одинаковые цифры не выдаются', () => {
    next = ['482915', '482915', '222222']
    lobby.issue('A', '1')
    expect(lobby.issue('B', '2').short).toBe('222222')
    expect(lobby.resolve('482915', 'x')).toMatchObject({ room: 'A' })
  })

  it('истёк — не действует', () => {
    const { short } = lobby.issue('ROOM', 'CODE')
    clock += SHORT_MS + 1
    expect(lobby.resolve(short, 'a')).toEqual({ status: 'wrong' })
  })

  it('перебор с одного адреса упирается в предел, остальным не мешает', () => {
    const { short } = lobby.issue('ROOM', 'CODE')
    for (let i = 0; i < TRIES_PER_ADDRESS; i++) {
      expect(lobby.resolve('000000', 'bad').status).toBe('wrong')
    }
    // Теперь не поможет и верный код
    expect(lobby.resolve(short, 'bad').status).toBe('limited')
    expect(lobby.resolve(short, 'good').status).toBe('ok')
    clock += TRY_WINDOW_MS
    expect(lobby.resolve(short, 'bad').status).toBe('ok')
  })

  it('перебор со многих адресов тоже упирается в предел', () => {
    const { short } = lobby.issue('ROOM', 'CODE')
    for (let i = 0; i < TRIES_TOTAL; i++) lobby.resolve('000000', `addr${i}`)
    expect(lobby.resolve(short, 'good').status).toBe('limited')
  })

  it('отжившее стирается', () => {
    lobby.issue('A', '1')
    expect(lobby.sweep()).toBe(clock + SHORT_MS)
    clock += SHORT_MS + 1
    expect(lobby.sweep()).toBeNull()
    expect(data.size).toBe(0)
  })
})
