/**
 * Какой экран потянет этот браузер. Полный — тот же, что у проектора: живые
 * фоны на WebGL, все переходы и современный CSS (Chromium 111+, Safari 16.4+,
 * Firefox 128+). Его открываем всегда, когда браузер умеет, — и на телевизоре
 * тоже. Упрощённый остаётся тем, кто не умеет или не тянет: второе видно по
 * частоте кадров уже в работе (shell.ts). Покрыто tests/tv/capability.test.ts.
 */
import type { SimpleReason } from '../lib/remote/protocol'

const TV_UA =
  /Tizen|Web0S|webOS|NetCast|SMART-TV|SmartTV|HbbTV|BRAVIA|VIDAA|Viera|PhilipsTV|Roku|GoogleTV|Android ?TV|CrKey|\bAFT[A-Z]|\bTV\b/i

/** У телевизора нет ни буфера обмена, ни мессенджера — ссылку копировать некуда */
export function isTv(userAgent: string): boolean {
  return TV_UA.test(userAgent)
}

export type Supports = (property: string, value: string) => boolean

export type Choice = { mode: 'full' } | { mode: 'simple'; why: SimpleReason }

export function canRunFull(supports: Supports): boolean {
  return supports('color', 'color-mix(in srgb, red 50%, blue)') && supports('inset', '0')
}

/**
 * hash «#simple» и «#full» — выбрать самому; slow — этот экран недавно не
 * потянул живой фон, и пробовать заново посреди служения не стоит
 */
export function chooseMode(hash: string, supports: Supports, slow: boolean): Choice {
  if (!canRunFull(supports)) return { mode: 'simple', why: 'old' }
  if (hash === '#simple') return { mode: 'simple', why: 'chosen' }
  if (slow && hash !== '#full') return { mode: 'simple', why: 'slow' }
  return { mode: 'full' }
}
