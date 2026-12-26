/**
 * Какой экран потянет этот браузер. Полный — тот же, что у проектора: живые
 * фоны на WebGL и современный CSS (Chromium 111+, Safari 16.4+, Firefox 128+).
 * Телевизорам полный не даём даже на новых браузерах: их процессор и видеоядро
 * слабее телефонных, а зависший экран хуже неподвижного фона.
 * Покрыто tests/tv/capability.test.ts.
 */

const TV_UA =
  /Tizen|Web0S|webOS|NetCast|SMART-TV|SmartTV|HbbTV|BRAVIA|VIDAA|Viera|PhilipsTV|Roku|GoogleTV|Android ?TV|CrKey|\bAFT[A-Z]|\bTV\b/i

export function isTv(userAgent: string): boolean {
  return TV_UA.test(userAgent)
}

export type ScreenMode = 'full' | 'simple'

/** hash «#simple» и «#full» — выбрать самому: слабый компьютер, мощная приставка */
export function chooseMode(
  userAgent: string,
  hash: string,
  supports: (property: string, value: string) => boolean,
): ScreenMode {
  if (hash === '#simple') return 'simple'
  const modern = supports('color', 'color-mix(in srgb, red 50%, blue)') && supports('inset', '0')
  if (!modern) return 'simple'
  if (hash === '#full') return 'full'
  return isTv(userAgent) ? 'simple' : 'full'
}
