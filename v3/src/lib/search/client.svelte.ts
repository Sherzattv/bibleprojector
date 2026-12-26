/**
 * Клиент поиска на главном потоке: debounce ввода, возрастающие seq,
 * отбрасывание устаревших ответов. Транспорт абстрагирован —
 * в приложении это Web Worker, в тестах — фейк.
 */
import type { SongRow } from '../data/db.svelte'
import type { SongLang } from '../songs/languages'
import type { VerseHit } from './engine'

export interface SearchTransport {
  post(msg: unknown): void
  onmessage: ((msg: unknown) => void) | null
}

export interface SearchResults {
  /** На какой запрос это ответ */
  query?: string
  songs: SongRow[]
  /** Сколько первых песен (по названию или номеру) идут выше стихов; нет — ни одной */
  titleCount?: number
  verses: VerseHit[]
}

interface ResultsMsg {
  type: 'results'
  seq: number
  songs: SongRow[]
  titleCount?: number
  verses: VerseHit[]
  verseIndexReady: boolean
  query: string
}

const EMPTY: SearchResults = { songs: [], verses: [] }

export class SearchClient {
  results = $state<SearchResults>(EMPTY)
  indexing = $state(false)

  private transport: SearchTransport
  private debounceMs: number
  private seq = 0
  private lastSearchSeq = -1
  private lastSearchQuery = ''
  private pending: { query: string; translation: string; songLang?: SongLang } | null = null
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(transport: SearchTransport, opts: { debounceMs?: number } = {}) {
    this.transport = transport
    this.debounceMs = opts.debounceMs ?? 120
    transport.onmessage = (msg) => this.onMessage(msg)
  }

  setSongs(songs: SongRow[]) {
    this.transport.post({ seq: this.seq++, type: 'set-songs', songs })
  }

  setBible(translation: string, db: unknown) {
    this.transport.post({ seq: this.seq++, type: 'set-bible', translation, db })
  }

  /** songLang — язык песен, которые идут в выдаче первыми */
  search(query: string, translation: string, songLang?: SongLang) {
    if (!query.trim()) {
      this.cancelPending()
      // Запрос уже в пути — его ответ больше не наш: без сброса seq он
      // вернёт в results выдачу отменённого запроса
      this.lastSearchSeq = -1
      this.lastSearchQuery = ''
      this.results = EMPTY
      this.indexing = false
      return
    }
    this.pending = { query, translation, songLang }
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.sendPending(), this.debounceMs)
  }

  /** Отправить отложенный запрос немедленно (например, по Enter) */
  flush() {
    if (this.pending) this.sendPending()
  }

  private cancelPending() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.pending = null
  }

  private sendPending() {
    if (!this.pending) return
    const { query, translation, songLang } = this.pending
    this.cancelPending()
    this.lastSearchSeq = this.seq++
    this.lastSearchQuery = query
    this.transport.post({ seq: this.lastSearchSeq, type: 'search', query, translation, songLang })
  }

  private onMessage(msg: unknown) {
    const m = msg as Partial<ResultsMsg>
    if (m.type !== 'results') return
    // Запоздавшие ответы (не последний отправленный запрос) игнорируются
    if (m.seq !== this.lastSearchSeq) return
    this.results = { query: m.query, songs: m.songs ?? [], titleCount: m.titleCount, verses: m.verses ?? [] }
    this.indexing = !m.verseIndexReady && this.lastSearchQuery.trim().length >= 3
  }
}
