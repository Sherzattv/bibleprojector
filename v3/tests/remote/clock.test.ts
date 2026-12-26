import { expect, it } from 'vitest'
import { clockOffset, shiftClock } from '../../src/lib/remote/clock'

it('отсчёт с телефона заканчивается на телевизоре в тот же миг', () => {
  const server = 1_000_000
  const phoneNow = server - 7000 // телефон отстаёт на 7 с
  const tvNow = server + 3_600_000 // телевизор спешит на час
  const content = { kind: 'countdown', endsAt: phoneNow + 60_000, leftMs: 60_000 }
  const wire = shiftClock(content, clockOffset(server, phoneNow))
  expect(wire.endsAt).toBe(server + 60_000)
  expect(shiftClock(wire, -clockOffset(server, tvNow)).endsAt).toBe(tvNow + 60_000)
})

it('стоящий отсчёт, слайды и мусор не меняются', () => {
  const paused = { kind: 'countdown', endsAt: null, leftMs: 5 }
  expect(shiftClock(paused, 1000)).toBe(paused)
  const slide = { kind: 'slide', text: 'x' }
  expect(shiftClock(slide, 1000)).toBe(slide)
  expect(shiftClock(null, 1)).toBeNull()
  expect(clockOffset('нет')).toBe(0)
})
