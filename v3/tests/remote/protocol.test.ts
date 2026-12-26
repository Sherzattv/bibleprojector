import { describe, expect, it } from 'vitest'
import {
  CLOSE,
  credentialProtocols,
  deviceName,
  isCode,
  isKey,
  isRoomId,
  newCode,
  newKey,
  newRoomId,
  pairingUrl,
  publicOrigin,
  parseCredentials,
  parseMessage,
  parsePairing,
  roomSocketUrl,
} from '../../src/lib/remote/protocol'

describe('идентификаторы', () => {
  it('комната и ключ — 128 случайных бит, код — 48', () => {
    expect(isRoomId(newRoomId())).toBe(true)
    expect(isKey(newKey())).toBe(true)
    expect(isCode(newCode())).toBe(true)
    expect(new Set(Array.from({ length: 200 }, newRoomId)).size).toBe(200)
  })
})

describe('ссылка из QR-кода', () => {
  it('собирается и разбирается обратно', () => {
    const room = newRoomId()
    const code = newCode()
    const url = new URL(pairingUrl('https://bibleprojector.kz', room, code))
    expect(url.pathname).toBe('/p/')
    // Секреты — только после «#»: на сервер эта часть адреса не уходит
    expect(url.search).toBe('')
    expect(parsePairing(url.hash)).toEqual({ room, code })
  })

  it('помещается в небольшой QR: 62 байта — предел версии 4 с запасом M', () => {
    expect(pairingUrl('https://bibleprojector.kz', newRoomId(), newCode()).length).toBeLessThanOrEqual(62)
  })

  it('с http-страницы телевизора телефон попадает на https, в локальной сети — как есть', () => {
    expect(publicOrigin('http://bibleprojector.kz')).toBe('https://bibleprojector.kz')
    expect(publicOrigin('https://bibleprojector.kz')).toBe('https://bibleprojector.kz')
    expect(publicOrigin('http://192.168.1.5:8791')).toBe('http://192.168.1.5:8791')
    expect(publicOrigin('http://localhost:5173')).toBe('http://localhost:5173')
  })

  it('без кода — возврат в знакомую комнату; мусор — не ссылка', () => {
    const room = newRoomId()
    expect(parsePairing(`#${room}`)).toEqual({ room, code: null })
    expect(parsePairing(`#${room}!!`)).toEqual({ room, code: null })
    expect(parsePairing('#display')).toBeNull()
    expect(parsePairing('')).toBeNull()
  })
})

describe('вход', () => {
  const key = newKey()
  const code = newCode()

  it('ключи едут в заголовке и читаются обратно', () => {
    for (const c of [
      { role: 'screen', key },
      { role: 'phone', key },
      { role: 'host', key },
      { role: 'join', key, code },
    ] as const) {
      expect(parseCredentials(credentialProtocols(c).join(', '))).toEqual(c)
    }
  })

  it('чужая версия, битый ключ и join без кода не проходят', () => {
    expect(parseCredentials(null)).toBeNull()
    expect(parseCredentials(`bp0, k.${key}`)).toBeNull()
    expect(parseCredentials('bp1, k.short')).toBeNull()
    expect(parseCredentials(`bp1, j.${key}`)).toBeNull()
    expect(parseCredentials(`bp1, x.${key}`)).toBeNull()
  })

  it('адрес сокета повторяет схему страницы', () => {
    expect(roomSocketUrl('https://a.kz', 'R')).toBe('wss://a.kz/api/room/R')
    expect(roomSocketUrl('http://127.0.0.1:1', 'R')).toBe('ws://127.0.0.1:1/api/room/R')
  })
})

describe('сообщения', () => {
  it('разбирает только объекты с типом', () => {
    expect(parseMessage('{"t":"put","n":1}')).toEqual({ t: 'put', n: 1 })
    expect(parseMessage('{"n":1}')).toBeNull()
    expect(parseMessage('[]')).toBeNull()
    expect(parseMessage('{')).toBeNull()
    expect(parseMessage(new ArrayBuffer(2))).toBeNull()
  })

  it('коды закрытия — из диапазона приложений и разные', () => {
    const codes = Object.values(CLOSE)
    expect(codes.every((c) => c >= 4000 && c < 5000)).toBe(true)
    expect(new Set(codes).size).toBe(codes.length)
  })
})

describe('имя телефона', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone'],
    ['Mozilla/5.0 (Linux; Android 14; SM-S918B)', 'Samsung'],
    ['Mozilla/5.0 (Linux; Android 13; Redmi Note 12)', 'Xiaomi'],
    ['Mozilla/5.0 (Linux; Android 10; K)', 'Android'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Компьютер Windows'],
    ['', 'Телефон'],
  ])('%s → %s', (ua, name) => expect(deviceName(ua)).toBe(name))
})
