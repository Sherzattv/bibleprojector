/**
 * Поиск на телефоне: сначала по лёгкому каталогу (названия и номера), потом —
 * тот же полный поиск, что на компьютере, когда базы докачались и собрались
 * индексы. Базы загружает сам воркер: главный поток их не видит и не держит
 * в памяти. Чистый модуль — покрыт tests/search/phone-backend.test.ts.
 */
import { createSongSearchAsync, createVerseSearch, type SongSearch } from './engine'
import type { BackendRequest, BackendResponse } from './backend'
import type { BibleDb, SongRow } from '../data/db.svelte'

export type PhoneSearchRequest =
  | Extract<BackendRequest, { type: 'search' }>
  /** Каталог: песни без текстов */
  | { type: 'catalog'; songs: SongRow[] }
  /** Начать загрузку полных баз: песни всех языков и перевод */
  | { type: 'full'; translation: string }

export type PhoneSearchResponse =
  | BackendResponse
  /**
   * Искать стало можно больше: собрался каталог, слова песен или стихи
   * перевода. Запрос, набранный раньше, после этого стоит повторить
   */
  | { type: 'progress'; songs: boolean; translations: string[]; failed: boolean }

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
          songSearch = await createSongSearchAsync(await full.songs())
          songsFull = true
        })
        enqueue(req.translation, async () => {
          await verses.buildAsync(req.translation, await full.bible(req.translation))
          translations.push(req.translation)
        })
        return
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
