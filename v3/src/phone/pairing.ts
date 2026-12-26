/** Какой экран и под каким ключом: из QR-кода, из адреса или из прошлого раза */
import { isKey, isRoomId, newKey, parsePairing } from '../lib/remote/protocol'
import { asRecord, createBrowserStore, readJson, writeJson, type TextStore } from '../lib/utils/storage'

const KEY = 'bp-remote'

export interface Pairing {
  room: string
  key: string
  /** Код из QR; null — телефон уже подключали */
  code: string | null
  /** Порядок служения чужой: свой, собранный в этом телефоне, не перезаписывать */
  borrowed: boolean
}

/**
 * Запуск из Telegram: ссылка t.me/<бот>/<приложение>?startapp=<комната><код>
 * открывает эту же страницу, а строка приезжает параметром. Когда бот
 * появится, менять здесь будет нечего.
 */
export function telegramStart(search: string, hash: string): string {
  const from = (text: string) =>
    new URLSearchParams(text.replace(/^[?#]/, '')).get('tgWebAppStartParam')
  return from(search) ?? from(hash) ?? ''
}

export function readPairing(hash: string, store: TextStore = createBrowserStore()): Pairing | null {
  const saved = asRecord(readJson(store, KEY))
  const known =
    isRoomId(saved.room) && isKey(saved.key)
      ? { room: saved.room, key: saved.key, borrowed: saved.borrowed === true }
      : null
  const link = parsePairing(hash)
  if (!link) return known ? { ...known, code: null } : null
  if (known?.room === link.room) return { ...known, code: link.code }
  // Без кода и без ключа в чужую комнату не войти
  if (!link.code) return null
  const pairing = { room: link.room, key: newKey(), code: link.code, borrowed: false }
  // Ключ пишем до входа: если ответ потеряется в сети, повтор узнают по нему
  writeJson(store, KEY, { room: pairing.room, key: pairing.key })
  return pairing
}

export function markBorrowed(p: Pairing, store: TextStore = createBrowserStore()): void {
  writeJson(store, KEY, { room: p.room, key: p.key, borrowed: true })
}

export function forgetPairing(store: TextStore = createBrowserStore()): void {
  store.remove(KEY)
}
