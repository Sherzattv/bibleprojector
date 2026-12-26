/**
 * Базы частями — для пульта на телефоне. Книга перевода и пачка песен
 * грузятся, когда понадобились; каталог песен — сразу после старта, в фоне.
 * Части делает scripts/parts-core.mjs, полный поиск — search/phone-worker.ts.
 */
import { getBookId } from '../bible/books'
import { SONG_LANGS, songLangOf, type SongLang } from '../songs/languages'
import { createFetchText } from './cache-store'
import type { FetchText } from './cache'
import type { BookRow, DataStore, SongRow } from './db.svelte'

/** Стихи главы: число n — это 1…n, список — точные номера */
type ChapterInfo = [chapter: number, verses: number | number[]]

export interface PartsIndex {
  v: 1
  bibles: Record<string, Record<string, { file: string; chapters: ChapterInfo[] }>>
  songs: Record<SongLang, { catalog: string; perPart: number; parts: string[] }>
}

export type CatalogRow = [
  id: number,
  title: string,
  songNumber: string | null,
  alternateTitle: string | null,
]

/** Строка каталога как песня без текста */
export function catalogSong([id, title, songNumber, alternateTitle]: CatalogRow): SongRow {
  return {
    id,
    title,
    text: '',
    ...(songNumber ? { songNumber } : {}),
    ...(alternateTitle ? { alternateTitle } : {}),
  }
}

/** Тексты, которые уже есть в телефоне целиком: null — этой базы ещё нет */
export interface LocalTexts {
  song(id: number): Promise<SongRow | null>
  book(translation: string, bookId: number): Promise<BookRow | null>
}

const RETRY_MS = [600, 1500, 4000]

export class PartsStore {
  index = $state.raw<PartsIndex | null>(null)
  /** Каталог каждого языка: место песни в нём даёт номер её части */
  /** Полные базы в воркере поиска: спрашиваем их раньше, чем сеть */
  local: LocalTexts | null = null
  private place = new Map<number, number>()
  private inFlight = new Map<string, Promise<unknown>>()

  constructor(
    private data: DataStore,
    /** Адрес папки с данными, со слэшем на конце */
    private base: string,
    private fetchText: FetchText = createFetchText(),
    private wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** Файл части: одинаковые запросы не дублируются, сбой сети повторяется */
  private load(name: string): Promise<unknown> {
    const running = this.inFlight.get(name)
    if (running) return running
    const task = (async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          return JSON.parse(await this.fetchText(this.base + name)) as unknown
        } catch (e) {
          if (attempt >= RETRY_MS.length) throw e
          await this.wait(RETRY_MS[attempt])
        }
      }
    })()
    this.inFlight.set(name, task)
    const forget = () => this.inFlight.delete(name)
    task.then(forget, forget)
    return task
  }

  /** Список частей: без него ничего не открыть, поэтому ошибка уходит наружу */
  async start(): Promise<void> {
    if (this.index) return
    this.index = (await this.load('parts.json')) as PartsIndex
    if (this.data.status !== 'ready') this.data.startEmpty()
  }

  /** Каталоги всех языков, выбранный — первым */
  async loadCatalogs(): Promise<void> {
    const first = this.data.songLang
    await this.loadCatalog(first)
    await Promise.all(SONG_LANGS.filter((l) => l.code !== first).map((l) => this.loadCatalog(l.code)))
  }

  async loadCatalog(lang: SongLang): Promise<void> {
    if (this.data.songStatus[lang] === 'ready') return
    this.data.markSongs(lang, 'loading')
    try {
      await this.start()
      const rows = (await this.load(`parts/${this.index!.songs[lang].catalog}`)) as CatalogRow[]
      rows.forEach(([id], i) => this.place.set(id, i))
      this.data.putSongCatalog(lang, rows.map(catalogSong))
    } catch (e) {
      console.error(`Каталог песен ${lang} не загрузился`, e)
      this.data.markSongs(lang, 'error')
    }
  }

  /** Глава и её стихи без загрузки книги — для сетки выбора */
  chapters(translation: string, code: string): number[] {
    return this.info(translation, code)?.chapters.map(([n]) => n) ?? []
  }

  verses(translation: string, code: string, chapter: number): number[] {
    const found = this.info(translation, code)?.chapters.find(([n]) => n === chapter)
    if (!found) return []
    const [, verses] = found
    return typeof verses === 'number' ? Array.from({ length: verses }, (_, i) => i + 1) : verses
  }

  private info(translation: string, code: string) {
    const id = getBookId(code, translation)
    return id === null ? undefined : this.index?.bibles[translation]?.[id]
  }

  /** Книга перевода есть в data; false — её нет в переводе или не загрузилась */
  async ensureBook(translation: string, code: string): Promise<boolean> {
    try {
      await this.start()
      const id = getBookId(code, translation)
      if (this.data.bibles[translation]?.Books.some((b) => b.BookId === id)) return true
      const info = this.info(translation, code)
      if (!info) return false
      const book =
        (await this.local?.book(translation, id!)) ?? (await this.load(`parts/${info.file}`))
      this.data.putBook(translation, book as BookRow)
      return true
    } catch (e) {
      console.error(`Книга ${translation} ${code} не загрузилась`, e)
      return false
    }
  }

  /** Текст песни есть в data; false — такой песни нет или часть не загрузилась */
  async ensureSong(id: number): Promise<boolean> {
    if (this.data.songsById.get(id)?.text) return true
    const lang = songLangOf(id)
    try {
      await this.loadCatalog(lang)
      const row = await this.local?.song(id)
      if (row) {
        this.data.putSongs([row])
        return true
      }
      const place = this.place.get(id)
      if (place === undefined) return false
      const { perPart, parts } = this.index!.songs[lang]
      const name = parts[Math.floor(place / perPart)]
      this.data.putSongs((await this.load(`parts/${name}`)) as SongRow[])
      return Boolean(this.data.songsById.get(id)?.text)
    } catch (e) {
      console.error(`Песня ${id} не загрузилась`, e)
      return false
    }
  }
}
