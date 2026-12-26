/** Подставной плеер: ведёт себя как YouTube, но время двигает тест */
import type { DriverEvents, DriverOptions, PlayerDriver } from '../../src/lib/video/player'

export class FakeDriver implements PlayerDriver {
  static created: FakeDriver[] = []
  static get last(): FakeDriver {
    return FakeDriver.created[FakeDriver.created.length - 1]
  }

  log: string[] = []
  at = 0
  length = 0
  name = ''
  code = -1
  destroyed = false

  constructor(
    public options: DriverOptions,
    public events: DriverEvents,
  ) {
    this.at = options.start
    FakeDriver.created.push(this)
  }

  private set(code: number) {
    this.code = code
    this.events.state(code)
  }

  play() {
    this.log.push('play')
  }
  /** YouTube начал показ */
  begin(length = 120) {
    this.length = length
    this.set(3)
    this.set(1)
  }
  pause() {
    this.log.push('pause')
    if (this.code === 1 || this.code === 3) this.set(2)
  }
  seek(to: number) {
    this.log.push(`seek ${to}`)
    this.at = to
  }
  cue(videoId: string, start: number) {
    this.log.push(`cue ${videoId} ${start}`)
    this.at = start
    this.set(5)
  }
  finish() {
    this.at = this.length
    this.set(0)
  }
  setVolume(volume: number) {
    this.log.push(`volume ${volume}`)
  }
  setMuted(muted: boolean) {
    this.log.push(muted ? 'mute' : 'unmute')
  }
  time() {
    return this.at
  }
  duration() {
    return this.length
  }
  title() {
    return this.name
  }
  destroy() {
    this.destroyed = true
  }
}
