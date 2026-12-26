/** Поиск на телефоне: клиент воркера и состояние фоновой загрузки баз */
import { SearchClient, type SearchTransport } from '../lib/search/client.svelte'
import type { PhoneSearchRequest, PhoneSearchResponse } from '../lib/search/phone-backend'
import type { BookRow, SongRow } from '../lib/data/db.svelte'
import type { LocalTexts } from '../lib/data/parts.svelte'
import SearchWorker from '../lib/search/phone-worker?worker'

interface NetworkInformation {
  saveData?: boolean
  effectiveType?: string
}

/** Мобильный интернет на исходе или совсем слабый — 5 МБ только по просьбе */
function onBudget(): boolean {
  const net = (navigator as Navigator & { connection?: NetworkInformation }).connection
  return Boolean(net?.saveData) || /2g/.test(net?.effectiveType ?? '')
}

/** Дольше этого ответа воркера не ждём: сеть может оказаться быстрее */
const LOCAL_MS = 400

export class PhoneSearch implements LocalTexts {
  client: SearchClient
  /** Ищутся слова песен всех языков */
  songsReady = $state(false)
  /** Переводы, чьи стихи уже ищутся по словам */
  versesReady = $state<string[]>([])
  failed = $state(false)
  /** Полные базы не качаем без спроса */
  waiting = $state(false)
  private worker: Worker

  constructor() {
    this.worker = new SearchWorker()
    const transport: SearchTransport = {
      post: (msg) => this.worker.postMessage(msg),
      onmessage: null,
    }
    this.worker.onmessage = (e: MessageEvent<PhoneSearchResponse>) => {
      if (e.data.type === 'progress') {
        this.songsReady = e.data.songs
        this.versesReady = e.data.translations
        this.failed = e.data.failed
        // Последний запрос искался по неполной базе — повторить
        this.refresh()
      } else if (e.data.type === 'local') {
        this.asked.get(e.data.ask)?.(e.data.value)
        this.asked.delete(e.data.ask)
      } else transport.onmessage?.(e.data)
    }
    // Без паузы: воркер отвечает за миллисекунды, а оператор ждёт выдачу сразу
    this.client = new SearchClient(transport, { debounceMs: 0 })
  }

  // ── Тексты из полных баз, без сети ──
  private asks = 0
  private asked = new Map<number, (value: SongRow | BookRow | null) => void>()
  private ask<T extends SongRow | BookRow>(msg: PhoneSearchRequest & { ask: number }): Promise<T | null> {
    return new Promise((resolve) => {
      this.asked.set(msg.ask, resolve as (value: SongRow | BookRow | null) => void)
      this.send(msg)
      // Занят или телефон отобрал у него память — берём текст по сети
      setTimeout(() => {
        this.asked.delete(msg.ask)
        resolve(null)
      }, LOCAL_MS)
    })
  }
  // Пока базы нет, воркер занят её разбором и ответил бы не сразу — не спрашиваем
  async song(id: number): Promise<SongRow | null> {
    return this.songsReady ? this.ask<SongRow>({ type: 'song', ask: ++this.asks, id }) : null
  }
  async book(translation: string, bookId: number): Promise<BookRow | null> {
    return this.versesReady.includes(translation)
      ? this.ask<BookRow>({ type: 'book', ask: ++this.asks, translation, bookId })
      : null
  }

  private last: Parameters<SearchClient['search']> | null = null
  search(...args: Parameters<SearchClient['search']>): void {
    this.last = args
    this.client.search(...args)
  }
  private refresh(): void {
    if (this.last?.[0].trim()) this.client.search(...this.last)
  }

  private send(msg: PhoneSearchRequest): void {
    this.worker.postMessage(msg)
  }

  /** Каталог — сразу, полные базы — когда пульт уже открыт и сеть свободна */
  start(catalog: SongRow[], translation: string): void {
    this.send({ type: 'catalog', songs: $state.snapshot(catalog) as SongRow[] })
    if (onBudget()) this.waiting = true
    else setTimeout(() => this.loadFull(translation), 1500)
  }

  loadFull(translation: string): void {
    this.waiting = false
    this.failed = false
    this.send({ type: 'full', translation })
  }
}
