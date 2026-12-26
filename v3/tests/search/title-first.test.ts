import { describe, it, expect } from 'vitest'
import { createSongSearch } from '../../src/lib/search/engine'
import { createSearchBackend } from '../../src/lib/search/backend'
import type { SongRow } from '../../src/lib/data/db.svelte'

const KK = 1_000_000
const rows: SongRow[] = [
  { id: 1, title: 'Тихая песня', text: 'великий бог великий бог великий бог' },
  { id: 2, title: 'Как Ты велик, великий Бог', text: 'слова' },
  { id: 3, title: 'Великий Бог', text: 'слова' },
  { id: 4, title: 'Утро', alternateTitle: 'Великий Бог мой', text: 'слова' },
  { id: 5, title: 'Великое утро', songNumber: '144', text: 'слова' },
  { id: KK + 1, title: 'Великий Бог по-казахски', text: 'слова' },
]
const search = createSongSearch(rows)

describe('searchByTitleFirst — песни по названию впереди', () => {
  it('полное совпадение первым, совпадения в тексте — после всех названий', () => {
    const { songs, titleCount } = search.searchByTitleFirst('великий бог', 8, 'ru')
    const ids = songs.map((s) => s.id)
    expect(ids[0]).toBe(3)
    // Совпало только второе название — после тех, где совпадение видно
    expect(ids.indexOf(4)).toBeGreaterThan(ids.indexOf(2))
    expect(ids.slice(0, titleCount)).toEqual([3, 2, 4])
    expect(ids.indexOf(1)).toBeGreaterThanOrEqual(titleCount)
  })

  it('внутри названий сначала выбранный язык', () => {
    const ru = search.searchByTitleFirst('великий', 8, 'ru')
    expect(ru.songs.slice(0, ru.titleCount).every((s) => s.id < KK)).toBe(true)
    expect(search.searchByTitleFirst('великий бог', 8, 'kk').songs[0].id).toBe(KK + 1)
  })

  it('слова можно не дописывать, но подойти должны все', () => {
    expect(search.searchByTitleFirst('велик бо').titleCount).toBeGreaterThan(0)
    expect(search.searchByTitleFirst('великий пастырь').titleCount).toBe(0)
  })

  it('опечатка находит песню, но выше стихов её не ставит', () => {
    const { songs, titleCount } = search.searchByTitleFirst('виликий')
    expect(songs.length).toBeGreaterThan(0)
    expect(titleCount).toBe(0)
  })

  it('точный номер — тоже наверху; пустой запрос — пусто', () => {
    const byNumber = search.searchByTitleFirst('144')
    expect([byNumber.songs[0].id, byNumber.titleCount]).toEqual([5, 1])
    expect(search.searchByTitleFirst('  ')).toEqual({ songs: [], titleCount: 0 })
  })

  it('воркер передаёт titleCount пульту', () => {
    const backend = createSearchBackend()
    backend.handle({ seq: 0, type: 'set-songs', songs: rows })
    expect(
      backend.handle({ seq: 1, type: 'search', query: 'великий бог', translation: 'RST' }),
    ).toMatchObject({ titleCount: 3 })
  })

  it('выше стихов не больше трёх песен, остальные не теряются и не повторяются', () => {
    const many = createSongSearch(
      Array.from({ length: 6 }, (_, i) => ({ id: i + 1, title: `Ибо так возлюбил ${i}`, text: '-' })),
    )
    const { songs, titleCount } = many.searchByTitleFirst('ибо так возлюбил', 8, 'ru')
    expect(titleCount).toBe(3)
    expect(new Set(songs.map((s) => s.id)).size).toBe(6)
    expect(songs).toHaveLength(6)
  })
})
