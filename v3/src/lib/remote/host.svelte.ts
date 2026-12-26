/**
 * Телефон рядом с пультом на компьютере: компьютер сам открывает комнату и
 * показывает код у себя — зал его не видит. Дальше оба пульта равны: видят
 * одно и то же, выполняется последнее нажатие. Экран остаётся за компьютером
 * и работает без интернета, как раньше.
 *
 * Модуль грузится только по нажатию кнопки: пульту без телефона он не нужен.
 */
import { data } from '../data/db.svelte'
import { projSettings } from '../projection/settings.svelte'
import { currentContent } from '../projector/sync.svelte'
import { asRecord, createBrowserStore, readJson, writeJson } from '../utils/storage'
import { RemoteControl } from './control.svelte'
import { CLOSE, isKey, isRoomId, newKey, newRoomId, pairingUrl, roomSocketUrl } from './protocol'

export const HOST_KEY = 'bp-host'

export class PhoneHost {
  control = $state.raw<RemoteControl | null>(null)
  private room = ''
  private store = createBrowserStore()

  /** Открыть комнату; после перезагрузки пульта — вернуться в прежнюю */
  start(): void {
    if (this.control) return
    const saved = asRecord(readJson(this.store, HOST_KEY))
    const known = isRoomId(saved.room) && isKey(saved.key)
    this.room = known ? (saved.room as string) : newRoomId()
    const key = known ? (saved.key as string) : newKey()
    writeJson(this.store, HOST_KEY, { room: this.room, key })
    const control = new RemoteControl({
      url: roomSocketUrl(location.origin, this.room),
      credentials: { role: 'host', key },
      // На компьютере базы загружены целиком: догружать нечего
      ensure: async (source, translation) =>
        source.kind !== 'bible' || Boolean(data.bibles[translation]),
      air: () => ({ content: currentContent(), settings: projSettings.snapshot() }),
    })
    this.control = control
    control.start()
  }

  /** Ссылка для QR-кода, пока код действует */
  get url(): string | null {
    const invite = this.control?.invite
    return invite ? pairingUrl(location.origin, this.room, invite.code) : null
  }

  /** Отпустить все телефоны и закрыть комнату */
  stop(): void {
    this.control?.disconnect()
    this.forget()
  }

  /** Комната закрылась сама (прошли сутки) — в следующий раз откроем новую */
  forget(): void {
    if (this.control?.refused === CLOSE.replaced) return
    this.control?.stop()
    this.control = null
    this.store.remove(HOST_KEY)
  }
}

export const phoneHost = new PhoneHost()
