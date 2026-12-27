/**
 * Вывод «Сверху»: в зале низ экрана закрывают головы, поэтому текст идёт во
 * всю ширину в верхней половине, а кегль подбирается самый крупный из тех,
 * что туда помещаются. Чистые функции — покрыты tests/projection/top-fit.test.ts.
 *
 * Все размеры — в процентах ширины экрана: зал, карточка пульта и копия на
 * телефоне считают одинаково и отличаются только масштабом.
 */

/** Ширина строки в кеглях: 10 — строка в десять раз шире высоты шрифта */
export type Measure = (text: string) => number

export const TOP_SIDE = 3
export const TOP_PAD = 2.4
export const TOP_LEADING = 1.25
/** Подпись под текстом: кегль и место, которое она занимает вместе с отступом */
export const TOP_CAPTION = 1.6
const CAPTION_ROOM = 2.8
/** Просвет между двумя переводами: и по высоте, и между колонками */
export const TOP_GAP = 2.4
/** Просвет между строками песни, вставшими в один ряд, в кеглях */
export const TOP_PAIR_GAP = 1.2

const MAX_SIZE = 6
/** Мельче с дальних рядов не прочесть: лучше опуститься ниже половины экрана */
const COMFORT_SIZE = 3.2
const MIN_SIZE = 0.8
const REGION = 0.5
const REGION_MAX = 0.94
/** Шрифт на экране бывает чуть шире замера — иначе последнее слово падало бы вниз */
const SAFETY = 0.98
/**
 * Строки песни по две в ряд: текст шире и вдвое ниже, выше голов. Ради этого
 * кегль может стать мельче, но не больше чем на четверть
 */
const PAIR_LOSS = 0.75
/** Рвать строку песни стоит только ради заметно более крупного текста */
const TEAR_GAIN = 1.1

export interface TopFit {
  /** Кегль, % ширины экрана */
  size: number
  /** Строки песни стоят по две в ряд */
  paired: boolean
}

export interface TopFitOptions {
  measure: Measure
  /** Высота экрана к ширине: 9/16, 3/4 */
  aspect: number
  /** Масштаб шрифта оператора: меняет и кегль, и высоту занятой части */
  scale: number
  /** Поправка гарнитуры, FONT_SIZE_FACTOR */
  fontFactor?: number
  /** Есть подписи (ссылка на стих, название песни) */
  captions: boolean
  /** Два перевода рядом, а не один под другим */
  columns?: boolean
  /** Не ставить строки парами: в заметке это пункты списка, а не песня */
  keepLines?: boolean
}

/** Непустые строки: пустые в песне — вёрстка, а высота здесь дорога */
export function topLines(text: string): string[] {
  return text.split('\n').filter((l) => l.trim())
}

/** Ряды экрана: по одной строке или по две */
export function topRows<T>(lines: T[], paired: boolean): T[][] {
  const step = paired ? 2 : 1
  const rows: T[][] = []
  for (let i = 0; i < lines.length; i += step) rows.push(lines.slice(i, i + step))
  return rows
}

/** Сколько рядов займёт абзац: слова переносятся так же, как в браузере */
function wrappedRows(words: number[], space: number, limit: number): number {
  let rows = 1
  let used = 0
  for (const w of words) {
    if (used && used + space + w > limit) {
      rows++
      used = w
    } else used += (used ? space : 0) + w
  }
  return rows
}

/** Самый крупный кегль, при котором fits ещё верно; чем крупнее, тем теснее */
function largest(max: number, fits: (size: number) => boolean): number {
  if (fits(max)) return max
  let lo = MIN_SIZE
  let hi = max
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/** texts — основной текст и, если есть, второй перевод */
export function fitTop(texts: string[], o: TopFitOptions): TopFit {
  const factor = o.fontFactor ?? 1
  const max = MAX_SIZE * o.scale * factor
  const comfort = COMFORT_SIZE * o.scale * factor
  const columns = Boolean(o.columns) && texts.length > 1
  const stacked = texts.length > 1 && !columns

  const full = 100 - TOP_SIDE * 2
  // У второго текста перед чертой и после неё — по просвету
  const width = (columns ? full / 2 - TOP_GAP : full) * SAFETY
  const taken =
    TOP_PAD +
    (o.captions ? CAPTION_ROOM * o.scale * (stacked ? 2 : 1) : 0) +
    (stacked ? TOP_GAP * 2 : 0)
  const room = (part: number) => Math.max(1, 100 * o.aspect * part - taken)
  const half = room(Math.min(REGION_MAX, REGION * o.scale))
  const whole = room(REGION_MAX)

  const space = o.measure(' ')
  const blocks = texts.map((t) =>
    topLines(t).map((line) => ({
      width: o.measure(line),
      words: line.trim().split(/\s+/).map(o.measure),
    })),
  )
  const together = (rows: number[]) =>
    columns ? Math.max(...rows) : rows.reduce((a, b) => a + b, 0)
  const height = (size: number, rows: number[]) => together(rows) * size * TOP_LEADING

  // Абзац переносится как угодно, а строки песни рвать нельзя: одинокое слово
  // под строкой читается как ошибка
  const verse = blocks.every((b) => b.length <= 1)
  const wrapped = (size: number) =>
    blocks.map((b) => b.reduce((n, l) => n + wrappedRows(l.words, space, width / size), 0))

  const flow = (max: number, room: number) =>
    largest(max, (size) => height(size, wrapped(size)) <= room)
  const solid = (paired: boolean, max: number, room: number) => {
    const rows = blocks.map((b) => topRows(b, paired))
    const widest = Math.max(
      0,
      ...rows.flat().map((r) => r.reduce((n, l) => n + l.width, (r.length - 1) * TOP_PAIR_GAP)),
    )
    const counts = rows.map((r) => r.length)
    return largest(max, (size) => widest * size <= width && height(size, counts) <= room)
  }
  const pick = (max: number, room: number): TopFit => {
    if (verse) return { size: flow(max, room), paired: false }
    const single = solid(false, max, room)
    if (o.keepLines) return { size: single, paired: false }
    const double = solid(true, max, room)
    return double > single || (double >= comfort && double >= single * PAIR_LOSS)
      ? { size: double, paired: true }
      : { size: single, paired: false }
  }

  const best = pick(max, half)
  if (best.size >= comfort) return best
  // В половину читаемо не влезло — занимаем столько высоты, сколько нужно
  const lower = pick(comfort, whole)
  const torn = verse ? 0 : flow(comfort, whole)
  return torn > lower.size * TEAR_GAIN ? { size: torn, paired: false } : lower
}

const cache: Record<string, Measure> = {}

/** Замер настоящим шрифтом; где холста нет — по средней ширине буквы */
export function measureWith(family: string, weight: number): Measure {
  const key = `${weight} 100px ${family}`
  if (cache[key]) return cache[key]
  const ctx = document.createElement('canvas').getContext('2d')
  return (cache[key] = (text) => {
    if (!ctx) return text.length * 0.55
    ctx.font = key
    return ctx.measureText(text).width / 100
  })
}
