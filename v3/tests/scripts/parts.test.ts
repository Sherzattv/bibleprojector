import { describe, expect, it } from 'vitest'
import { SONGS_PER_PART, buildParts, chapterVerses } from '../../scripts/parts-core.mjs'

const chapter = (id: number, verses: number[]) => ({
  ChapterId: id,
  Verses: verses.map((VerseId) => ({ VerseId, Text: `текст ${VerseId}` })),
})
const bible = { Books: [{ BookId: 43, Chapters: [chapter(1, [1, 2, 3]), chapter(2, [1, 3])] }] }
const songs = Array.from({ length: SONGS_PER_PART + 1 }, (_, i) => ({
  id: i + 1,
  title: `Песня ${i + 1}`,
  text: 'Слова',
  ...(i === 0 ? { songNumber: '7', alternateTitle: 'Иначе' } : {}),
}))

describe('части для телефона', () => {
  const { index, files } = buildParts({ RST: bible }, { ru: songs }) as {
    index: {
      bibles: Record<string, Record<string, { file: string; chapters: unknown }>>
      songs: Record<string, { catalog: string; perPart: number; parts: string[] }>
    }
    files: Record<string, string>
  }

  it('сплошные стихи — числом, с пропусками — списком', () => {
    expect(chapterVerses(chapter(1, [1, 2, 3]))).toBe(3)
    expect(chapterVerses(chapter(1, [1, 3]))).toEqual([1, 3])
    expect(index.bibles.RST[43].chapters).toEqual([
      [1, 3],
      [2, [1, 3]],
    ])
  })

  it('книга лежит целиком под именем с хэшем', () => {
    const { file } = index.bibles.RST[43]
    expect(file).toMatch(/^rst-43\.[0-9a-f]{16}\.json$/)
    expect(JSON.parse(files[file])).toEqual(bible.Books[0])
  })

  it('место песни в каталоге даёт номер части', () => {
    const { catalog, perPart, parts } = index.songs.ru
    const rows = JSON.parse(files[catalog]) as Array<[number, string, string | null, string | null]>
    expect(rows[0]).toEqual([1, 'Песня 1', '7', 'Иначе'])
    expect(parts).toHaveLength(2)
    rows.forEach(([id], i) => {
      const part = JSON.parse(files[parts[Math.floor(i / perPart)]]) as Array<{ id: number }>
      expect(part[i % perPart].id).toBe(id)
    })
  })

  it('меняются данные — меняется имя файла', () => {
    const next = buildParts({}, { ru: [{ ...songs[0], text: 'Другие слова' }] })
    expect((next.index as typeof index).songs.ru.parts[0]).not.toBe(index.songs.ru.parts[0])
  })
})
