/**
 * Сколько панелей, списков и диалогов сейчас открыто поверх пульта. Нужно
 * плееру YouTube в превью: закрывать его нельзя даже частично, поэтому, пока
 * что-то выпало поверх карточек, он уступает место обычной картинке.
 */
class Overlays {
  private count = $state(0)

  get open(): boolean {
    return this.count > 0
  }

  /** Панель открылась; возвращает «закрылась» — удобно отдать из $effect */
  enter(): () => void {
    this.count++
    let left = false
    return () => {
      if (left) return
      left = true
      this.count--
    }
  }
}

export const overlays = new Overlays()
