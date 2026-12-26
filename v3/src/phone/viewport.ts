/**
 * Экранная клавиатура. На iPhone она ложится поверх страницы и ничего не
 * сдвигает, на Android — так же (interactive-widget=resizes-visual), зато
 * одинаково: высоту видимой части берём из visualViewport сами.
 */
export const keyboard = { open: false }
const listeners = new Set<(open: boolean) => void>()

/** Открыта ли клавиатура — чтобы убрать из-под неё нижнюю панель */
export function onKeyboard(fn: (open: boolean) => void): () => void {
  listeners.add(fn)
  fn(keyboard.open)
  return () => listeners.delete(fn)
}

export function followKeyboard(): void {
  const view = window.visualViewport
  if (!view) return
  const sync = () => {
    const root = document.documentElement
    // Увеличили страницу пальцами — это не клавиатура
    const open = view.scale < 1.1 && view.height < window.innerHeight * 0.78
    root.style.setProperty('--phone-top', open ? `${view.offsetTop}px` : '0px')
    root.style.setProperty('--phone-height', open ? `${view.height}px` : '100dvh')
    if (open === keyboard.open) return
    keyboard.open = open
    for (const fn of listeners) fn(open)
  }
  view.addEventListener('resize', sync)
  view.addEventListener('scroll', sync)
  sync()
}
