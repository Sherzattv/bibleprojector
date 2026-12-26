/** Воркер поиска на телефоне: обёртка над phone-backend и загрузка баз */
import { loadDataFile, loadManifest, type DataManifest } from '../data/cache'
import { createFetchText, createKV } from '../data/cache-store'
import type { BibleDb, SongRow } from '../data/db.svelte'
import { SONG_LANGS } from '../songs/languages'
import { createPhoneBackend, type PhoneSearchRequest } from './phone-backend'

/** Базы лежат рядом с приложением — их же кэширует пульт на компьютере */
const DATA_URL = '/app/data/'

const kv = createKV()
/** На слабой сети 5 МБ едут минуту и дольше — таймаут пульта оборвал бы их */
const FULL_TIMEOUT_MS = 10 * 60_000
const fetchText = createFetchText(FULL_TIMEOUT_MS, 'low')
let manifest: Promise<DataManifest> | null = null

async function file(name: string): Promise<unknown> {
  manifest ??= loadManifest(`${DATA_URL}manifest.json`, kv, fetchText).then(
    (r) => r.manifest,
    () => ({ version: '', files: {} }),
  )
  return loadDataFile(name, DATA_URL + name, await manifest, kv, fetchText)
}

const backend = createPhoneBackend(
  {
    async songs() {
      const all: SongRow[] = []
      for (const { file: name } of SONG_LANGS) all.push(...((await file(name)) as SongRow[]))
      return all
    },
    bible: async (code) => (await file(`${code.toLowerCase()}.json`)) as BibleDb,
  },
  (msg) => self.postMessage(msg),
)

self.onmessage = (e: MessageEvent<PhoneSearchRequest>) => void backend.handle(e.data)
