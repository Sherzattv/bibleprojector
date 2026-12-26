import { beforeEach, describe, expect, it } from 'vitest'
import { newCode, newRoomId } from '../../src/lib/remote/protocol'
import { createMemoryStore, type TextStore } from '../../src/lib/utils/storage'
import { forgetPairing, markBorrowed, readPairing, telegramStart } from '../../src/phone/pairing'

let store: TextStore
const room = newRoomId()
const code = newCode()
beforeEach(() => {
  store = createMemoryStore()
})

describe('к какому экрану подключаться', () => {
  it('по коду из QR — новый ключ, при повторе — тот же', () => {
    const first = readPairing(`#${room}${code}`, store)!
    expect(first).toMatchObject({ room, code, borrowed: false })
    // Ответ потерялся, страницу обновили: комната должна узнать телефон
    expect(readPairing(`#${room}${code}`, store)!.key).toBe(first.key)
    expect(readPairing(`#${room}`, store)).toEqual({ ...first, code: null })
    // Открыли просто /p/ из истории
    expect(readPairing('', store)).toEqual({ ...first, code: null })
  })

  it('код другого экрана — другая комната и другой ключ', () => {
    const first = readPairing(`#${room}${code}`, store)!
    const other = newRoomId()
    const second = readPairing(`#${other}${newCode()}`, store)!
    expect(second.room).toBe(other)
    expect(second.key).not.toBe(first.key)
  })

  it('без кода в незнакомую комнату не войти; отключили — забыли', () => {
    expect(readPairing(`#${room}`, store)).toBeNull()
    expect(readPairing('', store)).toBeNull()
    readPairing(`#${room}${code}`, store)
    forgetPairing(store)
    expect(readPairing('', store)).toBeNull()
  })

  it('из Telegram приходит та же строка, только параметром', () => {
    const start = `${room}${code}`
    expect(telegramStart(`?tgWebAppStartParam=${start}`, '')).toBe(start)
    expect(telegramStart('', `#tgWebAppData=x&tgWebAppStartParam=${start}`)).toBe(start)
    expect(telegramStart('', `#${start}`)).toBe('')
    expect(readPairing(start, store)).toMatchObject({ room, code })
  })

  it('чужой порядок служения остаётся чужим и после перезагрузки', () => {
    markBorrowed(readPairing(`#${room}${code}`, store)!, store)
    expect(readPairing(`#${room}`, store)).toMatchObject({ borrowed: true })
  })
})
