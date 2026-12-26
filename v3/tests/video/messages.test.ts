import { describe, expect, it } from 'vitest'
import {
  isFatalError,
  phaseText,
  playerErrorText,
  screenDirection,
  videoChecks,
  type CheckInput,
  type PhaseContext,
} from '../../src/lib/video/messages'

const input = (patch: Partial<CheckInput> = {}): CheckInput => ({
  mode: 'video',
  online: true,
  connected: true,
  sound: true,
  presentation: false,
  probe: { phase: 'ready', error: null },
  lookup: 'found',
  ...patch,
})
const levels = (i: CheckInput) => videoChecks(i).map((c) => c.level)

describe('ошибки YouTube понятны без кодов', () => {
  it('каждая говорит, что делать', () => {
    expect(playerErrorText(100)).toMatch(/удалён или закрыт/)
    expect(playerErrorText(101)).toBe(playerErrorText(150))
    expect(playerErrorText(150)).toMatch(/другого канала/)
    expect(playerErrorText(150, 'found')).toMatch(/только на самом YouTube/)
    // Настоящий YouTube отвечает 150 и на удалённый ролик
    expect(playerErrorText(150, 'missing')).toBe(playerErrorText(100))
    expect(playerErrorText(153)).toMatch(/адрес/)
    expect(playerErrorText(-1)).toMatch(/интернет/)
    expect(playerErrorText(777)).toMatch(/777/)
  })
  it('повторять бесполезно только там, где это правда', () => {
    for (const code of [2, 100, 101, 150, 153]) expect(isFatalError(code)).toBe(true)
    for (const code of [5, -1, -2, null]) expect(isFatalError(code)).toBe(false)
  })
})

describe('проверка до GO', () => {
  it('всё готово', () => {
    expect(levels(input())).toEqual(['ok', 'ok', 'ok', 'info'])
  })
  it('без интернета предупреждает и говорит, что остальное работает', () => {
    expect(videoChecks(input({ online: false }))[0]).toMatchObject({
      level: 'bad',
      text: expect.stringMatching(/Нет интернета.*как обычно/),
    })
  })
  it('ошибка плеера видна сразу; временную можно повторить', () => {
    expect(videoChecks(input({ probe: { phase: 'error', error: 150 } }))[0]).toEqual({
      level: 'bad',
      text: playerErrorText(150, 'found'),
    })
    expect(videoChecks(input({ probe: { phase: 'error', error: -1 } }))[0].action).toBe('retry')
  })
  it('экран не открыт — предлагает открыть, про звук не говорит', () => {
    const checks = videoChecks(input({ connected: false, sound: null }))
    expect(checks.at(-1)).toMatchObject({ level: 'bad', action: 'open-screen' })
  })
  it('звук на экране ещё не разрешён — предлагает разрешить', () => {
    expect(videoChecks(input({ sound: false }))).toContainEqual(
      expect.objectContaining({ level: 'warn', action: 'allow-sound' }),
    )
  })
  it('экран из диалога Chrome: честно про вход и Premium', () => {
    expect(videoChecks(input({ presentation: true })).at(-1)?.text).toMatch(/Premium там не действуют/)
    expect(videoChecks(input()).at(-1)?.text).toMatch(/подпиской Premium/)
  })
  it('музыке экран не нужен', () => {
    expect(levels(input({ mode: 'music', connected: false, sound: null }))).toEqual(['ok', 'info'])
  })
})

describe('подпись состояния', () => {
  const ctx = (patch: Partial<PhaseContext>): PhaseContext => ({
    mode: 'video',
    phase: 'playing',
    forMs: 0,
    blackout: false,
    covered: false,
    connected: true,
    online: true,
    direction: null,
    ...patch,
  })
  it('запуск, потом подсказка про рекламу и где искать кнопку', () => {
    expect(phaseText(ctx({ phase: 'starting' }))).toBe('запускаю…')
    expect(phaseText(ctx({ phase: 'starting', forMs: 4000, direction: 'справа' }))).toMatch(
      /Пропустить.*экране проектора \(он справа\)/,
    )
    expect(phaseText(ctx({ mode: 'music', phase: 'starting', forMs: 4000 }))).toMatch(/в самом плеере/)
  })
  it('говорит, что видит зал', () => {
    expect(phaseText(ctx({ phase: 'paused' }))).toMatch(/зал видит фон/)
    expect(phaseText(ctx({ phase: 'ended' }))).toMatch(/зал видит фон/)
    expect(phaseText(ctx({ blackout: true }))).toMatch(/чёрный экран/)
    expect(phaseText(ctx({ mode: 'music', blackout: true }))).toMatch(/играет/)
  })
  it('обрыв сети не путает с рекламой', () => {
    expect(phaseText(ctx({ phase: 'buffering', online: false, forMs: 9000 }))).toMatch(/нет интернета/)
  })
})

describe('где экран проектора', () => {
  const desk = { left: 0, top: 0, width: 1920, height: 1080 }
  it('по координатам мониторов', () => {
    expect(screenDirection(desk, { ...desk, left: 1920 })).toBe('справа')
    expect(screenDirection(desk, { ...desk, left: -1920 })).toBe('слева')
    expect(screenDirection(desk, { ...desk, top: -1080 })).toBe('сверху')
    expect(screenDirection(desk, { ...desk, top: 1080 })).toBe('снизу')
    expect(screenDirection(desk, desk)).toBeNull()
    expect(screenDirection(null, desk)).toBeNull()
  })
})
