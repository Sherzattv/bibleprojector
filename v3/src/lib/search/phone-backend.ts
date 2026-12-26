/**
 * Поиск на телефоне: сначала по лёгкому каталогу (названия и номера), потом —
 * тот же полный поиск, что на компьютере, когда базы докачались и собрались
 * индексы. Базы загружает сам воркер: главный поток их не видит и не держит
 * в памяти. Чистый модуль — покрыт tests/search/phone-backend.test.ts.
 */
import { createSongSearchAsync, createVerseSearch, type SongSearch } from './engine'
import type { BackendRequest, BackendResponse } from './backend'
import type { BibleDb, BookRow, SongRow } from '../data/db.svelte'

export type PhoneSearchRequest =
  | Extract<BackendRequest, { type: 'search' }>
  /** Каталог: песни без текстов */
  | { type: 'catalog'; songs: SongRow[] }
  /** Начать загрузку полных баз: песни всех языков и перевод */
  | { type: 'full'; translation: string }
  /** Отдать текст из уже загруженной базы, без сети; ask — номер вопроса */
  | { type: 'song'; ask: number; id: number }
  | { type: 'book'; ask: number; translation: string; bookId: number }

export type PhoneSearchResponse =
  | BackendResponse
  /**
   * Искать стало можно больше: собрался каталог, слова песен или стихи
   * перевода. Запрос, набранный раньше, после этого стоит повторить
   */
  | { type: 'progress'; songs: boolean; translations: string[]; failed: boolean }
  | { type: 'local'; ask: number; value: SongRow | BookRow | null }

/** Откуда воркер берёт полные базы */
export interface FullData {
  songs(): Promise<SongRow[]>
  bible(translation: string): Promise<BibleDb>
}

export function createPhoneBackend(full: FullData, reply: (msg: PhoneSearchResponse) => void) {
  let songSearch: SongSearch | null = null
  let songsFull = false
  const verses = createVerseSearch()
  const translations: string[] = []
  let fullSongs = new Map<number, SongRow>()
  const bibles = new Map<string, BibleDb>()
  // Базы разбираем строго по одной: две сразу — двойной пик памяти
  let queue: Promise<unknown> = Promise.resolve()
  const asked = new Set<string>()

  const progress = (failed = false) =>
    reply({ type: 'progress', songs: songsFull, translations: [...translations], failed })

  function enqueue(key: string, task: () => Promise<void>) {
    if (asked.has(key)) return
    asked.add(key)
    queue = queue.then(task).then(
      () => progress(),
      (e: unknown) => {
        // Не вышло — следующая просьба попробует снова
        asked.delete(key)
        console.error(`Полный поиск: ${key} не загрузился`, e)
        progress(true)
      },
    )
  }

  return {
    async handle(req: PhoneSearchRequest): Promise<void> {
      if (req.type === 'catalog') {
        if (songsFull) return
        const search = await createSongSearchAsync(req.songs)
        // Пока собирали каталог, мог подоспеть полный индекс
        if (songsFull) return
        songSearch = search
        progress()
        return
      }
      if (req.type === 'full') {
        enqueue('песни', async () => {
          const songs = await full.songs()
          fullSongs = new Map(songs.map((s) => [s.id, s]))
          songSearch = await createSongSearchAsync(songs)
          songsFull = true
        })
        enqueue(req.translation, async () => {
          const db = await full.bible(req.translation)
          bibles.set(req.translation, db)
          await verses.buildAsync(req.translation, db)
          translations.push(req.translation)
        })
        return
      }
      if (req.type === 'song') {
        return reply({ type: 'local', ask: req.ask, value: fullSongs.get(req.id) ?? null })
      }
      if (req.type === 'book') {
        const book = bibles.get(req.translation)?.Books.find((b) => b.BookId === req.bookId)
        return reply({ type: 'local', ask: req.ask, value: book ?? null })
      }
      reply({
        seq: req.seq,
        type: 'results',
        query: req.query,
        ...(songSearch?.searchByTitleFirst(req.query, undefined, req.songLang) ?? {
          songs: [],
          titleCount: 0,
        }),
        verses: verses.search(req.query, req.translation),
        verseIndexReady: verses.has(req.translation),
      })
    },
  }
}
