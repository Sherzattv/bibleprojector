/**
 * Нижняя панель пульта: что сделает большая кнопка, где припев, куда вернёт
 * «Назад». Чистые функции — покрыты tests/phone/transport.test.ts.
 */
import type { ShowSource } from '../lib/show/show.svelte'

export type MainAction =
  /** Показать подготовленный слайд: этот элемент ещё не на экране */
  | { kind: 'show'; slide: number }
  | { kind: 'next'; slide: number }
  /** Подсветка: следующая строка того же слайда */
  | { kind: 'line' }
  /** Слайды кончились — открыть следующий пункт порядка */
  | { kind: 'item'; index: number }
  /** Вернуть картинку после чёрного экрана */
  | { kind: 'unblack' }
  | { kind: 'end' }
  /** Открыт ролик YouTube, показывает его компьютер */
  | { kind: 'video'; state: 'ready' | 'playing' | 'paused' }
  /** Ничего не открыто */
  | { kind: 'none' }

export interface TransportState {
  slides: number
  preview: number
  /** Слайд открытого элемента, который на экране; -1 — на экране другое */
  live: number
  blackout: boolean
  /** Отсчёт или экран ожидания поверх слайдов */
  service: boolean
  canStepLine: boolean
  /** Следующий пункт порядка служения; -1 — его нет */
  nextItem: number
}

export function mainAction(s: TransportState): MainAction {
  if (s.blackout) return { kind: 'unblack' }
  if (!s.slides) return s.nextItem >= 0 ? { kind: 'item', index: s.nextItem } : { kind: 'none' }
  if (s.service || s.live < 0) return { kind: 'show', slide: s.preview }
  if (s.canStepLine) return { kind: 'line' }
  // После последнего слайда подготовленный совпадает с живым: дальше некуда
  if (s.preview === s.live) {
    return s.nextItem >= 0 ? { kind: 'item', index: s.nextItem } : { kind: 'end' }
  }
  return { kind: 'next', slide: s.preview }
}

const CHORUS = /^(припев|chorus|қайырма|кайрык)/i

/**
 * Припев, к которому вернуться: ближайший выше текущего места, а если выше
 * нет — первый в песне. В песне с двумя припевами после второго куплета
 * нужен именно второй. -1 — припева нет.
 */
export function findChorus(labels: readonly string[], from: number): number {
  let first = -1
  let best = -1
  labels.forEach((label, i) => {
    if (!CHORUS.test(label.trim())) return
    if (first < 0) first = i
    if (i <= from) best = i
  })
  return best >= 0 ? best : first
}

/**
 * Что готовить после припева: куплет, следующий за тем, с которого ушли.
 * Песня в базе хранит припев один раз, поэтому «следующий слайд» после него —
 * это уже спетый второй куплет.
 */
export function afterChorus(from: number, chorus: number, slides: number): number {
  if (from < 0 || from === chorus) return Math.min(chorus + 1, slides - 1)
  const next = from + 1 === chorus ? chorus + 1 : from + 1
  return next < slides ? next : chorus
}

/** Первая строка слайда — подпись большой кнопки */
export function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? ''
  )
}

/** Кнопка, которая сразу выводит пункт: музыку не показывают, а включают */
export function liveLabel(source: ShowSource): string {
  return source.kind === 'video' && source.mode === 'music' ? 'Включить' : 'Показать'
}
