/**
 * Короткий код с экрана: шесть цифр вместо QR, когда камера не помогает.
 * Шесть цифр легко перебрать, поэтому код живёт недолго, а неверные попытки
 * считаются — и у каждого адреса, и по всем сразу. Код ведёт ровно туда же,
 * куда QR: правила доступа (первый — хозяин, второй — с его разрешения)
 * дальше проверяет комната. Покрыто tests/remote/lobby-core.test.ts.
 */
import type { RoomStore } from './room-core'

export const SHORT_MS = 15 * 60_000
/** Окно, за которое считаются неверные попытки */
export const TRY_WINDOW_MS = 10 * 60_000
/** С одного адреса: за общим Wi-Fi церкви сидит весь зал, но ошибаются единицы */
export const TRIES_PER_ADDRESS = 8
/** Со всех адресов: дальше короткие коды молчат до конца окна, QR работает */
export const TRIES_TOTAL = 300

interface Entry {
  room: string
  code: string
  until: number
}
interface Tries {
  since: number
  total: number
  by: Record<string, number>
}

export type Resolved =
  | { status: 'ok'; room: string; code: string }
  | { status: 'wrong' }
  | { status: 'limited' }

export const isShort = (v: unknown): v is string => typeof v === 'string' && /^\d{6}$/.test(v)

function randomShort(): string {
  // Отбрасываем хвост диапазона, чтобы все коды были равновероятны
  const limit = Math.floor(2 ** 32 / 1_000_000) * 1_000_000
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1))
    if (n < limit) return String(n % 1_000_000).padStart(6, '0')
  }
}

export class LobbyCore {
  constructor(
    private store: RoomStore,
    private now: () => number = () => Date.now(),
    private random: () => string = randomShort,
  ) {}

  private live(): Record<string, Entry> {
    const all = (this.store.get('codes') as Record<string, Entry> | undefined) ?? {}
    const now = this.now()
    return Object.fromEntries(Object.entries(all).filter(([, e]) => e.until > now))
  }

  /** Выдать цифры; для того же кода — те же цифры, срок продлевается */
  issue(room: string, code: string, ms: number = SHORT_MS): { short: string; until: number } {
    const codes = this.live()
    let short = Object.keys(codes).find((k) => codes[k].room === room && codes[k].code === code)
    while (!short || (codes[short] && codes[short].room !== room)) short = this.random()
    const until = this.now() + ms
    codes[short] = { room, code, until }
    this.store.put('codes', codes)
    return { short, until }
  }

  resolve(short: string, address: string): Resolved {
    const now = this.now()
    const saved = this.store.get('tries') as Tries | undefined
    const tries: Tries =
      saved && now - saved.since < TRY_WINDOW_MS ? saved : { since: now, total: 0, by: {} }
    if (tries.total >= TRIES_TOTAL || (tries.by[address] ?? 0) >= TRIES_PER_ADDRESS) {
      return { status: 'limited' }
    }
    const entry = isShort(short) ? this.live()[short] : undefined
    if (entry) return { status: 'ok', room: entry.room, code: entry.code }
    tries.total++
    tries.by[address] = (tries.by[address] ?? 0) + 1
    this.store.put('tries', tries)
    return { status: 'wrong' }
  }

  /** Убрать отжившее; когда пусто, стирается и счётчик попыток */
  sweep(): number | null {
    const codes = this.live()
    const next = Object.values(codes).map((e) => e.until)
    if (!next.length) {
      this.store.clear()
      return null
    }
    this.store.put('codes', codes)
    return Math.min(...next)
  }
}
