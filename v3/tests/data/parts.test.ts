import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DataStore } from '../../src/lib/data/db.svelte'
import { PartsStore, type PartsIndex } from '../../src/lib/data/parts.svelte'
import { createMemoryStore } from '../../src/lib/utils/storage'

const index: PartsIndex = {
  v: 1,
  bibles: {
    RST: { 43: { file: 'rst-43.json', chapters: [[3, 16], [4, [1, 3]]] } },
    KTB: { 43: { file: 'ktb-43.json', chapters: [[3, 16]] } },
  },
  songs: {
    ru: { catalog: 'ru.json', perPart: 2, parts: ['ru-0.json', 'ru-1.json'] },
    kk: { catalog: 'kk.json', perPart: 2, parts: ['kk-0.json'] },
    ky: { catalog: 'ky.json', perPart: 2, parts: [] },
  },
}
const files: Record<string, unknown> = {
  'parts.json': index,
  'rst-43.json': { BookId: 43, Chapters: [{ ChapterId: 3, Verses: [{ VerseId: 16, Text: 'Ибо' }] }] },
  'ru.json': [
    [1, 'А', '10', null],
    [2, 'Б', null, 'Б2'],
    [3, 'В', null, null],
  ],
  'ru-1.json': [{ id: 3, title: 'В', text: 'слова' }],
  'kk.json': [[1_000_001, 'Қ', null, null]],
  'ky.json': [],
}

let data: DataStore
let parts: PartsStore
let net: ReturnType<typeof vi.fn<(url: string) => Promise<string>>>

beforeEach(() => {
  data = new DataStore(createMemoryStore())
  net = vi.fn(async (url: string) => {
    const name = url.replace('/d/', '').replace('parts/', '')
    if (!(name in files)) throw new Error(`HTTP 404: ${name}`)
    return JSON.stringify(files[name])
  })
  parts = new PartsStore(data, '/d/', net, async () => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('базы частями', () => {
  it('пульт готов сразу после списка частей, без единой базы', async () => {
    await parts.start()
    expect(data.status).toBe('ready')
    expect(net).toHaveBeenCalledTimes(1)
    expect(parts.verses('RST', 'JHN', 4)).toEqual([1, 3])
    expect(parts.verses('RST', 'JHN', 3)).toHaveLength(16)
    expect(parts.chapters('RST', 'JHN')).toEqual([3, 4])
    expect(parts.verses('RST', 'GEN', 1)).toEqual([])
  })

  it('стих тянет одну книгу, и только один раз', async () => {
    const both = await Promise.all([parts.ensureBook('RST', 'JHN'), parts.ensureBook('RST', 'JHN')])
    expect(both).toEqual([true, true])
    expect(await parts.ensureBook('RST', 'JHN')).toBe(true)
    expect(net.mock.calls.filter(([u]) => u.endsWith('rst-43.json'))).toHaveLength(1)
    expect(data.bibles.RST.Books).toHaveLength(1)
    expect(data.bibles.KTB.Books).toHaveLength(0)
  })

  it('песня тянет каталог и свою пачку', async () => {
    expect(await parts.ensureSong(3)).toBe(true)
    expect(data.songsById.get(3)?.text).toBe('слова')
    expect(data.songsById.get(2)).toEqual({ id: 2, title: 'Б', text: '', alternateTitle: 'Б2' })
    expect(net.mock.calls.map(([u]) => u)).not.toContain('/d/parts/ru-0.json')
  })

  it('что уже есть в телефоне целиком, из сети не тянет', async () => {
    parts.local = {
      song: async (id) => (id === 2 ? { id: 2, title: 'Б', text: 'из воркера' } : null),
      book: async (tr) => (tr === 'RST' ? (files['rst-43.json'] as never) : null),
    }
    expect(await parts.ensureSong(2)).toBe(true)
    expect(data.songsById.get(2)?.text).toBe('из воркера')
    expect(await parts.ensureBook('RST', 'JHN')).toBe(true)
    // Чего там нет — обычным путём
    expect(await parts.ensureSong(3)).toBe(true)
    const asked = net.mock.calls.map(([u]) => u)
    expect(asked).not.toContain('/d/parts/rst-43.json')
    expect(asked).toContain('/d/parts/ru-1.json')
  })

  it('чего нет — честное false, пульт жив', async () => {
    expect(await parts.ensureSong(99)).toBe(false)
    expect(await parts.ensureBook('RST', 'GEN')).toBe(false)
    expect(await parts.ensureBook('KTB', 'JHN')).toBe(false)
  })

  it('моргнула сеть — часть догружается повтором', async () => {
    await parts.start()
    net.mockRejectedValueOnce(new Error('сеть'))
    expect(await parts.ensureBook('RST', 'JHN')).toBe(true)
  })

  it('каталог не загрузился — видно в статусе, повтор чинит', async () => {
    const saved = files['ru.json']
    delete files['ru.json']
    await parts.loadCatalog('ru')
    expect(data.songStatus.ru).toBe('error')
    files['ru.json'] = saved
    await parts.loadCatalog('ru')
    expect(data.songStatus.ru).toBe('ready')
    expect(data.songsByLang.ru).toHaveLength(3)
  })
})
