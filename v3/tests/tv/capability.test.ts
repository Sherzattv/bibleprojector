import { describe, expect, it } from 'vitest'
import { chooseMode, isTv } from '../../src/tv/capability'

const modern = () => true
const old = () => false

describe('какой экран открыть', () => {
  it('умеет — полный, и на телевизоре тоже', () => {
    expect(chooseMode('', modern, false)).toEqual({ mode: 'full' })
  })

  it('не умеет — упрощённый, даже если просили полный', () => {
    expect(chooseMode('', old, false)).toEqual({ mode: 'simple', why: 'old' })
    expect(chooseMode('#full', old, false)).toEqual({ mode: 'simple', why: 'old' })
  })

  it('недавно не потянул — упрощённый, пока не попросят попробовать', () => {
    expect(chooseMode('', modern, true)).toEqual({ mode: 'simple', why: 'slow' })
    expect(chooseMode('#full', modern, true)).toEqual({ mode: 'full' })
  })

  it('выбрали сами', () => {
    expect(chooseMode('#simple', modern, false)).toEqual({ mode: 'simple', why: 'chosen' })
  })
})

describe('телевизор ли это', () => {
  it.each([
    'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.5) AppleWebKit/537.36 (KHTML, like Gecko) Version/5.5 TV Safari/537.36',
    'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 Chrome/118.0.0.0 Mobile Safari/537.36',
  ])('да: %s', (ua) => expect(isTv(ua)).toBe(true))

  it('компьютер — нет', () => {
    expect(isTv('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36')).toBe(false)
  })
})
