import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { READY_TIMEOUT_MS, VideoPlayer } from '../../src/lib/video/player'
import {
  applyPlayerCommand,
  createPlan,
  type PlayerCommand,
  type PlayerStatus,
  type VideoPlan,
} from '../../src/lib/video/protocol'
import { FakeDriver } from './fake-driver'

const ID = 'M7lc1UVf-VE'
const OTHER = 'aaaaaaaaaaa'

let events: string[]
let status: PlayerStatus
let sound: boolean
let player: VideoPlayer
let plan: VideoPlan

function setup(start = 0) {
  events = []
  sound = true
  player = new VideoPlayer({
    host: {} as HTMLElement,
    createDriver: (_host, options, ev) => new FakeDriver(options, ev),
    onStatus: (s) => (status = s),
    onShown: (shown) => events.push(shown ? 'shown' : 'hidden'),
    canSound: () => sound,
  })
  plan = createPlan('s1', { videoId: ID, start }, { volume: 80, muted: false })
}

/** Как пульт: команда меняет план, экран показывает ролик, только пока он играет */
function send(command: Exclude<PlayerCommand, { type: 'stop' }>, visible?: boolean) {
  plan = applyPlayerCommand(plan, command, status)
  player.update(plan, visible ?? plan.play)
}

/** Ролик идёт: время движется вместе с часами */
function run(ms: number) {
  for (let t = 0; t < ms; t += 250) {
    FakeDriver.last.at += 0.25
    vi.advanceTimersByTime(250)
  }
}

function startPlaying() {
  player.update(plan, false)
  FakeDriver.last.events.ready()
  send({ type: 'play' })
  FakeDriver.last.begin()
  run(500)
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeDriver.created = []
  setup()
})
afterEach(() => {
  player.destroy()
  vi.useRealTimers()
})

describe('запуск', () => {
  it('готовится заранее и не играет, пока не попросят', () => {
    player.update(plan, false)
    expect(status.phase).toBe('loading')
    FakeDriver.last.events.ready()
    expect(status.phase).toBe('ready')
    expect(FakeDriver.last.log).toEqual(['volume 80', 'unmute'])
    expect(events).toEqual([])
  })

  it('сначала показывает плеер, потом просит играть', () => {
    player.update(plan, false)
    FakeDriver.last.events.ready()
    const order: string[] = []
    events.push = (...e: string[]) => order.push(...e)
    const play = FakeDriver.last.play.bind(FakeDriver.last)
    FakeDriver.last.play = () => {
      order.push('play')
      play()
    }
    send({ type: 'play' })
    expect(order).toEqual(['shown', 'play'])
    expect(status.phase).toBe('starting')
  })

  it('GO до загрузки плеера: ролик пойдёт, как только плеер ответит', () => {
    player.update(plan, false)
    send({ type: 'play' })
    expect(status.phase).toBe('loading')
    expect(events).toEqual([])
    FakeDriver.last.events.ready()
    expect(FakeDriver.last.log).toContain('play')
  })

  it('пока идёт реклама, время стоит — фаза «starting», а не «playing»', () => {
    player.update(plan, false)
    FakeDriver.last.events.ready()
    send({ type: 'play' })
    FakeDriver.last.begin()
    vi.advanceTimersByTime(5000)
    expect(status.phase).toBe('starting')
    run(500)
    expect(status).toMatchObject({ phase: 'playing', duration: 120 })
  })

  it('начинает с нужной секунды и докладывает время', () => {
    setup(90)
    startPlaying()
    expect(FakeDriver.last.options.start).toBe(90)
    expect(status.time).toBeCloseTo(90.5, 1)
  })
})

describe('пауза, перемотка, громкость', () => {
  it('на паузе плеер уходит с экрана и возвращается на то же место', () => {
    startPlaying()
    send({ type: 'pause' })
    expect(FakeDriver.last.log.at(-1)).toBe('pause')
    expect(status.phase).toBe('paused')
    expect(events).toEqual(['shown', 'hidden'])
    send({ type: 'play' })
    expect(events).toEqual(['shown', 'hidden', 'shown'])
    expect(FakeDriver.created).toHaveLength(1)
    expect(FakeDriver.last.log.filter((l) => l.startsWith('seek'))).toEqual([])
  })

  it('экран закрыли (blackout, заставка) — пауза, открыли — играет дальше', () => {
    startPlaying()
    player.update(plan, false)
    expect(status.phase).toBe('paused')
    expect(events.at(-1)).toBe('hidden')
    player.update(plan, true)
    expect(events.at(-1)).toBe('shown')
    expect(FakeDriver.last.log.at(-1)).toBe('play')
  })

  it('перемотка на ходу и на паузе не запускает и не останавливает', () => {
    startPlaying()
    send({ type: 'seek', to: 60 })
    expect(FakeDriver.last.log.at(-1)).toBe('seek 60')
    expect(status.time).toBe(60)
    send({ type: 'pause' })
    send({ type: 'skip', by: 10 })
    expect(FakeDriver.last.log.at(-1)).toBe('seek 70')
    expect(status).toMatchObject({ phase: 'paused', time: 70 })
  })

  it('перемотка до запуска ставит ролик заново, а не запускает его скрытым', () => {
    player.update(plan, false)
    FakeDriver.last.events.ready()
    send({ type: 'seek', to: 30 })
    expect(FakeDriver.last.log.at(-1)).toBe(`cue ${ID} 30`)
    expect(FakeDriver.last.log).not.toContain('play')
    expect(status).toMatchObject({ phase: 'ready', time: 30 })
  })

  it('громкость и «без звука» доходят до плеера', () => {
    startPlaying()
    send({ type: 'volume', value: 35 })
    send({ type: 'mute', on: true })
    expect(FakeDriver.last.log.slice(-4)).toEqual(['volume 35', 'unmute', 'volume 35', 'mute'])
  })

  it('паузу нажали на самом плеере: докладывает и убирает его с экрана', () => {
    startPlaying()
    FakeDriver.last.events.state(2)
    vi.advanceTimersByTime(250)
    expect(status.phase).toBe('playing')
    vi.advanceTimersByTime(750)
    expect(status.phase).toBe('paused')
    expect(events.at(-1)).toBe('hidden')
  })

  it('короткая пауза во время перемотки — не пауза', () => {
    startPlaying()
    FakeDriver.last.events.state(2)
    FakeDriver.last.events.state(3)
    FakeDriver.last.events.state(1)
    run(2000)
    expect(status.phase).toBe('playing')
  })

  it('скрытый плеер играть не может, даже если попросили мимо пульта', () => {
    startPlaying()
    send({ type: 'pause' })
    FakeDriver.last.log = []
    FakeDriver.last.events.state(1)
    expect(FakeDriver.last.log).toEqual(['pause'])
    expect(status.phase).toBe('paused')
  })

  it('в пульте плеер виден всегда: нажатие на него самого — это «играть»', () => {
    player.update(plan, true)
    FakeDriver.last.events.ready()
    expect(status.phase).toBe('ready')
    FakeDriver.last.begin()
    run(250)
    expect(status.phase).toBe('playing')
  })

  it('пропал интернет: ролик шёл и встал', () => {
    startPlaying()
    FakeDriver.last.events.state(3)
    vi.advanceTimersByTime(2000)
    expect(status.phase).toBe('buffering')
    FakeDriver.last.events.state(1)
    run(250)
    expect(status.phase).toBe('playing')
  })
})

describe('конец ролика', () => {
  it('плеер уходит с экрана сразу: рекомендаций зал не видит', () => {
    startPlaying()
    FakeDriver.last.finish()
    expect(status.phase).toBe('ended')
    expect(events.at(-1)).toBe('hidden')
  })

  it('«играть» после конца начинает сначала в том же плеере', () => {
    startPlaying()
    FakeDriver.last.finish()
    send({ type: 'play' })
    expect(FakeDriver.last.log.slice(-2)).toEqual([`cue ${ID} 0`, 'play'])
    expect(events.at(-1)).toBe('shown')
    expect(status.phase).toBe('starting')
  })
})

describe('ошибки', () => {
  it.each([100, 101, 150, 153])('ошибка %i до GO: не играет и не показывает', (code) => {
    player.update(plan, false)
    FakeDriver.last.events.ready()
    FakeDriver.last.events.error(code)
    expect(status).toMatchObject({ phase: 'error', error: code })
    send({ type: 'play' })
    expect(FakeDriver.last.log).not.toContain('play')
    expect(events).toEqual([])
  })

  it('ошибка во время показа убирает плеер', () => {
    startPlaying()
    FakeDriver.last.events.error(5)
    expect(status.phase).toBe('error')
    expect(events.at(-1)).toBe('hidden')
  })

  it('плеер молчит — через 20 секунд говорим об этом', () => {
    player.update(plan, false)
    vi.advanceTimersByTime(READY_TIMEOUT_MS + 500)
    expect(status).toMatchObject({ phase: 'error', error: -2 })
  })

  it('новая сессия после ошибки создаёт плеер заново', () => {
    player.update(plan, false)
    FakeDriver.last.events.error(-1)
    player.update({ ...plan, session: 's2' }, false)
    expect(FakeDriver.created).toHaveLength(2)
    expect(FakeDriver.created[0].destroyed).toBe(true)
    FakeDriver.last.events.ready()
    expect(status).toMatchObject({ session: 's2', phase: 'ready', error: null })
  })
})

describe('звук заблокирован браузером', () => {
  it('известно заранее: залу ничего не показываем, после нажатия — играет', () => {
    sound = false
    player.update(plan, false)
    FakeDriver.last.events.ready()
    send({ type: 'play' })
    expect(status.phase).toBe('blocked')
    expect(events).toEqual([])
    expect(FakeDriver.last.log).not.toContain('play')
    sound = true
    player.retryBlocked()
    expect(FakeDriver.last.log.at(-1)).toBe('play')
    expect(events).toEqual(['shown'])
  })

  it('без звука запускается и без нажатия', () => {
    sound = false
    player.update(plan, false)
    FakeDriver.last.events.ready()
    send({ type: 'play' })
    send({ type: 'mute', on: true })
    expect(FakeDriver.last.log.slice(-2)).toEqual(['mute', 'play'])
    expect(status.phase).toBe('starting')
  })

  it('шёл без звука, звук включили без разрешения — встаёт, а не играет спрятанным', () => {
    sound = false
    player.update(plan, false)
    FakeDriver.last.events.ready()
    send({ type: 'mute', on: true })
    send({ type: 'play' })
    FakeDriver.last.begin()
    run(500)
    send({ type: 'mute', on: false })
    expect(status.phase).toBe('blocked')
    expect(FakeDriver.last.log.at(-1)).toBe('pause')
    expect(events.at(-1)).toBe('hidden')
  })

  it('YouTube сам сообщил о блокировке', () => {
    player.update(plan, false)
    FakeDriver.last.events.ready()
    send({ type: 'play' })
    FakeDriver.last.events.blocked()
    expect(status.phase).toBe('blocked')
    expect(events).toEqual(['shown', 'hidden'])
  })
})

describe('смена ролика', () => {
  it('живой плеер берёт следующий ролик без пересоздания', () => {
    startPlaying()
    plan = createPlan('s2', { videoId: OTHER, start: 5 }, { volume: 80, muted: false })
    player.update({ ...plan, play: true }, true)
    expect(FakeDriver.created).toHaveLength(1)
    expect(FakeDriver.last.log).toContain(`cue ${OTHER} 5`)
    expect(FakeDriver.last.log.at(-1)).toMatch(/volume|mute/)
    expect(status).toMatchObject({ session: 's2' })
  })

  it('ролик убрали — плеера на странице не остаётся', () => {
    startPlaying()
    player.update(null, false)
    expect(FakeDriver.last.destroyed).toBe(true)
    expect(events.at(-1)).toBe('hidden')
  })
})
