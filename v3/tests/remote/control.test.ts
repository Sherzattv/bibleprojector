// @vitest-environment jsdom
// В node-окружении Svelte собирает модули без эффектов, а здесь проверяются они
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { data } from '../../src/lib/data/db.svelte'
import { serviceScreen } from '../../src/lib/projection/service-screen.svelte'
import { projSettings } from '../../src/lib/projection/settings.svelte'
import { currentContent } from '../../src/lib/projector/sync.svelte'
import { RemoteControl } from '../../src/lib/remote/control.svelte'
import { CLOSE, newKey, parseCredentials } from '../../src/lib/remote/protocol'
import { RoomCore, type Peer, type PeerInfo } from '../../src/lib/remote/room-core'
import { commands } from '../../src/lib/show/commands.svelte'
import { setlist } from '../../src/lib/show/setlist.svelte'
import { show } from '../../src/lib/show/show.svelte'
import { videoDeck } from '../../src/lib/video/deck.svelte'
import { FALLBACK_TITLE } from '../../src/lib/video/protocol'

/** Сервер отвечает на 5 с вперёд наших часов */
const SKEW = 5000

/** Комната и сокеты в памяти: настоящие правила, никакой сети */
class World {
  data = new Map<string, unknown>()
  peers: Array<Peer & { open: boolean; got: Array<{ t: string; [k: string]: any }> }> = []
  core = new RoomCore(
    {
      get: (k) => structuredClone(this.data.get(k)),
      put: (k, v) => void this.data.set(k, structuredClone(v)),
      clear: () => this.data.clear(),
    },
    () => this.peers.filter((p) => p.open),
    () => Date.now() + SKEW,
  )
  up = true
  ws: any = null

  attach(protocols: string[], send: (d: string) => void, close: (c: number) => void) {
    let info: PeerInfo | null = null
    const peer = {
      open: true,
      got: [] as any[],
      get info() {
        return info
      },
      setInfo: (i: PeerInfo) => void (info = i),
      send: (d: string) => {
        peer.got.push(JSON.parse(d))
        send(d)
      },
      close: (c: number) => {
        if (!peer.open) return
        peer.open = false
        close(c)
      },
      lastSeen: () => null,
    }
    this.peers.push(peer)
    this.core.connect(peer, parseCredentials(protocols.join(','))!, 'iPhone')
    return peer
  }

  /** WebSocket телефона */
  create = (_url: string, protocols: string[]) => {
    const ws: any = { readyState: 0, close: () => void (ws.readyState = 3) }
    this.ws = ws
    if (!this.up) {
      queueMicrotask(() => ws.onclose?.({ code: 1006 }))
      return ws as WebSocket
    }
    queueMicrotask(() => {
      ws.readyState = 1
      ws.onopen?.()
      const peer = this.attach(
        protocols,
        // Как в жизни: ответ приходит отдельным тактом, а не внутри отправки
        (d) => queueMicrotask(() => ws.onmessage?.({ data: d })),
        (code) => queueMicrotask(() => ws.onclose?.({ code })),
      )
      ws.peer = peer
      ws.send = (d: string) => d !== 'p' && this.core.message(peer, d)
    })
    return ws as WebSocket
  }

  /** Обрыв сети у телефона */
  cut() {
    this.up = false
    this.ws.peer.open = false
    this.core.disconnected(this.ws.peer.info)
    this.ws.readyState = 3
    this.ws.onclose?.({ code: 1006 })
  }
}

const song = (id: number, title: string) => ({
  id,
  title,
  text: '[Куплет 1]\nраз\n\n[Припев]\nдва\n\n[Куплет 2]\nтри',
})

let world: World
let screen: ReturnType<World['attach']>
let control: RemoteControl
const ensure = vi.fn(async () => true)
const screenGot = (t: string) => screen.got.filter((m) => m.t === t).at(-1)
const settle = async () => {
  flushSync()
  await vi.advanceTimersByTimeAsync(200)
  flushSync()
}

function makeControl(key = newKey(), code?: string) {
  const c = new RemoteControl({
    url: 'ws://x',
    credentials: code ? { role: 'join', key, code } : { role: 'phone', key },
    ensure,
    air: () => ({ content: currentContent(), settings: projSettings.snapshot() }),
    create: world.create,
    health: async () => 200,
  })
  c.start()
  return c
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  ensure.mockClear()
  projSettings.reset()
  serviceScreen.resetStore()
  setlist.reset()
  show.restoreAir(null, 0)
  show.blackout = false
  data.songs = [song(1, 'Первая'), song(2, 'Вторая')]
  show.loadNote('старое', 'старое')
  world = new World()
  screen = world.attach(['bp1', `s.${newKey()}`], () => {}, () => {})
  control = makeControl(newKey(), screenGot('room')!.code)
  await settle()
})
afterEach(() => {
  control.stop()
  vi.useRealTimers()
})

describe('пульт в комнате', () => {
  it('вошёл хозяином и отдал экрану своё состояние', () => {
    expect(control.phase).toBe('ready')
    expect(control.owner).toBe(true)
    expect(screenGot('air')!.air.content).toEqual({ kind: 'empty' })
  })

  it('слайд доезжает до экрана, показ подтверждён', async () => {
    commands.openSong(1)
    commands.go()
    await settle()
    expect(screenGot('air')!.air.content).toMatchObject({ kind: 'slide', text: 'раз' })
    expect(control.delivered).toBe(false)
    world.core.message(screen, JSON.stringify({ t: 'seen', rev: screenGot('air')!.rev }))
    await settle()
    expect(control.delivered).toBe(true)
  })

  it('отсчёт едет по часам сервера', async () => {
    serviceScreen.setMinutes(1)
    serviceScreen.start()
    serviceScreen.show('countdown')
    const mine = serviceScreen.endsAt!
    await settle()
    expect(screenGot('air')!.air.content.endsAt).toBe(mine + SKEW)
  })

  it('быстрые изменения сливаются, последнее не теряется', async () => {
    const before = screen.got.length
    for (let i = 0; i < 30; i++) {
      projSettings.setFontScale(1 + i / 100)
      flushSync()
    }
    await settle()
    expect(screen.got.length - before).toBeLessThanOrEqual(3)
    expect(screenGot('air')!.air.settings.fontScale).toBeCloseTo(1.29)
  })
})

describe('обрыв', () => {
  it('сделанное без сети уходит на экран после возвращения', async () => {
    commands.openSong(1)
    commands.go()
    await settle()
    world.cut()
    commands.go()
    await settle()
    expect(control.link).toBe('offline')
    expect(screenGot('air')!.air.content.text).toBe('раз')
    world.up = true
    await vi.advanceTimersByTimeAsync(15_000)
    await settle()
    expect(control.link).toBe('online')
    expect(screenGot('air')!.air.content.text).toBe('два')
  })

  it('без своих действий принимает то, что сделал другой пульт', async () => {
    commands.openSong(1)
    commands.go()
    await settle()
    const put = structuredClone(world.data.get('air')) as any
    world.cut()
    await settle()
    // Помощник тем временем показал второй слайд другой песни
    put.session.open = { source: { kind: 'song', id: 2 }, label: 'Вторая', preview: 2, fresh: false }
    put.session.air = {
      kind: 'song',
      source: { kind: 'song', id: 2 },
      index: 1,
      slide: { label: 'Припев', text: 'два', reference: 'Вторая · Припев' },
    }
    world.core = new RoomCore(
      { get: (k) => (k === 'air' ? put : world.data.get(k)), put: () => {}, clear: () => {} },
      () => world.peers.filter((p) => p.open),
      () => Date.now() + SKEW,
    )
    world.up = true
    const sentBefore = screen.got.length
    await vi.advanceTimersByTimeAsync(15_000)
    await settle()
    expect(show.title).toBe('Вторая')
    expect(show.liveIdx).toBe(1)
    expect(show.previewIdx).toBe(2)
    // Принятое не отправляется обратно эхом
    expect(screen.got.slice(sentBefore).filter((m) => m.t === 'air')).toEqual([])
  })
})

describe('другой пульт того же экрана', () => {
  const from = (patch: object) => {
    const air = structuredClone(world.data.get('air')) as any
    const session = { ...air.session, ...patch }
    world.ws.onmessage({
      data: JSON.stringify({ t: 'sync', rev: air.rev + 1, air: air.air, session }),
    })
  }

  it('порядок, чёрный экран и открытая песня повторяются здесь', async () => {
    from({
      blackout: true,
      setlist: [{ kind: 'song', id: 2, title: 'Вторая' }, { kind: 'мусор' }],
      current: 0,
      open: { source: { kind: 'song', id: 2 }, label: 'Вторая', preview: 1, fresh: true },
    })
    await settle()
    expect(show.blackout).toBe(true)
    expect(setlist.items).toEqual([{ kind: 'song', id: 2, title: 'Вторая' }])
    expect([show.title, show.previewIdx, show.awaitingFirstGo]).toEqual(['Вторая', 1, true])
    expect(ensure).toHaveBeenCalledOnce()
  })

  it('пока грузился чужой элемент, оператор открыл своё — остаётся своё', async () => {
    let ready!: (ok: boolean) => void
    ensure.mockImplementationOnce(() => new Promise<boolean>((r) => (ready = r)))
    from({ open: { source: { kind: 'song', id: 2 }, label: 'Вторая', preview: 0, fresh: true } })
    commands.openSong(1)
    flushSync()
    ready(true)
    await settle()
    expect(show.title).toBe('Первая')
  })
})

describe('ролик YouTube и комната', () => {
  const CLIP = { videoId: 'aaaaaaaaaaa', start: 0, title: 'Свидетельство' }
  const puts = () => screen.got.filter((m) => m.t === 'air').length
  const saved = () => structuredClone(world.data.get('air')) as any
  const sync = (session: object) => {
    const air = saved()
    world.ws.onmessage({
      data: JSON.stringify({ t: 'sync', rev: air.rev + 1, air: air.air, session: { ...air.session, ...session } }),
    })
  }
  const status = (phase: 'playing' | 'buffering', time: number) =>
    videoDeck.acceptScreen(
      { session: videoDeck.screen.plan!.session, phase, time, duration: 60, asked: true, error: null, title: '' },
      false,
    )
  const verse = {
    open: { source: { kind: 'song', id: 2 }, label: 'Вторая', preview: 1, fresh: false },
    air: {
      kind: 'song',
      source: { kind: 'song', id: 2 },
      index: 0,
      slide: { label: 'Куплет 1', text: 'раз', reference: 'Вторая' },
    },
  }

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('нет сети'))))
    videoDeck.reset()
    commands.openVideo(CLIP, 'video')
    commands.go()
    status('playing', 1)
    await settle()
  })
  afterEach(() => {
    videoDeck.reset()
    vi.unstubAllGlobals()
  })

  it('телефон показал слайд — компьютер докладывает, что ролик ушёл, один раз', async () => {
    expect(saved().session.video).toMatchObject({ air: 'shown', player: { videoId: CLIP.videoId } })
    const before = puts()
    sync(verse)
    await settle()
    expect(videoDeck.onAir).toBe(false)
    expect(saved().session.video).toMatchObject({ air: null, player: null })
    expect(saved().session.open.source).toEqual({ kind: 'song', id: 2 })
    await settle()
    expect(puts() - before).toBe(1)
  })

  it('идущий ролик комнату не тревожит, телефон принятое обратно не шлёт', async () => {
    const before = puts()
    for (let i = 2; i < 20; i++) {
      await vi.advanceTimersByTimeAsync(1000)
      status('playing', i)
      flushSync()
    }
    expect(puts() - before).toBeLessThanOrEqual(1)
    const { video } = saved().session
    videoDeck.viewer = videoDeck.atComputer = true
    await settle()
    const mine = puts()
    sync({ blackout: true, video })
    await settle()
    expect(show.blackout).toBe(true)
    expect(videoDeck.remotePlayer).toMatchObject({ phase: 'playing' })
    expect(puts()).toBe(mine)
  })

  it('пока открывается присланное, доклад плеера не возвращает в комнату прежний пункт', async () => {
    let ready!: (ok: boolean) => void
    ensure.mockImplementationOnce(() => new Promise<boolean>((r) => (ready = r)))
    const before = puts()
    sync({ open: verse.open })
    await settle()
    status('buffering', 5)
    await settle()
    expect(puts()).toBe(before)
    ready(true)
    await settle()
    expect(show.title).toBe('Вторая')
    expect(saved().session).toMatchObject({
      open: { source: { kind: 'song', id: 2 } },
      video: { player: { phase: 'buffering' } },
    })
  })
})

describe('телефон и компьютер одновременно', () => {
  const CLIP = { videoId: 'aaaaaaaaaaa', start: 0, title: 'Свидетельство' }
  const saved = () => structuredClone(world.data.get('air')) as any
  const sync = (session: object) => {
    const air = saved()
    world.ws.onmessage({
      data: JSON.stringify({ t: 'sync', rev: air.rev + 1, air: air.air, session: { ...air.session, ...session } }),
    })
  }
  const status = (phase: 'playing' | 'buffering', time: number) =>
    videoDeck.acceptScreen(
      { session: videoDeck.screen.plan!.session, phase, time, duration: 60, asked: true, error: null, title: '' },
      false,
    )
  let n = 0
  const ask = (command: object, target: object | null = { videoId: CLIP.videoId, role: 'screen' }) => ({
    ...saved().session.video,
    asks: [{ id: `ask${++n}`, at: Date.now() + SKEW, target, command }],
  })

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('нет сети'))))
    videoDeck.reset()
    commands.openVideo(CLIP, 'video')
    commands.go()
    status('playing', 1)
    await settle()
  })
  afterEach(() => {
    videoDeck.reset()
    vi.unstubAllGlobals()
  })

  it('доклад плеера разминулся с нажатием на телефоне — побеждает нажатие', async () => {
    const open = { source: { kind: 'song', id: 2 }, label: 'Вторая', preview: 1, fresh: true }
    status('buffering', 5)
    flushSync()
    // Подтверждение доклада ещё не пришло
    sync({ open })
    await settle()
    expect(show.title).toBe('Вторая')
    expect(saved().session.open.source).toEqual({ kind: 'song', id: 2 })
    expect(saved().session.video.player.phase).toBe('buffering')
  })

  it('оператор в этот миг сделал своё: оно остаётся, но пауза с телефона не теряется', async () => {
    const video = ask({ type: 'pause' })
    commands.openSong(1)
    flushSync()
    sync({ video })
    await settle()
    expect(show.title).toBe('Первая')
    expect(videoDeck.airVideo).toBe('paused')
  })

  it('два телефона подряд: просьба первого не пропадает, пока грузится присланное', async () => {
    let ready!: (ok: boolean) => void
    ensure.mockImplementationOnce(() => new Promise<boolean>((r) => (ready = r)))
    const video = ask({ type: 'pause' })
    sync({ open: { source: { kind: 'song', id: 2 }, label: 'Вторая', preview: 0, fresh: true }, video })
    sync({ blackout: true })
    ready(true)
    await settle()
    expect(show.blackout).toBe(true)
    expect(videoDeck.airVideo).toBe('paused')
  })

  it('просьба о ролике, который уже сменился, ни на что не влияет', async () => {
    const wrong = (video: any) => ({ ...video, player: { ...video.player, phase: 'paused' } })
    const others = [
      { videoId: 'bbbbbbbbbbb', role: 'screen' },
      // Тот же ролик, но телефон видел его музыкой в пульте
      { videoId: CLIP.videoId, role: 'desk' },
      // Вкладка телефона прежней версии: о чём просьба, неизвестно
      null,
    ]
    for (const target of others) {
      for (const command of [{ type: 'pause' }, { type: 'toggle' }, { type: 'skip', by: 10 }, { type: 'stop' }]) {
        sync({ video: wrong(ask(command, target)) })
        await settle()
        expect(videoDeck.airVideo).toBe('shown')
        expect(videoDeck.screen.plan!.seek).toBeNull()
        // Телефон уже нарисовал у себя паузу — доклад возвращает ему правду
        expect(saved().session.video).toMatchObject({ asks: [], player: { phase: 'playing' } })
      }
    }
    // Громкость общая — ей всё равно, какой ролик
    sync({ video: ask({ type: 'volume', value: 25 }, null) })
    await settle()
    expect(videoDeck.volume).toBe(25)
    sync({ video: ask({ type: 'stop' }) })
    await settle()
    expect(videoDeck.onAir).toBe(false)
  })

  it('«Показать», когда на компьютере уже открыли другой ролик: отказ, в зале прежнее', async () => {
    const other = { videoId: 'bbbbbbbbbbb', start: 0, title: 'Другой' }
    commands.player({ type: 'stop' })
    commands.openVideo(other, 'video')
    await settle()
    for (const target of [{ videoId: CLIP.videoId, role: 'screen' }, { videoId: other.videoId, role: 'desk' }]) {
      sync({ video: ask({ type: 'show' }, target) })
      await settle()
      expect(videoDeck.onAir).toBe(false)
      expect(saved().session.video.reply.text).toMatch(/уже открыто другое/)
    }
    sync({ video: ask({ type: 'show' }, { videoId: other.videoId, role: 'screen' }) })
    await settle()
    expect(videoDeck.screen.ref).toEqual(other)
    expect(videoDeck.onAir).toBe(true)
  })

  it('телефон прислал пункт без названия, а здесь оно известно — в комнату уходит настоящее', async () => {
    // Как подключает пульт на компьютере (video/wire)
    videoDeck.onTitle = (id, title) => {
      show.renameVideo(id, title)
      setlist.renameVideo(id, title)
    }
    videoDeck.lookup = { videoId: CLIP.videoId, result: 'found', title: CLIP.title, author: '' }
    const bare = { ...CLIP, title: FALLBACK_TITLE, kind: 'video', mode: 'video' }
    sync({
      setlist: [bare],
      open: { source: bare, label: FALLBACK_TITLE, preview: 0, fresh: true },
    })
    await settle()
    expect(show.title).toBe(CLIP.title)
    expect(saved().session.open.source.title).toBe(CLIP.title)
    expect(saved().session.setlist[0].title).toBe(CLIP.title)
    videoDeck.onTitle = null
  })
})

describe('отказы', () => {
  it('старый код: понятная причина и никаких повторов', async () => {
      control.stop()
    control = makeControl(newKey(), 'AAAAAAAA')
    await settle()
    expect([control.phase, control.refused]).toEqual(['closed', CLOSE.badCode])
  })

  it('хозяин отключил экран — пульт закрыт, экран ждёт нового кода', async () => {
    control.disconnect()
    await settle()
    expect(control.phase).toBe('closed')
    expect(screenGot('code')).toMatchObject({ paired: false })
  })
})
