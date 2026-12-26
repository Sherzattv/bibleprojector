import { beforeEach, describe, expect, it } from 'vitest'
import { CLOSE, newKey, type Credentials } from '../../src/lib/remote/protocol'
import {
  INVITE_MS,
  MAX_ASKING,
  MAX_REFUSALS,
  RoomCore,
  STALE_MS,
  type Peer,
  type PeerInfo,
} from '../../src/lib/remote/room-core'

type Msg = { t: string; [k: string]: unknown }

/** Соединение в памяти: помнит, что ему прислали и чем закрыли */
class FakePeer implements Peer {
  info: PeerInfo | null = null
  got: Msg[] = []
  closed: number | null = null
  seenAt: number | null = null
  setInfo(info: PeerInfo) {
    this.info = info
  }
  send(data: string) {
    this.got.push(JSON.parse(data))
  }
  close(code: number) {
    this.closed ??= code
  }
  lastSeen() {
    return this.seenAt
  }
  last(t: string): Msg | undefined {
    return this.got.filter((m) => m.t === t).at(-1)
  }
}

let data: Map<string, unknown>
let peers: FakePeer[]
let clock: number
let core: RoomCore
/** Коды, к которым комната попросила цифры */
let shorts: string[]

/** Комната просыпается заново: всё — только из хранилища и сокетов */
function wake() {
  core = new RoomCore(
    {
      get: (k) => structuredClone(data.get(k)),
      put: (k, v) => void data.set(k, structuredClone(v)),
      clear: () => data.clear(),
    },
    () => peers.filter((p) => p.closed === null),
    () => clock,
    (code) => shorts.push(code),
  )
}

function connect(who: Credentials, name = 'iPhone'): FakePeer {
  const peer = new FakePeer()
  peers.push(peer)
  core.connect(peer, who, name)
  return peer
}
const say = (peer: FakePeer, msg: Msg) => core.message(peer, JSON.stringify(msg))
function hangUp(peer: FakePeer) {
  peer.closed ??= 1006
  core.disconnected(peer.info)
}

const screenKey = newKey()
const screen = () => connect({ role: 'screen', key: screenKey })
const codeOf = (s: FakePeer) => (s.last('code') ?? s.last('room'))!.code as string
const slide = (text: string) => ({ content: { kind: 'slide', text, reference: '' }, settings: {} })
const put = (peer: FakePeer, text: string, n = 1) =>
  say(peer, { t: 'put', n, air: slide(text), session: { text } })

/** Экран и первый телефон, подключённый по коду с экрана */
function paired() {
  const s = screen()
  const code = codeOf(s)
  const key = newKey()
  const phone = connect({ role: 'join', key, code })
  return { s, code, key, phone }
}

beforeEach(() => {
  data = new Map()
  peers = []
  clock = 1_000_000
  shorts = []
  wake()
})

describe('первый телефон', () => {
  it('новый экран получает код, телефон по нему становится хозяином', () => {
    const { s, phone } = paired()
    expect(phone.last('hi')).toMatchObject({ owner: true, air: null, screen: { online: true } })
    // Код с экрана исчез
    expect(s.last('code')).toMatchObject({ code: null, paired: true, name: 'iPhone' })
  })

  it('без кода и в несуществующую комнату войти нельзя, записей она не оставляет', () => {
    const lost = connect({ role: 'join', key: newKey(), code: 'AAAAAAAA' })
    expect(lost.closed).toBe(CLOSE.noRoom)
    expect(data.size).toBe(0)
    screen()
    expect(connect({ role: 'join', key: newKey(), code: 'AAAAAAAA' }).closed).toBe(CLOSE.badCode)
    expect(connect({ role: 'phone', key: newKey() }).closed).toBe(CLOSE.gone)
  })

  it('чужой экран не занимает комнату', () => {
    screen()
    expect(connect({ role: 'screen', key: newKey() }).closed).toBe(CLOSE.gone)
  })

  it('повтор входа с тем же ключом не ждёт разрешения: первый ответ мог потеряться', () => {
    const { code, key, phone } = paired()
    hangUp(phone)
    const again = connect({ role: 'join', key, code })
    expect(again.last('hi')).toMatchObject({ owner: true })
  })
})

describe('эфир', () => {
  it('слайд уходит на экран, экран подтверждает показ', () => {
    const { s, phone } = paired()
    put(phone, 'Привет', 7)
    const { rev } = phone.last('ok') as { rev: number } & Msg
    expect(phone.last('ok')).toMatchObject({ n: 7 })
    expect(s.last('air')).toMatchObject({ rev, air: slide('Привет') })
    say(s, { t: 'seen', rev })
    expect(phone.last('seen')).toMatchObject({ rev })
  })

  it('экран перезагрузился, комната спала — последний слайд на месте', () => {
    const { s, phone } = paired()
    put(phone, 'Стих')
    hangUp(s)
    expect(phone.last('screen')).toMatchObject({ screen: { online: false } })
    wake()
    expect(screen().last('room')).toMatchObject({ code: null, paired: true, air: slide('Стих') })
    expect(phone.last('screen')).toMatchObject({ screen: { online: true } })
  })

  it('телефон вернулся после обрыва и получил то же состояние', () => {
    const { s, key, phone } = paired()
    put(phone, 'Стих')
    say(s, { t: 'seen', rev: 1 })
    hangUp(phone)
    wake()
    const back = connect({ role: 'phone', key })
    expect(back.last('hi')).toMatchObject({ rev: 1, seen: 1, air: slide('Стих'), session: { text: 'Стих' } })
  })

  it('мусор и пустой эфир не портят состояние', () => {
    const { phone } = paired()
    put(phone, 'Стих')
    core.message(phone, 'не json')
    say(phone, { t: 'put', n: 2, air: null })
    say(phone, { t: 'put', n: 3, air: { content: 'строка' } })
    expect((data.get('air') as { rev: number }).rev).toBe(1)
  })

  it('экран молчит слишком долго — телефон узнаёт, что его нет', () => {
    const { s, phone } = paired()
    s.seenAt = clock
    clock += STALE_MS + 1
    put(phone, 'Стих')
    expect(s.closed).not.toBeNull()
    expect(phone.last('screen')).toMatchObject({ screen: { online: false } })
  })
})

describe('второй телефон', () => {
  it('по использованному коду ждёт разрешения; отказ — не пускает', () => {
    const { phone, code } = paired()
    const guest = connect({ role: 'join', key: newKey(), code }, 'Samsung')
    expect(guest.last('wait')).toBeTruthy()
    expect(guest.last('hi')).toBeUndefined()
    const [ask] = phone.last('asks')!.asks as Array<{ id: string; name: string }>
    expect(ask.name).toBe('Samsung')

    // Пока не пустили, управлять он не может
    put(guest, 'Чужое')
    expect(data.get('air')).toBeUndefined()

    say(phone, { t: 'answer', id: ask.id, ok: false })
    expect(guest.closed).toBe(CLOSE.refused)
    expect(phone.last('asks')).toMatchObject({ asks: [] })
  })

  it('с разрешения хозяина управляет вместе с ним и видит общий эфир', () => {
    const { s, phone, code } = paired()
    put(phone, 'Первый')
    const key = newKey()
    const guest = connect({ role: 'join', key, code })
    const [ask] = phone.last('asks')!.asks as Array<{ id: string }>
    say(phone, { t: 'answer', id: ask.id, ok: true })
    expect(guest.last('hi')).toMatchObject({ owner: false, air: slide('Первый') })
    put(guest, 'Второй')
    expect(s.last('air')).toMatchObject({ air: slide('Второй') })
    expect(phone.last('sync')).toMatchObject({ air: slide('Второй'), session: { text: 'Второй' } })
    // Вернуться он может уже по своему ключу
    hangUp(guest)
    expect(connect({ role: 'phone', key }).last('hi')).toBeTruthy()
  })

  it('гость не раздаёт доступ и не выгоняет', () => {
    const { phone, code } = paired()
    const guest = connect({ role: 'join', key: newKey(), code })
    const [ask] = phone.last('asks')!.asks as Array<{ id: string }>
    say(phone, { t: 'answer', id: ask.id, ok: true })
    say(guest, { t: 'invite' })
    say(guest, { t: 'end' })
    expect(guest.last('invite')).toBeUndefined()
    expect(phone.closed).toBeNull()
  })

  it('после нескольких отказов просьбы больше не доходят', () => {
    const { phone, code } = paired()
    for (let i = 0; i < MAX_REFUSALS; i++) {
      connect({ role: 'join', key: newKey(), code })
      const [ask] = phone.last('asks')!.asks as Array<{ id: string }>
      say(phone, { t: 'answer', id: ask.id, ok: false })
    }
    expect(connect({ role: 'join', key: newKey(), code }).closed).toBe(CLOSE.badCode)
  })

  it('очередь просьб ограничена', () => {
    const { code } = paired()
    for (let i = 0; i < MAX_ASKING; i++) connect({ role: 'join', key: newKey(), code })
    expect(connect({ role: 'join', key: newKey(), code }).closed).toBe(CLOSE.full)
  })

  it('код с телефона хозяина пускает сразу, один раз и ненадолго', () => {
    const { phone } = paired()
    say(phone, { t: 'invite' })
    const { code } = phone.last('invite') as unknown as { code: string }
    expect(connect({ role: 'join', key: newKey(), code }).last('hi')).toMatchObject({ owner: false })
    expect(connect({ role: 'join', key: newKey(), code }).last('wait')).toBeTruthy()

    say(phone, { t: 'invite' })
    const second = phone.last('invite') as unknown as { code: string }
    clock += INVITE_MS + 1
    expect(connect({ role: 'join', key: newKey(), code: second.code }).closed).toBe(CLOSE.badCode)
  })

  it('хозяин отключает помощника, тот уже не вернётся', () => {
    const { phone } = paired()
    say(phone, { t: 'invite' })
    const { code } = phone.last('invite') as unknown as { code: string }
    const key = newKey()
    const guest = connect({ role: 'join', key, code })
    say(phone, { t: 'kick', id: guest.info!.id })
    expect(guest.closed).toBe(CLOSE.gone)
    expect(connect({ role: 'phone', key }).closed).toBe(CLOSE.gone)
  })

  it('тот же телефон во второй вкладке: первая уступает', () => {
    const { key, phone } = paired()
    const tab = connect({ role: 'phone', key })
    expect(phone.closed).toBe(CLOSE.replaced)
    expect(tab.last('hi')).toMatchObject({ owner: true })
  })
})

describe('цифры к коду', () => {
  it('экран получает их к своему коду, хозяин — к коду помощника', () => {
    const { s, phone, code } = paired()
    expect(shorts).toEqual([code])
    // Ответ опоздал: код уже использован, показывать его незачем
    core.short(code, '482915', clock)
    expect(s.last('short')).toBeUndefined()

    say(phone, { t: 'invite' })
    const invite = phone.last('invite')!.code as string
    core.short(invite, '111222', clock)
    expect(phone.last('short')).toMatchObject({ code: invite, short: '111222' })
    expect(s.last('short')).toBeUndefined()

    say(s, { t: 'code', on: true })
    core.short(codeOf(s), '333444', clock)
    expect(s.last('short')).toMatchObject({ short: '333444' })
    say(s, { t: 'short' })
    expect(shorts.at(-1)).toBe(codeOf(s))
  })
})

describe('скорость', () => {
  it('слайд уходит на экран до записи на диск, подтверждение телефону — после', () => {
    const { s, phone } = paired()
    const order: string[] = []
    const send = (name: string, peer: FakePeer) => {
      const original = peer.send.bind(peer)
      peer.send = (d) => (order.push(`${name}:${JSON.parse(d).t}`), original(d))
    }
    send('экран', s)
    send('телефон', phone)
    const set = data.set.bind(data)
    data.set = (k, v) => (order.push(`диск:${k}`), set(k, v))
    put(phone, 'Стих')
    expect(order).toEqual(['экран:air', 'диск:air', 'телефон:ok'])
  })
})

describe('вид экрана', () => {
  it('телефон знает, почему вид упрощённый, и может попросить полный', () => {
    const { s, phone } = paired()
    say(s, { t: 'mode', mode: 'simple', why: 'slow' })
    expect(phone.last('screen')).toMatchObject({ screen: { mode: 'simple', why: 'slow' } })
    say(phone, { t: 'full' })
    expect(s.last('full')).toBeTruthy()
    say(s, { t: 'mode', mode: 'full' })
    expect((phone.last('screen')!.screen as object)).toEqual({ online: true, mode: 'full' })
  })
})

describe('у экрана', () => {
  it('новый код забирает управление, слайд при этом не гаснет', () => {
    const { s, phone } = paired()
    put(phone, 'Стих')
    say(s, { t: 'code', on: true })
    const code = codeOf(s)
    expect(phone.closed).toBeNull()
    const next = connect({ role: 'join', key: newKey(), code })
    expect(phone.closed).toBe(CLOSE.gone)
    expect(next.last('hi')).toMatchObject({ owner: true, air: slide('Стих') })
  })

  it('помощник сканирует код с экрана — становится хозяином, код исчезает', () => {
    const { s, phone } = paired()
    say(phone, { t: 'invite' })
    const invite = phone.last('invite') as unknown as { code: string }
    const key = newKey()
    connect({ role: 'join', key, code: invite.code })
    say(s, { t: 'code', on: true })
    const again = connect({ role: 'join', key, code: codeOf(s) })
    expect(again.last('hi')).toMatchObject({ owner: true, phones: [{ owner: true }] })
    expect(codeOf(s)).toBeNull()
  })

  it('передумал — код больше не действует', () => {
    const { s, phone } = paired()
    say(s, { t: 'code', on: true })
    const code = codeOf(s)
    say(s, { t: 'code', on: false })
    expect(codeOf(s)).toBeNull()
    expect(connect({ role: 'join', key: newKey(), code }).closed).toBe(CLOSE.badCode)
    expect(phone.closed).toBeNull()
  })
})

describe('конец', () => {
  it('хозяин отключил экран: QR вернулся, старый код и ключи не работают', () => {
    const { s, key, code, phone } = paired()
    put(phone, 'Стих')
    say(phone, { t: 'end' })
    expect(s.last('air')).toMatchObject({ air: null })
    expect(codeOf(s)).not.toBe(code)
    expect(connect({ role: 'phone', key }).closed).toBe(CLOSE.gone)
    expect(connect({ role: 'join', key: newKey(), code }).closed).toBe(CLOSE.badCode)
  })

  it('хозяин ушёл сам: управление переходит помощнику', () => {
    const { phone } = paired()
    say(phone, { t: 'invite' })
    const { code } = phone.last('invite') as unknown as { code: string }
    const guest = connect({ role: 'join', key: newKey(), code })
    say(phone, { t: 'leave' })
    expect(guest.last('phones')).toMatchObject({ owner: true })
  })

  it('срок вышел: комната стёрта, все отключены', () => {
    const { s, phone } = paired()
    core.expire()
    expect([s.closed, phone.closed]).toEqual([CLOSE.noRoom, CLOSE.noRoom])
    expect(data.size).toBe(0)
    expect(core.exists).toBe(false)
  })
})

describe('пульт на компьютере открывает комнату сам', () => {
  it('телефон входит по коду из пульта и видит экран компьютера', () => {
    const host = connect({ role: 'host', key: newKey() })
    expect(host.last('hi')).toMatchObject({ owner: true, screen: { online: true, mode: 'computer' } })
    say(host, { t: 'invite' })
    const { code } = host.last('invite') as unknown as { code: string }
    const phone = connect({ role: 'join', key: newKey(), code })
    expect(phone.last('hi')).toMatchObject({ owner: false, screen: { online: true, mode: 'computer' } })
    hangUp(host)
    expect(phone.last('screen')).toMatchObject({ screen: { online: false } })
  })

  it('компьютер завершил — комнаты больше нет', () => {
    const host = connect({ role: 'host', key: newKey() })
    say(host, { t: 'end' })
    expect(core.exists).toBe(false)
  })
})
