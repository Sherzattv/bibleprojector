/**
 * Простой экран: слайды без Svelte, WebGL и современного CSS. Работает в
 * браузерах телевизоров с 2018 года и служит запасным вариантом везде, где
 * полный экран не открылся. Фон — неподвижный градиент из цветов той же
 * палитры, остальное читается так же, как на полном.
 */
import { findPalette, findPreset } from '../lib/backgrounds/catalog'
import { autofitScale } from '../lib/projection/autofit'
import {
  FONT_SIZE_FACTOR,
  LINE_OPACITY,
  lineStates,
  lowerThirdText,
  type ProjectionContent,
  type ProjectionSettings,
} from '../lib/projection/content'
import { countdownLeft, formatCountdown } from '../lib/projection/countdown'
import {
  fitTop,
  measureWith,
  TOP_CAPTION,
  TOP_GAP,
  TOP_LEADING,
  TOP_PAD,
  TOP_PAIR_GAP,
  TOP_SIDE,
  topRows,
} from '../lib/projection/top-fit'

const ANNOUNCEMENT_MS = 7000
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif"
const SANS = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"

function el(className: string, text?: string): HTMLDivElement {
  const node = document.createElement('div')
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** Неподвижный фон палитры; затемнение — то же, что выбрал оператор */
export function simpleBackground(s: ProjectionSettings): string {
  if (s.layout === 'lower-third') return s.chroma === 'transparent' ? 'transparent' : '#00b140'
  if (findPreset(s.background.preset).kind === 'none') return '#000'
  const [base, a, , c] = findPalette(s.background.palette).colors
  const veil = `rgba(0,0,0,${Math.min(0.85, s.background.dim + 0.15)})`
  return (
    `linear-gradient(${veil},${veil}),` +
    `radial-gradient(circle at 22% 18%, ${a}, transparent 62%),` +
    `radial-gradient(circle at 82% 88%, ${c}, transparent 58%),${base}`
  )
}

export class SimpleView {
  private stage = el('sv-stage')
  private black = el('sv-black')
  private ticker: ReturnType<typeof setInterval> | undefined
  private last: { content: ProjectionContent; settings: ProjectionSettings } | null = null
  private key = ''
  private onResize = () => {
    if (!this.last) return
    this.key = ''
    this.show(this.last.content, this.last.settings)
  }

  /** width — ширина экрана: пульт рисует тем же кодом уменьшенную копию */
  constructor(
    private root: HTMLElement,
    private width: () => number = () => window.innerWidth,
  ) {
    root.className = 'sv'
    root.appendChild(this.stage)
    root.appendChild(this.black)
    window.addEventListener('resize', this.onResize)
  }

  destroy(): void {
    clearInterval(this.ticker)
    window.removeEventListener('resize', this.onResize)
    this.root.innerHTML = ''
  }

  /** clamp(min, vw, max) из полного экрана: в старых браузерах его нет в CSS */
  private size(min: number, vw: number, max: number): number {
    return Math.min(max, Math.max(min, (this.width() * vw) / 100))
  }

  show(content: ProjectionContent, settings: ProjectionSettings): void {
    this.last = { content, settings }
    // Один процент ширины: vw в уменьшенной копии считался бы от телефона
    this.root.style.setProperty('--vw', `${this.width() / 100}px`)
    const lower = settings.layout === 'lower-third'
    // В нижней трети чёрный закрыл бы трансляцию — там просто пустой кадр
    this.black.style.opacity = content.kind === 'blackout' && !lower ? '1' : '0'
    this.root.style.background = simpleBackground(settings)
    // Под чёрным экраном слайд остаётся: после возврата он уже на месте
    if (content.kind === 'blackout' && !lower) return

    const key = JSON.stringify([content, settings])
    if (key === this.key) return
    this.key = key
    clearInterval(this.ticker)

    const next = el(lower ? 'sv-slide sv-lower' : 'sv-slide')
    if (settings.textShadow && !lower) next.className += ' sv-shadow'
    const old = this.stage.lastElementChild as HTMLElement | null
    this.stage.appendChild(next)
    this.fill(next, content, settings, lower)

    // Те же переходы, что на полном экране; «из размытия» здесь — плавная смена:
    // размытие считает процессор, и слабому телевизору оно не по силам
    const kind = settings.transition
    const ms = kind === 'cut' ? 0 : settings.transitionMs
    const shift = this.width() / 100
    const rows: HTMLElement[] = []
    if (kind === 'lines') {
      const found = next.querySelectorAll('.sv-row, .sv-ref')
      for (let i = 0; i < found.length; i++) rows.push(found[i] as HTMLElement)
    }
    const finals = rows.map((r) => r.style.opacity || '1')
    for (const row of rows) {
      row.style.opacity = '0'
      row.style.transform = `translateY(${shift * 0.8}px)`
    }
    if (kind === 'rise') next.style.transform = `translateY(${shift * 1.6}px)`
    // Чтение размера заставляет браузер применить начало перехода
    void next.offsetWidth
    const ease = `${ms}ms cubic-bezier(.22,.61,.36,1)`
    next.style.transition = rows.length ? '' : `opacity ${ease}, transform ${ease}`
    next.style.opacity = '1'
    next.style.transform = 'none'
    rows.forEach((row, i) => {
      const delay = Math.round(i * Math.min(140, ms / 5))
      row.style.transition = `opacity ${ease} ${delay}ms, transform ${ease} ${delay}ms`
      row.style.opacity = finals[i]
      row.style.transform = 'none'
    })
    if (old) {
      old.style.transition = `opacity ${ms * 0.6}ms ease, transform ${ms * 0.6}ms ease`
      old.style.opacity = '0'
      if (kind === 'rise') old.style.transform = `translateY(${-shift * 0.8}px)`
      setTimeout(() => {
        if (old.parentNode) old.parentNode.removeChild(old)
      }, ms + 50)
    }
  }

  private fill(
    box: HTMLElement,
    content: ProjectionContent,
    s: ProjectionSettings,
    lower: boolean,
  ): void {
    if (content.kind === 'empty' || content.kind === 'blackout') return
    if (lower) return this.fillLower(box, content, s)
    if (content.kind === 'countdown') {
      const time = el('sv-time')
      time.style.fontSize = `${this.size(72, 15, 240) * s.fontScale}px`
      box.appendChild(this.caption(content.title, s, 1.6))
      box.appendChild(time)
      const sub = el('sv-text', content.subtitle)
      sub.style.fontSize = `${this.size(18, 2.2, 36) * s.fontScale}px`
      sub.style.marginTop = '1em'
      box.appendChild(sub)
      return this.tick(time, content)
    }
    if (content.kind === 'welcome') {
      const name = el('sv-text', content.name)
      name.style.fontSize = `${this.size(24, 3.4, 56) * s.fontScale}px`
      name.style.fontFamily = SERIF
      box.appendChild(name)
      box.appendChild(el('sv-rule'))
      const line = el('sv-text')
      line.style.fontSize = `${this.size(18, 2.4, 40) * s.fontScale}px`
      box.appendChild(line)
      return this.rotate(line, content.announcements)
    }

    const inner = el('sv-inner')
    box.appendChild(inner)
    if (s.layout === 'top' && content.kind !== 'video') {
      this.fillTop(box, inner, content, s)
    } else if (content.kind === 'video') {
      // Копия экрана на телефоне: ролик идёт на компьютере, здесь — его имя
      inner.appendChild(this.caption('Ролик YouTube', s, 1.8))
      inner.appendChild(this.text(content.title ?? '', s, [24, 3.5, 56], undefined))
    } else if (content.kind === 'note') {
      inner.appendChild(this.caption(content.title, s, 1.8))
      inner.appendChild(this.text(content.text, s, [24, 3.5, 56], undefined))
    } else {
      const both = content.secondary
      const range: [number, number, number] = both ? [22, 3.4, 60] : [28, 4.5, 72]
      const fit = both ? `${content.text}\n${both.text}` : content.text
      inner.appendChild(this.text(content.text, s, range, content.line, fit))
      if (s.showReference) inner.appendChild(this.caption(content.reference, s, 1.6))
      if (both) {
        inner.appendChild(el('sv-rule'))
        inner.appendChild(this.text(both.text, s, range, undefined, fit))
        if (s.showReference) inner.appendChild(this.caption(both.reference, s, 1.6))
      }
    }
    // Шрифт телевизора может оказаться шире расчётного — ужимаем по факту
    for (let scale = 0.94; inner.offsetHeight > box.clientHeight && scale > 0.35; scale *= 0.94) {
      const parts = inner.children
      for (let i = 0; i < parts.length; i++) {
        const node = parts[i] as HTMLElement
        const base = Number(node.getAttribute('data-size'))
        if (base) node.style.fontSize = `${base * scale}px`
      }
    }
  }

  /** Во всю ширину у верхнего края; два перевода здесь всегда один под другим */
  private fillTop(
    box: HTMLElement,
    inner: HTMLElement,
    content: Extract<ProjectionContent, { kind: 'slide' | 'note' }>,
    s: ProjectionSettings,
  ): void {
    const vw = this.width() / 100
    box.className += ' sv-top'
    box.style.margin = `${TOP_PAD * vw}px ${TOP_SIDE * vw}px`
    const note = content.kind === 'note'
    const second = content.kind === 'slide' ? content.secondary : undefined
    const parts = [
      { text: content.text, reference: content.kind === 'note' ? content.title : content.reference },
    ]
    if (second) parts.push(second)
    const captions = note || s.showReference
    const sans = s.fontFamily === 'sans'
    const fit = fitTop(
      parts.map((p) => p.text),
      {
        measure: measureWith(sans ? SANS : SERIF, 400),
        aspect: (this.root.clientHeight || (this.width() * 9) / 16) / this.width(),
        scale: s.fontScale,
        fontFactor: FONT_SIZE_FACTOR[s.fontFamily],
        captions,
        keepLines: note,
      },
    )
    const sized = (node: HTMLElement, px: number) => {
      node.setAttribute('data-size', String(px))
      node.style.fontSize = `${px}px`
      return node
    }
    parts.forEach((part, i) => {
      if (i) {
        const rule = el('sv-rule')
        rule.style.margin = `${TOP_GAP * vw}px auto`
        inner.appendChild(rule)
      }
      const caption = sized(el('sv-ref', part.reference), TOP_CAPTION * s.fontScale * vw)
      if (note && part.reference) inner.appendChild(caption)
      const text = sized(el('sv-text'), fit.size * vw)
      text.style.lineHeight = String(TOP_LEADING)
      text.style.fontFamily = sans ? SANS : SERIF
      const line = !i && content.kind === 'slide' ? content.line : undefined
      const lines = lineStates(part.text, line).filter((l) => l.text.trim())
      for (const row of topRows(lines, fit.paired)) {
        const node = el('sv-row')
        row.forEach((l, n) => {
          const span = document.createElement('span')
          span.textContent = l.text.trim()
          if (n) span.style.marginLeft = `${TOP_PAIR_GAP}em`
          if (l.state) span.style.opacity = String(LINE_OPACITY[l.state])
          node.appendChild(span)
        })
        text.appendChild(node)
      }
      inner.appendChild(text)
      if (!note && captions) inner.appendChild(caption)
    })
  }

  private fillLower(box: HTMLElement, content: ProjectionContent, s: ProjectionSettings): void {
    if (content.kind === 'empty' || content.kind === 'blackout') return
    const plate = el('sv-plate')
    plate.style.fontSize = `${this.size(16, 2.1, 40) * s.fontScale}px`
    box.appendChild(plate)
    if (content.kind === 'countdown') {
      plate.appendChild(el('', content.title))
      const time = el('')
      plate.appendChild(time)
      return this.tick(time, content)
    }
    if (content.kind === 'welcome') {
      plate.appendChild(el('sv-ref', content.name))
      const line = el('')
      plate.appendChild(line)
      return this.rotate(line, content.announcements)
    }
    if (content.kind === 'video') {
      plate.appendChild(el('sv-ref', 'Ролик YouTube'))
      plate.appendChild(el('', content.title ?? ''))
      return
    }
    const title = content.kind === 'slide' ? content.reference : content.title
    if (title && (s.showReference || content.kind === 'note')) plate.appendChild(el('sv-ref', title))
    plate.appendChild(
      el('', lowerThirdText(content.text, content.kind === 'slide' ? content.line : undefined)),
    )
    if (content.kind === 'slide' && content.secondary) {
      plate.appendChild(el('sv-second', lowerThirdText(content.secondary.text, undefined)))
    }
  }

  private text(
    text: string,
    s: ProjectionSettings,
    [min, vw, max]: [number, number, number],
    line: number | undefined,
    fit = text,
  ): HTMLElement {
    const node = el('sv-text')
    const px = this.size(min, vw, max) * s.fontScale * FONT_SIZE_FACTOR[s.fontFamily] * autofitScale(fit)
    node.setAttribute('data-size', String(px))
    node.style.fontSize = `${px}px`
    node.style.fontFamily = s.fontFamily === 'sans' ? SANS : SERIF
    for (const row of lineStates(text, line)) {
      const span = el('sv-row', row.text || '\u00a0')
      if (row.state) span.style.opacity = String(LINE_OPACITY[row.state])
      node.appendChild(span)
    }
    return node
  }

  private caption(text: string, s: ProjectionSettings, vw: number): HTMLElement {
    const node = el('sv-ref', text)
    const px = this.size(14, vw, 26) * s.fontScale
    node.setAttribute('data-size', String(px))
    node.style.fontSize = `${px}px`
    return node
  }

  private tick(node: HTMLElement, c: { endsAt: number | null; leftMs: number }): void {
    const draw = () => {
      const left = countdownLeft(c, Date.now())
      node.textContent = c.endsAt !== null && left === 0 ? 'Начинаем' : formatCountdown(left)
    }
    draw()
    if (c.endsAt !== null) this.ticker = setInterval(draw, 250)
  }

  private rotate(node: HTMLElement, lines: string[]): void {
    let i = 0
    const draw = () => (node.textContent = lines.length ? lines[i++ % lines.length] : '')
    draw()
    if (lines.length > 1) this.ticker = setInterval(draw, ANNOUNCEMENT_MS)
  }
}
