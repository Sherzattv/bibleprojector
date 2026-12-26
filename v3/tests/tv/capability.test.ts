import { describe, expect, it } from 'vitest'
import { chooseMode, isTv } from '../../src/tv/capability'

const modern = () => true
const old = () => false
const DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

describe('какой экран открыть', () => {
  it.each([
    ['Samsung', 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.5) AppleWebKit/537.36 (KHTML, like Gecko) Version/5.5 TV Safari/537.36'],
    ['LG', 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36'],
    ['Android TV', 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'],
    ['Fire TV', 'Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 Chrome/118.0.0.0 Mobile Safari/537.36'],
  ])('%s — телевизор', (_name, ua) => {
    expect(isTv(ua)).toBe(true)
    expect(chooseMode(ua, '', modern)).toBe('simple')
    expect(chooseMode(ua, '#full', modern)).toBe('full')
  })

  it('компьютер с новым браузером — полный, со старым — простой', () => {
    expect(isTv(DESKTOP)).toBe(false)
    expect(chooseMode(DESKTOP, '', modern)).toBe('full')
    expect(chooseMode(DESKTOP, '', old)).toBe('simple')
    // Старому полный не включить даже вручную: он просто не откроется
    expect(chooseMode(DESKTOP, '#full', old)).toBe('simple')
    expect(chooseMode(DESKTOP, '#simple', modern)).toBe('simple')
  })
})
