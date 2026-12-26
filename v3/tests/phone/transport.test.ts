import { describe, expect, it } from 'vitest'
import {
  afterChorus,
  findChorus,
  firstLine,
  mainAction,
  type TransportState,
} from '../../src/phone/transport'

const state = (patch: Partial<TransportState> = {}): TransportState => ({
  slides: 4,
  preview: 1,
  live: 0,
  blackout: false,
  service: false,
  canStepLine: false,
  nextItem: -1,
  ...patch,
})

describe('большая кнопка', () => {
  it('открыли новое — «Показать», показали — «Дальше»', () => {
    expect(mainAction(state({ live: -1, preview: 0 }))).toEqual({ kind: 'show', slide: 0 })
    expect(mainAction(state())).toEqual({ kind: 'next', slide: 1 })
  })

  it('после последнего слайда — следующий пункт порядка или конец', () => {
    expect(mainAction(state({ live: 3, preview: 3, nextItem: 2 }))).toEqual({ kind: 'item', index: 2 })
    expect(mainAction(state({ live: 3, preview: 3 }))).toEqual({ kind: 'end' })
  })

  it('чёрный экран важнее всего: сначала вернуть картинку', () => {
    expect(mainAction(state({ blackout: true, service: true }))).toEqual({ kind: 'unblack' })
  })

  it('поверх слайдов заставка — кнопка её уберёт и покажет подготовленное', () => {
    expect(mainAction(state({ service: true, live: 3, preview: 3 }))).toEqual({ kind: 'show', slide: 3 })
  })

  it('с подсветкой строк сначала идёт по строкам', () => {
    expect(mainAction(state({ canStepLine: true }))).toEqual({ kind: 'line' })
  })

  it('ничего не открыто — предлагает начать порядок служения', () => {
    expect(mainAction(state({ slides: 0, live: -1, nextItem: 0 }))).toEqual({ kind: 'item', index: 0 })
    expect(mainAction(state({ slides: 0, live: -1 }))).toEqual({ kind: 'none' })
  })
})

describe('припев', () => {
  const one = ['Куплет 1', 'Припев 1', 'Куплет 2', 'Куплет 3']
  const two = ['Куплет 1', 'Припев 1', 'Куплет 2', 'Припев 2', 'Куплет 3']

  it('находит ближайший выше, иначе первый', () => {
    expect(findChorus(one, 3)).toBe(1)
    expect(findChorus(one, 0)).toBe(1)
    expect(findChorus(two, 4)).toBe(3)
    expect(findChorus(two, 2)).toBe(1)
    expect(findChorus(['Куплет 1', 'Предприпев'], 1)).toBe(-1)
  })

  it('дальше идёт следующий несспетый куплет, а не второй по списку', () => {
    expect(afterChorus(0, 1, 4)).toBe(2)
    expect(afterChorus(2, 1, 4)).toBe(3)
    // Спели последний куплет: после припева песня закончилась
    expect(afterChorus(3, 1, 4)).toBe(1)
    expect(afterChorus(-1, 1, 4)).toBe(2)
    expect(afterChorus(1, 1, 4)).toBe(2)
  })
})

it('подпись кнопки — первая непустая строка', () => {
  expect(firstLine('\n  Тихая ночь\nдивная')).toBe('Тихая ночь')
  expect(firstLine('')).toBe('')
})
