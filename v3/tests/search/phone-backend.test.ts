import { describe, expect, it, vi } from 'vitest'
import {
  createPhoneBackend,
  type FullData,
  type PhoneSearchResponse,
} from '../../src/lib/search/phone-backend'
import type { BibleDb, SongRow } from '../../src/lib/data/db.svelte'

const songs: SongRow[] = [
  { id: 1, title: 'Великий Бог', text: '', songNumber: '12' },
  { id: 2, title: 'Тихая ночь', text: '' },
]
const fullSongs = songs.map((s) => ({ ...s, text: s.id === 2 ? 'дивная звезда' : 'слова' }))
const rst: BibleDb = {
  Translation: 'RST',
  Books: [
    {
      BookId: 43,
      Chapters: [{ ChapterId: 3, Verses: [{ VerseId: 16, Text: 'Ибо так возлюбил Бог мир' }] }],
    },
  ],
}

function setup(full: Partial<FullData> = {}) {
  const got: PhoneSearchResponse[] = []
  const backend = createPhoneBackend(
    { songs: async () => fullSongs, bible: async () => rst, ...full },
    (m) => got.push(m),
  )
  let seq = 0
  return {
    backend,
    got,
    progress: () => got.filter((m) => m.type === 'progress'),
    async search(query: string) {
      await backend.handle({ seq: ++seq, type: 'search', query, translation: 'RST', songLang: 'ru' })
      const last = got.filter((m) => m.type === 'results').at(-1)
      if (last?.type !== 'results') throw new Error('нет ответа')
      return last
    },
  }
}

describe('поиск на телефоне', () => {
  it('до каталога отвечает пусто, а не молчит', async () => {
    expect(await setup().search('великий')).toMatchObject({ songs: [], titleCount: 0 })
  })

  it('по каталогу находит название и номер, слова песен — ещё нет', async () => {
    const s = setup()
    await s.backend.handle({ type: 'catalog', songs })
    expect((await s.search('великий бог')).songs[0].id).toBe(1)
    expect((await s.search('12')).songs[0].id).toBe(1)
    expect((await s.search('дивная')).songs).toEqual([])
    // Каталог собрался — набранный раньше запрос пора повторить
    expect(s.progress()).toEqual([{ type: 'progress', songs: false, translations: [], failed: false }])
  })

  it('после загрузки ищет по словам и отдаёт песню с текстом', async () => {
    const s = setup()
    await s.backend.handle({ type: 'catalog', songs })
    await s.backend.handle({ type: 'full', translation: 'RST' })
    await vi.waitFor(() =>
      expect(s.progress().at(-1)).toMatchObject({ songs: true, translations: ['RST'], failed: false }),
    )
    expect((await s.search('дивная звезда')).songs[0]).toMatchObject({ id: 2, text: 'дивная звезда' })
    expect((await s.search('возлюбил')).verses[0].ref).toBe('От Иоанна 3:16')
    // Опоздавший каталог не затирает полный индекс
    await s.backend.handle({ type: 'catalog', songs })
    expect((await s.search('дивная звезда')).songs).toHaveLength(1)
  })

  it('песни не загрузились — стихи всё равно ищутся, а повтор пробует снова', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const load = vi.fn<FullData['songs']>().mockRejectedValueOnce(new Error('сеть')).mockResolvedValue(fullSongs)
    const s = setup({ songs: load })
    await s.backend.handle({ type: 'full', translation: 'RST' })
    await vi.waitFor(() => expect(s.progress().at(-1)).toMatchObject({ translations: ['RST'], songs: false }))
    await s.backend.handle({ type: 'full', translation: 'RST' })
    await vi.waitFor(() => expect(s.progress().at(-1)).toMatchObject({ songs: true }))
    expect(load).toHaveBeenCalledTimes(2)
    error.mockRestore()
  })
})
