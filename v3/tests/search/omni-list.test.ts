import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  buildOptions,
  createDeferredClose,
  nextIndex,
  optionIndex,
  pickActionAt,
  youtubeOptions,
  type OmniOption,
} from '../../src/lib/search/omni-list'

describe('buildOptions — плоский список опций выпадашки', () => {
  it('порядок: ссылка, потом стихи, потом песни', () => {
    expect(buildOptions(true, 2, 1)).toEqual([
      { kind: 'ref' },
      { kind: 'verse', index: 0 },
      { kind: 'verse', index: 1 },
      { kind: 'song', index: 0 },
    ])
  })

  it('без ссылки список начинается со стихов', () => {
    expect(buildOptions(false, 1, 2)).toEqual([
      { kind: 'verse', index: 0 },
      { kind: 'song', index: 0 },
      { kind: 'song', index: 1 },
    ])
  })

  it('песни с подходящим названием стоят выше стихов, ссылка — всегда первая', () => {
    expect(buildOptions(true, 1, 3, 2)).toEqual([
      { kind: 'ref' },
      { kind: 'song', index: 0 },
      { kind: 'song', index: 1 },
      { kind: 'verse', index: 0 },
      { kind: 'song', index: 2 },
    ])
  })

  it('optionIndex находит место опции в этом же порядке', () => {
    const options = buildOptions(false, 2, 3, 1)
    expect(optionIndex(options, 'song', 0)).toBe(0)
    expect(optionIndex(options, 'verse', 1)).toBe(2)
    expect(optionIndex(options, 'song', 1)).toBe(3)
    expect(optionIndex(options, 'ref')).toBe(-1)
  })

  it('Enter открывает первую песню по названию, Ctrl+Enter в эфир её не шлёт', () => {
    const options = buildOptions(false, 8, 3, 2)
    expect(pickActionAt(options, -1, false)).toEqual({ type: 'song', index: 0 })
    expect(pickActionAt(options, -1, true)).toEqual({ type: 'song', index: 0 })
  })

  it('только ссылка — единственная опция', () => {
    expect(buildOptions(true, 0, 0)).toEqual([{ kind: 'ref' }])
  })

  it('пустые результаты → пустой список', () => {
    expect(buildOptions(false, 0, 0)).toEqual([])
  })
})

describe('nextIndex — циклическая навигация стрелками', () => {
  it('шаг вниз двигает на следующую опцию', () => {
    expect(nextIndex(4, 0, 1)).toBe(1)
  })

  it('вниз с последней опции — по кругу на первую', () => {
    expect(nextIndex(4, 3, 1)).toBe(0)
  })

  it('вверх с первой опции — по кругу на последнюю', () => {
    expect(nextIndex(4, 0, -1)).toBe(3)
  })

  it('ничего не выбрано (current -1): вниз выбирает первую', () => {
    expect(nextIndex(4, -1, 1)).toBe(0)
  })

  it('ничего не выбрано (current -1): вверх выбирает последнюю', () => {
    expect(nextIndex(4, -1, -1)).toBe(3)
  })

  it('пустой список → всегда -1', () => {
    expect(nextIndex(0, -1, 1)).toBe(-1)
    expect(nextIndex(0, -1, -1)).toBe(-1)
    expect(nextIndex(0, 0, 1)).toBe(-1)
  })
})

describe('pickActionAt — действие Enter для активной опции', () => {
  const full: OmniOption[] = [
    { kind: 'ref' },
    { kind: 'verse', index: 0 },
    { kind: 'verse', index: 1 },
    { kind: 'song', index: 0 },
  ]

  it('активна ссылка, без модификатора — превью', () => {
    expect(pickActionAt(full, 0, false)).toEqual({ type: 'ref', live: false })
  })

  it('активна ссылка + Ctrl/Cmd — сразу в эфир', () => {
    expect(pickActionAt(full, 0, true)).toEqual({ type: 'ref', live: true })
  })

  it('активен стих — открывает именно его по индексу', () => {
    expect(pickActionAt(full, 2, false)).toEqual({ type: 'verse', index: 1 })
  })

  it('активна песня — открывает её по индексу', () => {
    expect(pickActionAt(full, 3, false)).toEqual({ type: 'song', index: 0 })
  })

  it('fuzzy-стих НИКОГДА не уходит в эфир, даже с модификатором', () => {
    expect(pickActionAt(full, 1, true)).toEqual({ type: 'verse', index: 0 })
  })

  it('песня с модификатором — тоже без эфира, просто песня', () => {
    expect(pickActionAt(full, 3, true)).toEqual({ type: 'song', index: 0 })
  })

  it('ничего не выбрано (-1) → действие для первой опции по приоритету', () => {
    expect(pickActionAt(full, -1, false)).toEqual({ type: 'ref', live: false })
    const noRef: OmniOption[] = [{ kind: 'verse', index: 0 }, { kind: 'song', index: 0 }]
    expect(pickActionAt(noRef, -1, false)).toEqual({ type: 'verse', index: 0 })
  })

  it('индекс вне границ → тоже первая опция', () => {
    expect(pickActionAt(full, 99, false)).toEqual({ type: 'ref', live: false })
  })

  it('пустой список → null', () => {
    expect(pickActionAt([], -1, false)).toBeNull()
    expect(pickActionAt([], -1, true)).toBeNull()
  })
})

describe('createDeferredClose — закрытие выпадашки по blur', () => {
  let closed: number
  let deferred: ReturnType<typeof createDeferredClose>

  beforeEach(() => {
    vi.useFakeTimers()
    closed = 0
    deferred = createDeferredClose(() => closed++, 150)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('blur закрывает не сразу, а через задержку — клик по опции успевает', () => {
    deferred.onBlur()
    vi.advanceTimersByTime(149)
    expect(closed).toBe(0)

    vi.advanceTimersByTime(1)
    expect(closed).toBe(1)
  })

  it('РЕГРЕССИЯ: фокус вернулся до срабатывания — выпадашка не закрывается', () => {
    // Оператор кликнул мимо поля (blur), тут же вернулся в поиск
    // и набрал следующий запрос. Хвост от прошлого blur не должен
    // схлопнуть список уже под новые результаты.
    deferred.onBlur()
    vi.advanceTimersByTime(20)
    deferred.onFocus()

    vi.runAllTimers()
    expect(closed).toBe(0)
  })

  it('повторный blur перезапускает задержку, закрытие всё равно одно', () => {
    deferred.onBlur()
    vi.advanceTimersByTime(100)
    deferred.onBlur()
    vi.advanceTimersByTime(100)
    expect(closed).toBe(0)

    vi.runAllTimers()
    expect(closed).toBe(1)
  })

  it('cancel снимает отложенное закрытие', () => {
    deferred.onBlur()
    deferred.cancel()
    vi.runAllTimers()
    expect(closed).toBe(0)
  })

  it('onFocus и cancel без отложенного закрытия безвредны', () => {
    deferred.onFocus()
    deferred.cancel()
    vi.runAllTimers()
    expect(closed).toBe(0)
  })

  it('после закрытия следующий blur снова закрывает', () => {
    deferred.onBlur()
    vi.runAllTimers()
    expect(closed).toBe(1)

    deferred.onBlur()
    vi.runAllTimers()
    expect(closed).toBe(2)
  })
})

describe('ссылка YouTube', () => {
  it('Enter — видео в превью, Ctrl+Enter — сразу в эфир, стрелка — музыка', () => {
    const options = youtubeOptions()
    expect(pickActionAt(options, -1, false)).toEqual({ type: 'youtube', index: 0, live: false })
    expect(pickActionAt(options, -1, true)).toEqual({ type: 'youtube', index: 0, live: true })
    expect(pickActionAt(options, 1, false)).toEqual({ type: 'youtube', index: 1, live: false })
  })
})
