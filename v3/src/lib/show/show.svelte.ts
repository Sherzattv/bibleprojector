/**
 * Состояние «шоу»: открытый элемент (песня, глава или заметка) с его
 * слайдами и превью — и отдельно то, что сейчас в эфире. Открытие другого
 * элемента эфир не трогает: его меняют только GO, «Очистить» и blackout
 * (плюс заставка — она живёт в projection/service-screen). Проекционный DTO строится отдельно и передаётся
 * окну проектора через ProjectorLink.
 */
import { bookTitleIn } from '../bible/books'
import { findChapter } from '../bible/chapters'
import { data } from '../data/db.svelte'
import { edits } from './edits.svelte'
import type { SongRow } from '../data/db.svelte'
import { singableLines } from '../projection/content'
import { screenSectionLabel, songBaseReference, splitSongSections } from '../songs/sections'
import { songLangOf } from '../songs/languages'
import { stripMarkup } from '../utils/text'
import type { PaletteId } from '../backgrounds/catalog'
import type { VideoMode, VideoRef } from '../video/protocol'

export type ShowSource =
  | { kind: 'song'; id: number }
  | { kind: 'bible'; code: string; chapter: number }
  | { kind: 'note'; title: string; text: string }
  | ({ kind: 'video'; mode: VideoMode } & VideoRef)

export interface ShowSlide {
  label: string
  text: string
  reference: string
  /** Номер стиха (VerseId) — только для kind='bible' */
  verse?: number
  /** Тот же стих во втором переводе — только для kind='bible' */
  secondary?: { text: string; reference: string }
}

interface VerseContext {
  canonicalCode: string
  chapter: number
}

type ShowKind = ShowSource['kind']

/** Слайд в эфире — снимок, который не зависит от открытого элемента */
export interface OnAir {
  kind: ShowKind | null
  source: ShowSource | null
  /** Место слайда в элементе, из которого он ушёл в эфир */
  index: number
  slide: ShowSlide
}

export function sameSource(a: ShowSource | null, b: ShowSource | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  if (a.kind === 'song') return b.kind === 'song' && a.id === b.id
  if (a.kind === 'bible') {
    return b.kind === 'bible' && a.code === b.code && a.chapter === b.chapter
  }
  if (a.kind === 'video') {
    return (
      b.kind === 'video' && a.videoId === b.videoId && a.start === b.start && a.mode === b.mode
    )
  }
  return b.kind === 'note' && a.title === b.title && a.text === b.text
}

/** На экране эти слайды выглядят одинаково */
function sameSlide(a: ShowSlide, b: ShowSlide): boolean {
  return (
    a.verse === b.verse &&
    a.text === b.text &&
    a.reference === b.reference &&
    a.secondary?.text === b.secondary?.text &&
    a.secondary?.reference === b.secondary?.reference
  )
}

class ShowState {
  title = $state('')
  subtitle = $state('')
  kind = $state<ShowKind | null>(null)
  /** Откуда открыт текущий элемент — для истории и повторного открытия */
  source = $state.raw<ShowSource | null>(null)
  /** Название без секции (для песен) — под ним элемент попадает в историю */
  baseReference = ''
  slides = $state<ShowSlide[]>([])
  previewIdx = $state(0)
  private onAir = $state.raw<OnAir | null>(null)
  /**
   * Элемент открыт, но GO по нему ещё не было. Первый GO всегда отправляет
   * выбранный слайд, даже если та же песня уже в эфире с подсветкой строк.
   */
  awaitingFirstGo = $state(false)
  /** Подсвеченная строка живого слайда песни — порядковый среди непустых */
  liveLine = $state(0)
  blackout = $state(false)
  /** Контекст главы для смены перевода */
  verseCtx: VerseContext | null = null
  /**
   * Фон открытого пункта порядка служения — ждёт первого GO. Любая загрузка
   * (песня, глава, заметка) сбрасывает его; порядок служения ставит заново.
   */
  itemBackground: { preset: string; palette: PaletteId } | null = null
  /** Второй перевод на экране (параллельный показ); null — выключен */
  secondaryCode = $state<string | null>(null)

  get previewSlide(): ShowSlide | null {
    return this.slides[this.previewIdx] ?? null
  }
  get liveSlide(): ShowSlide | null {
    return this.onAir?.slide ?? null
  }
  /** Тип того, что в эфире: у открытого элемента он может быть другим */
  get liveKind(): ShowKind | null {
    return this.onAir?.kind ?? null
  }
  /**
   * Какой слайд открытого элемента сейчас в эфире; -1 — никакой: эфир пуст
   * или в нём другой элемент. Совпасть должно и содержимое — пометка «ЭФИР»
   * стоит только на том, что действительно видит зал.
   */
  get liveIdx(): number {
    const live = this.onAir
    if (!live || !sameSource(live.source, this.source)) return -1
    const slide = this.slides[live.index]
    return slide && sameSlide(slide, live.slide) ? live.index : -1
  }

  /** Отправить в эфир слайд открытого элемента */
  private putOnAir(index: number) {
    this.onAir = {
      kind: this.kind,
      source: this.source,
      index,
      slide: $state.snapshot(this.slides[index]),
    }
  }

  /** Эфир целиком — чтобы передать его другому пульту того же экрана */
  get air(): OnAir | null {
    return this.onAir
  }
  /** Принять эфир от другого пульта: открытый элемент при этом не меняется */
  restoreAir(air: OnAir | null, line: number) {
    this.onAir = air
    this.liveLine = line
  }

  loadSong(song: SongRow) {
    this.itemBackground = null
    const base = songBaseReference(song)
    this.kind = 'song'
    this.verseCtx = null
    this.source = { kind: 'song', id: song.id }
    this.baseReference = base
    this.title = song.title
    this.subtitle = song.songNumber ? `№ ${song.songNumber}` : ''
    const lang = songLangOf(song.id)
    this.slides = splitSongSections(song.text).map((s, i) => {
      // На экране — подпись на языке песни; в пульте — русская метка
      const onScreen = screenSectionLabel(s.label, lang)
      return {
        label: s.label || `Строфа ${i + 1}`,
        text: s.text,
        reference: onScreen ? `${base} · ${onScreen}` : base,
      }
    })
    this.previewIdx = 0
    this.awaitingFirstGo = true
  }

  /** Загрузить главу; previewVerse — какой стих поставить в превью */
  loadChapter(canonicalCode: string, chapter: number, previewVerse = 1): boolean {
    const db = data.db
    if (!db) return false
    const translation = data.translation
    const chap = findChapter(db, canonicalCode, translation, chapter)
    if (!chap) return false

    const title = bookTitleIn(canonicalCode, translation)

    this.itemBackground = null
    this.kind = 'bible'
    this.verseCtx = { canonicalCode, chapter }
    this.source = { kind: 'bible', code: canonicalCode, chapter }
    this.baseReference = `${title} ${chapter}`
    this.title = `${title} ${chapter}`
    this.subtitle = translation
    this.slides = chap.Verses.map((v) => ({
      label: `Стих ${v.VerseId}`,
      // Сохранённая оператором правка имеет приоритет над оригиналом
      text: edits.get(translation, canonicalCode, chapter, v.VerseId) ?? stripMarkup(v.Text),
      reference: `${title} ${chapter}:${v.VerseId}`,
      verse: v.VerseId,
      secondary: this.secondaryFor(canonicalCode, chapter, v.VerseId),
    }))
    const idx = chap.Verses.findIndex((v) => v.VerseId === previewVerse)
    this.previewIdx = idx >= 0 ? idx : 0
    this.awaitingFirstGo = true
    return true
  }

  /**
   * Тот же стих во втором переводе — по canonical code, главе и VerseId.
   * Нет второго перевода, он ещё не загружен или стиха в нём нет — undefined:
   * слайд идёт одним переводом, а не с пустым местом.
   */
  private secondaryFor(
    canonicalCode: string,
    chapter: number,
    verse: number,
  ): ShowSlide['secondary'] {
    const code = this.secondaryCode
    if (!code || code === data.translation) return undefined
    const db = data.bibles[code]
    if (!db) return undefined
    const found = findChapter(db, canonicalCode, code, chapter)?.Verses.find(
      (v) => v.VerseId === verse,
    )
    if (!found) return undefined
    return {
      text: edits.get(code, canonicalCode, chapter, verse) ?? stripMarkup(found.Text),
      reference: `${bookTitleIn(canonicalCode, code)} ${chapter}:${verse}`,
    }
  }

  /** Сменился второй перевод или он догрузился — пересобрать вторые тексты главы */
  refreshSecondary() {
    const ctx = this.verseCtx
    if (this.kind !== 'bible' || !ctx) return
    const liveIdx = this.liveIdx
    this.slides = this.slides.map((s) =>
      s.verse === undefined
        ? s
        : { ...s, secondary: this.secondaryFor(ctx.canonicalCode, ctx.chapter, s.verse) },
    )
    if (liveIdx >= 0) this.putOnAir(liveIdx)
  }

  /**
   * Индекс слайда для номера стиха: точное совпадение, иначе ближайший
   * меньший, иначе первый. Нумерация стихов между переводами расходится —
   * перенос по индексу показал бы другой стих.
   */
  private indexForVerse(verse: number): number {
    let best = 0
    for (let i = 0; i < this.slides.length; i++) {
      const v = this.slides[i].verse
      if (v === undefined) continue
      if (v === verse) return i
      if (v < verse) best = i
    }
    return best
  }

  /**
   * Перезагрузить открытую главу после смены перевода, сохранив позицию по
   * VerseId. Эфир переходит на новый перевод, только если он из этой же главы.
   */
  reloadForTranslation() {
    if (this.kind !== 'bible' || !this.verseCtx) return
    const previewVerse = this.previewSlide?.verse ?? 1
    const liveVerse = this.liveIdx >= 0 ? this.liveSlide?.verse : undefined
    const awaitingFirstGo = this.awaitingFirstGo
    const ctx = this.verseCtx
    if (!this.loadChapter(ctx.canonicalCode, ctx.chapter, previewVerse)) return
    this.previewIdx = this.indexForVerse(previewVerse)
    this.awaitingFirstGo = awaitingFirstGo
    if (liveVerse !== undefined) this.putOnAir(this.indexForVerse(liveVerse))
  }

  /** Заметка: один слайд, заголовок в reference */
  loadNote(title: string, text: string) {
    this.itemBackground = null
    this.kind = 'note'
    this.verseCtx = null
    this.source = { kind: 'note', title, text }
    this.baseReference = title
    this.title = title
    this.subtitle = 'Заметка'
    this.slides = [{ label: 'Заметка', text, reference: title }]
    this.previewIdx = 0
    this.awaitingFirstGo = true
  }

  /** Ролик YouTube: слайд один и пустой — картинку покажет плеер */
  loadVideo(ref: VideoRef, mode: VideoMode) {
    this.itemBackground = null
    this.kind = 'video'
    this.verseCtx = null
    this.source = { kind: 'video', mode, ...ref }
    this.baseReference = ref.title
    this.title = ref.title
    this.subtitle = mode === 'music' ? 'Музыка с YouTube' : 'Видео с YouTube'
    this.slides = [{ label: 'Видео', text: '', reference: ref.title }]
    this.previewIdx = 0
    this.awaitingFirstGo = true
  }

  /** Название ролика пришло от YouTube позже, чем его открыли */
  renameVideo(videoId: string, title: string) {
    const source = this.source
    if (source?.kind !== 'video' || source.videoId !== videoId || source.title === title) return
    const isLive = this.liveIdx === 0
    this.source = { ...source, title }
    this.baseReference = title
    this.title = title
    this.slides = [{ ...this.slides[0], reference: title }]
    if (isLive) this.putOnAir(0)
  }

  /** Ролик из превью и есть тот, что в эфире */
  get videoOnAir(): boolean {
    return this.kind === 'video' && this.liveIdx === 0
  }

  /**
   * Правка текста слайда; для стихов — с сохранением. Если правят тот самый
   * слайд, что в эфире, исправление сразу видно и на экране.
   */
  updateSlideText(index: number, text: string) {
    const slide = this.slides[index]
    if (!slide) return
    const isLive = index === this.liveIdx
    this.slides[index] = { ...slide, text }
    if (isLive) this.putOnAir(index)
    if (this.kind === 'bible' && this.verseCtx && slide.verse !== undefined) {
      edits.save(data.translation, this.verseCtx.canonicalCode, this.verseCtx.chapter, slide.verse, text)
    }
  }

  setPreview(i: number) {
    if (i >= 0 && i < this.slides.length) this.previewIdx = i
  }
  next() {
    this.setPreview(this.previewIdx + 1)
  }
  prev() {
    this.setPreview(this.previewIdx - 1)
  }

  /**
   * Шаг подсветки по строкам живого слайда песни. true — шаг сделан и GO
   * дальше не идёт. Работает только в естественном потоке: в превью стоит
   * следующий слайд (или последний уже в эфире). Выбрал оператор в превью
   * что-то другое — GO отправляет выбранное, как обычно.
   */
  stepLine(): boolean {
    if (!this.canStepLine) return false
    this.liveLine++
    return true
  }
  /** Есть ли в живом слайде песни следующая строка, на которую шагнёт GO */
  get canStepLine(): boolean {
    if (this.kind !== 'song' || this.blackout || this.awaitingFirstGo) return false
    const live = this.liveSlide
    const liveIdx = this.liveIdx
    if (!live || liveIdx < 0) return false
    const natural =
      this.previewIdx === liveIdx + 1 ||
      (this.previewIdx === liveIdx && liveIdx === this.slides.length - 1)
    return natural && this.liveLine < singableLines(live.text) - 1
  }

  go() {
    if (!this.previewSlide) return
    this.liveLine = 0
    this.awaitingFirstGo = false
    this.putOnAir(this.previewIdx)
    if (this.previewIdx < this.slides.length - 1) this.previewIdx++
  }

  takeLive(i: number) {
    this.previewIdx = i
    this.go()
  }

  toggleBlackout() {
    this.blackout = !this.blackout
  }

  clear() {
    this.onAir = null
  }
}

export const show = new ShowState()
