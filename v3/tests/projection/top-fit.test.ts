import { describe, expect, it } from 'vitest'
import {
  fitTop,
  TOP_LEADING,
  TOP_PAIR_GAP,
  TOP_SIDE,
  topLines,
  topRows,
  type TopFitOptions,
} from '../../src/lib/projection/top-fit'

/** Каждая буква — полкегля: числа в тестах можно проверить в уме */
const measure = (text: string) => text.length * 0.5
const base: TopFitOptions = { measure, aspect: 9 / 16, scale: 1, captions: true }
const fit = (text: string | string[], o: Partial<TopFitOptions> = {}) =>
  fitTop(Array.isArray(text) ? text : [text], { ...base, ...o })

const WIDTH = 100 - TOP_SIDE * 2
const HALF = (100 * 9) / 16 / 2
const lines = (n: number, chars: number) => Array(n).fill('а'.repeat(chars)).join('\n')
const verse = (words: number) => Array(words).fill('слово').join(' ')

describe('fitTop: текст сверху во всю ширину', () => {
  it('куплет из четырёх строк — в верхней половине экрана и не рвётся', () => {
    const { size, paired } = fit(lines(4, 28))
    expect(paired).toBe(false)
    expect(4 * size * TOP_LEADING).toBeLessThan(HALF)
    expect(28 * 0.5 * size).toBeLessThanOrEqual(WIDTH)
    expect(size).toBeGreaterThan(3.5)
  })

  it('короткий припев крупнее, чем обычные 4.5% ширины', () => {
    expect(fit(lines(2, 25)).size).toBeGreaterThan(4.5)
  })

  it('короткие строки встают по две в ряд: шире и выше, почти не мельче', () => {
    const { size, paired } = fit(lines(4, 20))
    expect(paired).toBe(true)
    expect(size).toBeGreaterThan(4)
    expect(2 * size * TOP_LEADING).toBeLessThan(HALF / 2)
  })

  it('строки заметки остаются списком', () => {
    expect(fit(lines(4, 20), { keepLines: true }).paired).toBe(false)
  })

  it('много строк встают парами — ради крупного текста', () => {
    const { size, paired } = fit(lines(8, 18))
    expect(paired).toBe(true)
    expect(size).toBeGreaterThanOrEqual(3.2)
    expect((2 * 18 * 0.5 + TOP_PAIR_GAP) * size).toBeLessThanOrEqual(WIDTH)
    expect(4 * size * TOP_LEADING).toBeLessThan(HALF)
  })

  it('длинный куплет опускается ниже половины, но остаётся читаемым', () => {
    const { size } = fit(lines(8, 45))
    expect(size).toBeGreaterThanOrEqual(3)
  })

  it('стих переносится по словам и занимает верхнюю половину', () => {
    const short = fit(verse(20))
    const long = fit(verse(45))
    expect(short.paired).toBe(false)
    expect(short.size).toBeGreaterThan(long.size)
    expect(long.size).toBeGreaterThanOrEqual(3)
  })

  it('очень длинный текст помещается на экран целиком', () => {
    const size = fit(verse(250)).size
    const perRow = Math.floor((WIDTH * 0.98) / size / 3)
    expect(Math.ceil(250 / perRow) * size * TOP_LEADING).toBeLessThan((100 * 9) / 16)
  })

  it('масштаб оператора меняет кегль в обе стороны', () => {
    for (const text of [lines(4, 28), verse(20), lines(8, 18)]) {
      expect(fit(text, { scale: 0.7 }).size).toBeLessThan(fit(text).size)
    }
    expect(fit(lines(4, 20), { scale: 1.3 }).size).toBeGreaterThan(fit(lines(4, 20)).size)
  })

  it('на экране 4:3 места по высоте больше — текст не мельче', () => {
    expect(fit(lines(4, 28), { aspect: 3 / 4 }).size).toBeGreaterThan(fit(lines(4, 28)).size)
  })

  it('два перевода: вместе мельче, чем один; рядом и один под другим — оба видны', () => {
    const one = fit(verse(20)).size
    const stack = fit([verse(20), verse(22)])
    const side = fit([verse(20), verse(22)], { columns: true })
    expect(stack.size).toBeLessThan(one)
    expect(side.size).toBeLessThan(one)
    expect(stack.size).toBeGreaterThan(2)
    expect(side.size).toBeGreaterThan(2)
  })

  it('пустой текст не ломает расчёт', () => {
    expect(Number.isFinite(fit('').size)).toBe(true)
  })
})

describe('ряды', () => {
  it('пустые строки выпадают', () => {
    expect(topLines('Первая\n\n  \nВторая')).toEqual(['Первая', 'Вторая'])
  })
  it('по две в ряд, нечётная — отдельно', () => {
    expect(topRows([1, 2, 3], true)).toEqual([[1, 2], [3]])
    expect(topRows([1, 2, 3], false)).toEqual([[1], [2], [3]])
  })
})
