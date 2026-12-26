/**
 * Полнотекстовый поиск по Библии и песням на MiniSearch: опечатки, префиксы,
 * ранжирование. Точные ссылки разбирает bible/reference — до fuzzy-поиска.
 * Индексы живут в Web Worker (backend.ts).
 */
import MiniSearch from 'minisearch'
import { bookTitleIn, codeForBookId } from '../bible/books'
import { foldText, stripMarkup } from '../utils/text'
import { songLangOf, type SongLang } from '../songs/languages'
import type { BibleDb, SongRow } from '../data/db.svelte'

export interface VerseHit {
  id: string
  ref: string
  text: string
  /** Канонический код книги; пусто — BookId неизвестен карте перевода */
  canonicalCode: string
  bookId: number
  chapter: number
  verse: number
}

const miniOptions = {
  processTerm: foldText,
  searchOptions: {
    prefix: true,
    fuzzy: 0.2,
    processTerm: foldText,
  },
}

// ── Песни ──────────────────────────────────────────────

export interface SongSearch {
  /**
   * Песни по запросу. С lang: сначала до limit песен этого языка, за ними —
   * до OTHER_LANG_LIMIT песен других языков, но только тех, что и в общем
   * зачёте вошли бы в первые limit (иначе это шум нечёткого поиска).
   */
  search(query: string, limit?: number, lang?: SongLang): SongRow[]
  /**
   * То же, но в начале списка — до TITLE_TOP_LIMIT песен, подходящих по
   * названию; titleCount — сколько их. Внутри каждой части сначала язык lang.
   */
  searchByTitleFirst(query: string, limit?: number, lang?: SongLang): SongMatches
}

export interface SongMatches {
  songs: SongRow[]
  titleCount: number
}

/** Сколько песен других языков показывать под песнями выбранного */
export const OTHER_LANG_LIMIT = 3

/**
 * Сколько песен по названию ставить выше стихов. Многие песни названы словами
 * Писания («ибо так возлюбил»): без предела они прятали бы сам стих.
 */
export const TITLE_TOP_LIMIT = 3

/** До limit песен языка lang, за ними — сильнейшие из других языков */
function pickByLang(ranked: SongRow[], limit: number, lang: SongLang): SongRow[] {
  const isOwn = (s: SongRow) => songLangOf(s.id) === lang
  const own = ranked.filter(isOwn).slice(0, limit)
  const other = ranked
    .slice(0, limit)
    .filter((s) => !isOwn(s))
    .slice(0, OTHER_LANG_LIMIT)
  return [...own, ...other]
}

/**
 * Сколько документов индексировать за раз, когда индекс строится не спеша:
 * между порциями воркер успевает ответить на запрос по уже готовому индексу
 */
const ASYNC_CHUNK = 60

function newSongIndex(): MiniSearch<SongRow> {
  return new MiniSearch<SongRow>({
    fields: ['title', 'alternateTitle', 'songNumber', 'text'],
    storeFields: ['title', 'songNumber'],
    ...miniOptions,
    searchOptions: {
      ...miniOptions.searchOptions,
      boost: { title: 4, alternateTitle: 3, songNumber: 5, text: 1 },
    },
  })
}

/** Изолированный поисковый инстанс по песням (fuzzy/префикс, номер — первым) */
export function createSongSearch(songs: SongRow[]): SongSearch {
  const index = newSongIndex()
  index.addAll(songs)
  return songSearchOver(index, songs)
}

/** То же порциями — для телефона, где индексация занимает секунды */
export async function createSongSearchAsync(songs: SongRow[]): Promise<SongSearch> {
  const index = newSongIndex()
  await index.addAllAsync(songs, { chunkSize: ASYNC_CHUNK })
  return songSearchOver(index, songs)
}

function songSearchOver(index: MiniSearch<SongRow>, songs: SongRow[]): SongSearch {
  const byId = new Map(songs.map((s) => [s.id, s]))

  /**
   * Песни, у которых каждое слово запроса начинает слово названия. Опечатки
   * здесь не прощаем: иначе случайно похожее название обгоняло бы стихи.
   * Полное совпадение названия — первым.
   */
  function matchTitles(q: string): SongRow[] {
    const whole = foldText(q)
    const isWhole = (s: SongRow) => foldText(s.title) === whole
    const inFields = (fields: string[]) =>
      index
        .search(q, { fields, combineWith: 'AND', fuzzy: false })
        .map((h) => byId.get(h.id as number))
        .filter((s): s is SongRow => !!s)
    // Второе название в списке не видно — такие песни идут после явных
    const hits = [...new Set([...inFields(['title']), ...inFields(['title', 'alternateTitle'])])]
    return [...hits.filter(isWhole), ...hits.filter((s) => !isWhole(s))]
  }

  return {
    searchByTitleFirst(query, limit = 8, lang) {
      const q = query.trim()
      if (!q) return { songs: [], titleCount: 0 }
      // Точный номер называет песню так же однозначно, как название
      const byNumber = /^\d+$/.test(q) ? songs.filter((s) => s.songNumber === q) : []
      const titled = new Set([...byNumber, ...matchTitles(q)])
      const ranked = [...new Set([...titled, ...this.search(q, limit, lang)])]
      const picked = lang ? pickByLang(ranked, limit, lang) : ranked.slice(0, limit)
      const isOwn = (s: SongRow) => !lang || songLangOf(s.id) === lang
      const ownFirst = (list: SongRow[]) => [
        ...list.filter(isOwn),
        ...list.filter((s) => !isOwn(s)),
      ]
      const top = ownFirst(picked.filter((s) => titled.has(s))).slice(0, TITLE_TOP_LIMIT)
      const rest = ownFirst(picked.filter((s) => !top.includes(s)))
      return { songs: [...top, ...rest], titleCount: top.length }
    },

    search(query, limit = 8, lang) {
      const q = query.trim()
      if (!q) return []
      // Точный номер песни — всегда первым
      const byNumber = /^\d+$/.test(q) ? songs.filter((s) => s.songNumber === q) : []
      const numbered = new Set(byNumber)
      const hits = index
        .search(q)
        .map((h) => byId.get(h.id as number))
        .filter((s): s is SongRow => !!s && !numbered.has(s))
      const ranked = [...byNumber, ...hits]
      return lang ? pickByLang(ranked, limit, lang) : ranked.slice(0, limit)
    },
  }
}

// ── Библия ─────────────────────────────────────────────

export interface VerseSearch {
  build(translation: string, db: BibleDb): void
  /** То же порциями: пока индекс строится, воркер отвечает на запросы */
  buildAsync(translation: string, db: BibleDb): Promise<void>
  has(translation: string): boolean
  search(query: string, translation: string, limit?: number): VerseHit[]
}

/** Изолированный набор стих-индексов (по одному на перевод) */
export function createVerseSearch(): VerseSearch {
  const indexes = new Map<string, MiniSearch<VerseHit>>()
  const docsByTranslation = new Map<string, Map<string, VerseHit>>()

  const newVerseIndex = () => new MiniSearch<VerseHit>({ fields: ['text'], ...miniOptions })

  /** Стихи перевода по id — их же отдаёт поиск */
  function collect(translation: string, db: BibleDb): Map<string, VerseHit> {
    const docs = new Map<string, VerseHit>()
    for (const book of db.Books) {
      const code = codeForBookId(translation, book.BookId)
      const title = code ? bookTitleIn(code, translation) : `Книга ${book.BookId}`
      for (const chapter of book.Chapters) {
        for (const verse of chapter.Verses) {
          const id = `${book.BookId}:${chapter.ChapterId}:${verse.VerseId}`
          // В исходных данных встречаются задвоенные VerseId (напр. Пс 12:6 в РСТ)
          if (docs.has(id)) continue
          const doc: VerseHit = {
            id,
            ref: `${title} ${chapter.ChapterId}:${verse.VerseId}`,
            text: stripMarkup(verse.Text),
            canonicalCode: code ?? '',
            bookId: book.BookId,
            chapter: chapter.ChapterId,
            verse: verse.VerseId,
          }
          docs.set(doc.id, doc)
        }
      }
    }
    return docs
  }

  return {
    build(translation, db) {
      if (indexes.has(translation)) return
      const index = newVerseIndex()
      const docs = collect(translation, db)
      index.addAll([...docs.values()])
      indexes.set(translation, index)
      docsByTranslation.set(translation, docs)
    },

    async buildAsync(translation, db) {
      if (indexes.has(translation)) return
      const index = newVerseIndex()
      const docs = collect(translation, db)
      await index.addAllAsync([...docs.values()], { chunkSize: ASYNC_CHUNK * 4 })
      indexes.set(translation, index)
      docsByTranslation.set(translation, docs)
    },

    has(translation) {
      return indexes.has(translation)
    },

    search(query, translation, limit = 8) {
      const index = indexes.get(translation)
      const docs = docsByTranslation.get(translation)
      const q = query.trim()
      if (!index || !docs || q.length < 3) return []
      return index
        .search(q)
        .slice(0, limit)
        .map((h) => docs.get(h.id as string))
        .filter((d): d is VerseHit => !!d)
    },
  }
}
