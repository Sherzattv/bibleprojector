/**
 * Глобальные хоткеи пульта. Чистые функции — покрыты tests/ui/hotkeys.test.ts.
 *
 * Принцип: клавиши управляют эфиром, пока ими не занят кто-то другой:
 * - поля, списки и ползунки забирают клавиши всегда;
 * - кнопка забирает их, только если оператор пришёл на неё с клавиатуры (Tab).
 *   После клика мышью фокус тоже остаётся на кнопке, но оператор её уже
 *   нажал и ждёт от Space обычного GO, а не повторного нажатия;
 * - открытая панель, список или диалог (data-holds-keys) забирают все клавиши,
 *   даже если фокус не внутри.
 */

export type HotkeyAction =
  | 'go'
  | 'next'
  | 'prev'
  | 'blackout'
  | 'clear'
  | 'focus-search'
  /** Ролик в эфире: стрелки ведут его, а не слайды */
  | 'seek-forward'
  | 'seek-back'
  | 'volume-up'
  | 'volume-down'

export interface HotkeyEvent {
  code?: string
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  target: Element | null
  /** Последним действием с фокусом был клик, а не Tab */
  pointerFocus?: boolean
  /** Открыта панель, список или диалог */
  overlayOpen?: boolean
  /** В эфире ролик, и он же открыт в пульте */
  video?: boolean
}

/** Здесь клавиши — это ввод: текст, выбор в списке, движение ползунка */
const ENTRY_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]'
const INTERACTIVE_SELECTOR = `${ENTRY_SELECTOR}, button, a[href], [tabindex="0"]`
/** Метка открытых панелей, списков и диалогов */
export const OVERLAY_SELECTOR = '[data-holds-keys]'

function isWithin(el: Element | null, selector: string): boolean {
  if (!el || typeof el.closest !== 'function') return false
  return el.closest(selector) !== null
}

export function isInteractiveTarget(el: Element | null): boolean {
  return isWithin(el, INTERACTIVE_SELECTOR)
}

export function resolveHotkey(e: HotkeyEvent): HotkeyAction | null {
  // Поиск доступен из любого места, включая поля ввода
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') return 'focus-search'

  if (e.overlayOpen) return null
  if (isWithin(e.target, e.pointerFocus ? ENTRY_SELECTOR : INTERACTIVE_SELECTOR)) return null

  if (e.code === 'Space') return 'go'
  if (e.video) {
    if (e.key === 'ArrowRight') return 'seek-forward'
    if (e.key === 'ArrowLeft') return 'seek-back'
    if (e.key === 'ArrowUp') return 'volume-up'
    if (e.key === 'ArrowDown') return 'volume-down'
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') return 'next'
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') return 'prev'
  const key = e.key.toLowerCase()
  if (key === 'b' || key === 'и') return 'blackout'
  if (e.key === 'Escape') return 'clear'
  return null
}
