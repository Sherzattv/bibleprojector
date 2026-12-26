/**
 * Комната: кто подключён к экрану, кого пускать и что сейчас в эфире.
 * Логика без Cloudflare API — хранилище и сокеты приходят снаружи, поэтому
 * проверяется обычными тестами (tests/remote/room-core.test.ts). Обёртка —
 * worker/room.ts.
 *
 * Правила доступа. QR-код на большом экране видит весь зал, поэтому:
 * - код одноразовый и исчезает, как только подключился первый телефон;
 * - кто пришёл по уже использованному коду, ждёт разрешения хозяина;
 * - хозяин может сам показать код помощнику со своего телефона;
 * - человек, который стоит у экрана, может забрать управление новым кодом:
 *   так выручают, если телефон хозяина разрядился или код успел взять чужой.
 */
import {
  CLOSE,
  newCode,
  parseMessage,
  randomId,
  type Air,
  type Credentials,
  type PhoneInfo,
  type ScreenInfo,
  type SimpleReason,
  type ToPhone,
  type ToScreen,
} from './protocol'

/** Синхронное хранилище комнаты */
export interface RoomStore {
  get(key: string): unknown
  put(key: string, value: unknown): void
  clear(): void
}

/** Что известно о соединении; переживает сон комнаты вместе с сокетом */
export interface PeerInfo {
  role: 'screen' | 'phone' | 'asking'
  /** Для пульта — id телефона, для ожидающего — id просьбы */
  id: string
  name?: string
  /** Ключ ожидающего: с ним он войдёт, если хозяин разрешит */
  key?: string
  mode?: 'full' | 'simple'
  why?: SimpleReason
}

export interface Peer {
  info: PeerInfo | null
  setInfo(info: PeerInfo): void
  send(data: string): void
  close(code: number, reason: string): void
  /** Когда соединение последний раз подавало признаки жизни; null — неизвестно */
  lastSeen(): number | null
}

interface Phone {
  id: string
  key: string
  name: string
  owner: boolean
}

interface RoomState {
  screenKey: string | null
  /** Пульт на компьютере открыл комнату сам — экран у него свой */
  host: string | null
  /** Код, который сейчас показывает экран */
  code: string | null
  /** Использованные коды: по ним можно только попросить разрешения */
  spent: string[]
  invites: Array<{ code: string; until: number }>
  phones: Phone[]
  /** Сколько раз хозяин отказал подряд — потом просьбы не доходят вовсе */
  refusals: number
}

interface AirState {
  rev: number
  seen: number
  air: Air | null
  session: unknown
}

export const MAX_PHONES = 6
export const MAX_ASKING = 3
export const MAX_REFUSALS = 3
export const INVITE_MS = 10 * 60_000
/** Комната живёт сутки после последнего действия */
export const ROOM_TTL_MS = 24 * 3600_000
/** Молчит дольше — соединения уже нет, хотя закрытия мы не видели */
export const STALE_MS = 75_000

const EMPTY_AIR: AirState = { rev: 0, seen: 0, air: null, session: null }

export class RoomCore {
  private room: RoomState | null
  private air: AirState

  constructor(
    private store: RoomStore,
    private peers: () => Peer[],
    private now: () => number = () => Date.now(),
    /** Код показывают — пора выдать к нему цифры; ответ придёт в short() */
    private onCode: (code: string, ms?: number) => void = () => {},
  ) {
    this.room = (store.get('room') as RoomState | undefined) ?? null
    const air = (store.get('air') as AirState | undefined) ?? EMPTY_AIR
    this.air = { ...air, seen: (store.get('seen') as number | undefined) ?? air.seen }
  }

  get exists(): boolean {
    return this.room !== null
  }

  // ── Вход ─────────────────────────────────────────────

  connect(peer: Peer, who: Credentials, name: string): void {
    if (who.role === 'screen') return this.connectScreen(peer, who.key)
    if (who.role === 'host' && !this.room) {
      const id = randomId(6)
      this.room = {
        ...this.blankRoom(),
        host: id,
        phones: [{ id, key: who.key, name: 'Компьютер', owner: true }],
      }
      this.saveRoom()
    }
    if (!this.room) return peer.close(CLOSE.noRoom, 'no room')
    // Свежий код с экрана важнее старого знакомства: человек у экрана забирает
    // управление, даже если это телефон, который уже был помощником
    if (who.role === 'join' && who.code === this.room.code) {
      return this.join(peer, who.key, who.code, name)
    }
    const known = this.room.phones.find((p) => p.key === who.key)
    // Телефон повторяет вход с кодом, если ответ на первый потерялся в сети:
    // он уже записан под своим ключом, второй раз код не нужен
    if (known) return this.welcome(peer, known)
    if (who.role !== 'join') return peer.close(CLOSE.gone, 'gone')
    this.join(peer, who.key, who.code, name)
  }

  private connectScreen(peer: Peer, key: string): void {
    if (!this.room) {
      this.room = { ...this.blankRoom(), screenKey: key, code: newCode() }
      this.saveRoom()
    }
    if (this.room.screenKey !== key) return peer.close(CLOSE.gone, 'not this screen')
    peer.setInfo({ role: 'screen', id: 'screen' })
    this.tell(peer, {
      t: 'room',
      now: this.now(),
      code: this.room.code,
      paired: this.room.phones.length > 0,
      rev: this.air.rev,
      air: this.air.air,
    })
    if (this.room.code) this.onCode(this.room.code)
    this.tellScreenStatus()
  }

  /** Цифры к коду готовы: экрану — к его коду, хозяину — к коду помощника */
  short(code: string, short: string, until: number): void {
    const { room } = this
    if (!room) return
    if (room.code === code) this.tellScreens({ t: 'short', code, short, until })
    else if (room.invites.some((i) => i.code === code)) {
      const owner = room.phones.find((p) => p.owner)?.id
      for (const p of this.phonePeers()) {
        if (p.info!.id === owner) this.tell(p, { t: 'short', code, short })
      }
    }
  }

  private join(peer: Peer, key: string, code: string, name: string): void {
    const room = this.room!
    const byCode = room.code === code
    const invite = room.invites.find((i) => i.code === code && i.until > this.now())
    if (byCode || invite) {
      const phone: Phone = { id: randomId(6), key, name, owner: byCode }
      if (byCode) {
        // Код с экрана — это всегда новый хозяин. Прежние пульты уходят:
        // либо их ещё не было, либо управление забирают у экрана осознанно
        this.dropPhones(CLOSE.gone)
        room.code = null
      } else if (room.phones.length >= MAX_PHONES) {
        return peer.close(CLOSE.full, 'full')
      }
      room.invites = room.invites.filter((i) => i.code !== code)
      room.spent = [code, ...room.spent].slice(0, 10)
      room.phones.push(phone)
      room.refusals = 0
      this.saveRoom()
      this.welcome(peer, phone)
      if (byCode) this.tellScreens({ t: 'code', code: null, paired: true, name })
      return
    }
    if (!room.spent.includes(code) || room.refusals >= MAX_REFUSALS) {
      return peer.close(CLOSE.badCode, 'code')
    }
    if (this.asking().length >= MAX_ASKING) return peer.close(CLOSE.full, 'busy')
    peer.setInfo({ role: 'asking', id: randomId(6), key, name })
    this.tell(peer, { t: 'wait' })
    this.tellAsks()
  }

  private welcome(peer: Peer, phone: Phone): void {
    // Тот же пульт в другой вкладке или полумёртвое старое соединение
    for (const other of this.peers()) {
      if (other !== peer && other.info?.role === 'phone' && other.info.id === phone.id) {
        other.close(CLOSE.replaced, 'replaced')
      }
    }
    peer.setInfo({ role: 'phone', id: phone.id })
    this.tell(peer, {
      t: 'hi',
      id: phone.id,
      owner: phone.owner,
      now: this.now(),
      rev: this.air.rev,
      seen: this.air.seen,
      air: this.air.air,
      session: this.air.session,
      screen: this.screenStatus(),
      phones: this.phoneList(),
      asks: phone.owner ? this.askList() : [],
    })
    this.tellPhones(peer)
    if (this.room!.host) this.tellScreenStatus(peer)
  }

  // ── Сообщения ────────────────────────────────────────

  message(peer: Peer, raw: unknown): void {
    const msg = parseMessage(raw)
    const info = peer.info
    if (!msg || !info || !this.room) return
    if (info.role === 'screen') return this.fromScreen(peer, info, msg)
    if (info.role !== 'phone') return
    const phone = this.room.phones.find((p) => p.id === info.id)
    if (!phone) return peer.close(CLOSE.gone, 'gone')

    if (msg.t === 'put') this.put(peer, msg)
    else if (msg.t === 'leave') this.leave(phone)
    else if (msg.t === 'full') this.tellScreens({ t: 'full' })
    else if (!phone.owner) return
    else if (msg.t === 'answer') this.answer(String(msg.id), msg.ok === true)
    else if (msg.t === 'invite') this.invite(peer)
    else if (msg.t === 'kick') this.kick(String(msg.id), phone)
    else if (msg.t === 'end') this.reset()
  }

  private fromScreen(peer: Peer, info: PeerInfo, msg: { t: string; [k: string]: unknown }): void {
    const room = this.room!
    if (msg.t === 'mode') {
      const why = (['old', 'slow', 'chosen'] as const).find((w) => w === msg.why)
      peer.setInfo({
        role: info.role,
        id: info.id,
        mode: msg.mode === 'full' ? 'full' : 'simple',
        ...(why ? { why } : {}),
      })
      this.tellScreenStatus()
    } else if (msg.t === 'seen' && typeof msg.rev === 'number') {
      if (msg.rev <= this.air.seen || msg.rev > this.air.rev) return
      this.air.seen = msg.rev
      this.tellAllPhones({ t: 'seen', rev: msg.rev })
      this.store.put('seen', msg.rev)
    } else if (msg.t === 'short') {
      if (room.code) this.onCode(room.code)
    } else if (msg.t === 'code') {
      if (msg.on === true) room.code ??= newCode()
      else if (room.phones.length) room.code = null
      this.saveRoom()
      this.tellScreens({ t: 'code', code: room.code, paired: room.phones.length > 0 })
      if (room.code) this.onCode(room.code)
    }
  }

  private put(peer: Peer, msg: { [k: string]: unknown }): void {
    const air = msg.air as Partial<Air> | undefined
    if (!air || typeof air !== 'object' || !air.content || typeof air.content !== 'object') return
    this.dropStale()
    this.air = {
      rev: this.air.rev + 1,
      seen: this.air.seen,
      air: { content: air.content, settings: air.settings ?? null },
      session: msg.session ?? null,
    }
    const { rev } = this.air
    // Слайд — на экран раньше записи: Durable Object придерживает всё, что
    // отправлено после неё, пока диск не подтвердит, а зал ждать не должен.
    // «Принято» телефону — после: до него он считает слайд неотправленным и
    // повторит, если запись не удалась
    this.tellScreens({ t: 'air', rev, air: this.air.air })
    this.tellAllPhones({ t: 'sync', rev, air: this.air.air!, session: this.air.session }, peer)
    this.store.put('air', this.air)
    this.tell(peer, { t: 'ok', n: Number(msg.n) || 0, rev })
  }

  private answer(id: string, ok: boolean): void {
    const room = this.room!
    const peer = this.asking().find((p) => p.info?.id === id)
    if (!peer) return this.tellAsks()
    const { key, name } = peer.info!
    if (ok && key && room.phones.length < MAX_PHONES) {
      const phone: Phone = { id: randomId(6), key, name: name ?? 'Телефон', owner: false }
      room.phones.push(phone)
      room.refusals = 0
      this.saveRoom()
      this.welcome(peer, phone)
    } else {
      if (!ok) room.refusals++
      this.saveRoom()
      peer.setInfo({ role: 'asking', id: '' })
      peer.close(ok ? CLOSE.full : CLOSE.refused, 'refused')
    }
    this.tellAsks()
  }

  private invite(peer: Peer): void {
    const room = this.room!
    const invite = { code: newCode(), until: this.now() + INVITE_MS }
    room.invites = [...room.invites.filter((i) => i.until > this.now()), invite].slice(-3)
    this.saveRoom()
    this.tell(peer, { t: 'invite', ...invite })
    this.onCode(invite.code, INVITE_MS)
  }

  private kick(id: string, by: Phone): void {
    if (id === by.id) return
    this.removePhone(id, CLOSE.gone)
    this.tellPhones()
  }

  private leave(phone: Phone): void {
    const room = this.room!
    this.removePhone(phone.id, CLOSE.gone)
    if (!room.phones.length) return this.reset()
    if (phone.owner) {
      room.phones[0].owner = true
      this.saveRoom()
      this.tellAsks()
    }
    this.tellPhones()
  }

  /** Все пульты уходят, экран снова показывает QR-код */
  private reset(): void {
    const room = this.room!
    this.dropPhones(CLOSE.gone)
    for (const p of this.asking()) p.close(CLOSE.noRoom, 'ended')
    if (!room.screenKey) return this.expire()
    this.air = { ...EMPTY_AIR, rev: this.air.rev + 1 }
    this.store.put('air', this.air)
    Object.assign(room, { code: newCode(), spent: [], invites: [], refusals: 0 })
    this.saveRoom()
    this.tellScreens({ t: 'air', rev: this.air.rev, air: null })
    this.tellScreens({ t: 'code', code: room.code, paired: false })
    this.onCode(room.code!)
  }

  // ── Уход и срок жизни ────────────────────────────────

  /** Соединение закрылось; peer в списке peers() быть уже не должен */
  disconnected(info: PeerInfo | null): void {
    if (!this.room || !info) return
    if (info.role === 'screen') this.tellScreenStatus()
    else if (info.role === 'asking') this.tellAsks()
    else {
      this.tellPhones()
      if (info.id === this.room.host) this.tellScreenStatus()
    }
  }

  /** Срок вышел: всё забыть. Экран сам откроет новую комнату с новым кодом */
  expire(): void {
    this.room = null
    this.air = { ...EMPTY_AIR }
    this.store.clear()
    for (const p of this.peers()) p.close(CLOSE.noRoom, 'expired')
  }

  // ── Внутреннее ───────────────────────────────────────

  private blankRoom(): RoomState {
    return { screenKey: null, host: null, code: null, spent: [], invites: [], phones: [], refusals: 0 }
  }

  private saveRoom(): void {
    this.store.put('room', this.room)
  }

  private removePhone(id: string, code: number): void {
    const room = this.room!
    room.phones = room.phones.filter((p) => p.id !== id)
    this.saveRoom()
    for (const p of this.phonePeers()) if (p.info!.id === id) p.close(code, 'removed')
  }

  private dropPhones(code: number): void {
    const room = this.room!
    room.phones = []
    for (const p of this.phonePeers()) p.close(code, 'removed')
  }

  /** Телевизор выдернули из розетки: закрытия нет, но и признаков жизни тоже */
  private dropStale(): void {
    let changed = false
    for (const p of this.peers()) {
      if (p.info?.role !== 'screen') continue
      const seen = p.lastSeen()
      if (seen !== null && this.now() - seen > STALE_MS) {
        p.close(1001, 'stale')
        changed = true
      }
    }
    if (changed) this.tellScreenStatus()
  }

  private phonePeers(): Peer[] {
    return this.peers().filter((p) => p.info?.role === 'phone')
  }
  private asking(): Peer[] {
    return this.peers().filter((p) => p.info?.role === 'asking' && p.info.id !== '')
  }

  private phoneList(): PhoneInfo[] {
    const online = new Set(this.phonePeers().map((p) => p.info!.id))
    return this.room!.phones.map(({ id, name, owner }) => ({
      id,
      name,
      owner,
      online: online.has(id),
    }))
  }

  private askList() {
    return this.asking().map((p) => ({ id: p.info!.id, name: p.info!.name ?? 'Телефон' }))
  }

  private screenStatus(): ScreenInfo {
    const { host } = this.room!
    if (host) {
      return { online: this.phonePeers().some((p) => p.info!.id === host), mode: 'computer' }
    }
    const screens = this.peers().filter((p) => p.info?.role === 'screen')
    const info = screens[0]?.info
    return {
      online: screens.length > 0,
      mode: info?.mode ?? null,
      ...(info?.why ? { why: info.why } : {}),
    }
  }

  private tell(peer: Peer, msg: ToPhone | ToScreen): void {
    peer.send(JSON.stringify(msg))
  }
  private tellScreens(msg: ToScreen): void {
    for (const p of this.peers()) if (p.info?.role === 'screen') this.tell(p, msg)
  }
  private tellAllPhones(msg: ToPhone, except?: Peer): void {
    for (const p of this.phonePeers()) if (p !== except) this.tell(p, msg)
  }
  private tellPhones(except?: Peer): void {
    const phones = this.phoneList()
    for (const p of this.phonePeers()) {
      if (p === except) continue
      this.tell(p, { t: 'phones', phones, owner: phones.some((x) => x.owner && x.id === p.info!.id) })
    }
  }
  private tellScreenStatus(except?: Peer): void {
    this.tellAllPhones({ t: 'screen', screen: this.screenStatus() }, except)
  }
  private tellAsks(): void {
    const owner = this.room!.phones.find((p) => p.owner)?.id
    for (const p of this.phonePeers()) {
      if (p.info!.id === owner) this.tell(p, { t: 'asks', asks: this.askList() })
    }
  }
}
