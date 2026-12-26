import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOSE, PING, PONG } from '../../src/lib/remote/protocol'
import { RoomSocket, type LinkStatus, type Trouble } from '../../src/lib/remote/socket'

class FakeWs {
  readyState = 0
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: unknown }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  send(d: string) {
    this.sent.push(d)
  }
  close() {
    this.readyState = 3
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  get(data: unknown) {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) })
  }
  fail(code = 1006) {
    this.readyState = 3
    this.onclose?.({ code })
  }
}

let sockets: FakeWs[]
let statuses: LinkStatus[]
let refused: number[]
let troubles: Trouble[]
let health: () => Promise<number>
let link: RoomSocket
const last = () => sockets.at(-1)!

beforeEach(() => {
  vi.useFakeTimers()
  sockets = []
  statuses = []
  refused = []
  troubles = []
  health = async () => 200
  link = new RoomSocket({
    url: 'ws://x',
    protocols: () => ['bp1'],
    onMessage: () => {},
    onStatus: (s) => statuses.push(s),
    onRefused: (c) => refused.push(c),
    onTrouble: (t) => troubles.push(t),
    create: () => {
      const ws = new FakeWs()
      sockets.push(ws)
      return ws as unknown as WebSocket
    },
    health: () => health(),
  })
  link.start()
})
afterEach(() => {
  link.stop()
  vi.useRealTimers()
})

function online() {
  last().open()
  last().get({ t: 'hi' })
}

describe('соединение с комнатой', () => {
  it('«на связи» — только когда ответила комната', () => {
    last().open()
    expect(statuses).toEqual(['connecting'])
    last().get({ t: 'hi' })
    expect(statuses).toEqual(['connecting', 'online'])
  })

  it('обрыв — переподключается само', () => {
    online()
    last().fail()
    expect(statuses.at(-1)).toBe('offline')
    expect(link.send({ t: 'put' })).toBe(false)
    vi.advanceTimersByTime(1500)
    expect(sockets).toHaveLength(2)
    online()
    expect(statuses.at(-1)).toBe('online')
    expect(link.send({ t: 'put' })).toBe(true)
  })

  it('тишина в ответ на ping — это обрыв', () => {
    online()
    vi.advanceTimersByTime(25_000)
    expect(last().sent).toContain(PING)
    last().get(PONG)
    vi.advanceTimersByTime(10_000)
    expect(statuses.at(-1)).toBe('online')
    vi.advanceTimersByTime(15_000 + 7000)
    expect(statuses.at(-1)).toBe('offline')
  })

  it('телефон проснулся: мёртвый сокет распознаётся за секунды', () => {
    online()
    link.poke()
    vi.advanceTimersByTime(2600)
    expect(statuses.at(-1)).toBe('offline')
  })

  it('телефон проснулся между попытками — пробует сразу', () => {
    online()
    for (let i = 0; i < 6; i++) {
      last().fail()
      vi.advanceTimersByTime(12_100)
    }
    last().fail()
    const before = sockets.length
    link.poke()
    expect(sockets).toHaveLength(before + 1)
  })

  it('отказ комнаты — не повод стучаться дальше', () => {
    last().open()
    last().fail(CLOSE.badCode)
    expect(refused).toEqual([CLOSE.badCode])
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
  })

  it('соединение повисло на открытии — пробует заново', () => {
    vi.advanceTimersByTime(9000 + 1500)
    expect(sockets.length).toBeGreaterThan(1)
  })

  it('исчерпанный лимит отличается от пропавшего интернета', async () => {
    const failThree = async () => {
      for (let i = 0; i < 3; i++) {
        last().fail()
        await vi.advanceTimersByTimeAsync(4000)
      }
    }
    health = async () => 429
    await failThree()
    expect(troubles.at(-1)).toBe('limit')
    health = () => Promise.reject(new Error('offline'))
    await failThree()
    expect(troubles.at(-1)).toBe('network')
  })
})
