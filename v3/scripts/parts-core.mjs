/**
 * Базы частями для телефона: книга перевода — отдельный файл, песни — пачками
 * по SONGS_PER_PART, плюс лёгкий каталог (номер и название). Телефону для
 * стиха хватает одной книги (~24 КБ сжатыми), а не всего перевода (1,6 МБ).
 *
 * Имя файла содержит его хэш: такие файлы кэшируются навсегда, а после
 * обновления данных меняются имена. Список имён — parts.json рядом с папкой:
 * он единственный меняется под тем же именем.
 * Читает его src/lib/data/parts.ts; покрыто tests/scripts/parts.test.ts.
 */
import { hashContent } from './convert-core.mjs'

export const SONGS_PER_PART = 100

/**
 * Стихи главы: число n, если это ровно 1…n, иначе — номера списком
 * (в некоторых переводах стихи объединены или пропущены)
 * @param {{Verses: Array<{VerseId: number}>}} chapter
 * @returns {number | number[]}
 */
export function chapterVerses(chapter) {
  const ids = chapter.Verses.map((v) => v.VerseId)
  return ids.every((id, i) => id === i + 1) ? ids.length : ids
}

/**
 * @param {Record<string, {Books: Array}>} bibles — код перевода → база
 * @param {Record<string, Array>} songsByLang — язык → песни
 * @returns {{index: object, files: Record<string, string>}} files — имя → содержимое
 */
export function buildParts(bibles, songsByLang) {
  const files = {}
  const add = (stem, value) => {
    const content = JSON.stringify(value)
    const name = `${stem}.${hashContent(content)}.json`
    files[name] = content
    return name
  }

  const index = { v: 1, bibles: {}, songs: {} }
  for (const [code, db] of Object.entries(bibles)) {
    index.bibles[code] = Object.fromEntries(
      db.Books.map((book) => [
        book.BookId,
        {
          file: add(`${code.toLowerCase()}-${book.BookId}`, book),
          // [номер главы, стихи]: сетка глав и стихов рисуется без самой книги
          chapters: book.Chapters.map((c) => [c.ChapterId, chapterVerses(c)]),
        },
      ]),
    )
  }
  for (const [lang, songs] of Object.entries(songsByLang)) {
    const parts = []
    for (let i = 0; i < songs.length; i += SONGS_PER_PART) {
      parts.push(add(`songs-${lang}-${i / SONGS_PER_PART}`, songs.slice(i, i + SONGS_PER_PART)))
    }
    index.songs[lang] = {
      // Порядок тот же, что в частях: место песни в каталоге даёт номер части
      catalog: add(
        `songs-${lang}`,
        songs.map((s) => [s.id, s.title, s.songNumber ?? null, s.alternateTitle ?? null]),
      ),
      perPart: SONGS_PER_PART,
      parts,
    }
  }
  return { index, files }
}
