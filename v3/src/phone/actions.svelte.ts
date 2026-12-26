/**
 * Действия пульта на телефоне. Отличие от компьютера одно: текста песни или
 * главы может ещё не быть — его сначала догружают, а уже потом открывают.
 * Сами изменения идут через те же show/commands.
 */
import { TRANSLATIONS, data } from '../lib/data/db.svelte'
import type { PartsStore } from '../lib/data/parts.svelte'
import { projSettings } from '../lib/projection/settings.svelte'
import { serviceScreen } from '../lib/projection/service-screen.svelte'
import { commands } from '../lib/show/commands.svelte'
import type { HistorySource } from '../lib/show/history.svelte'
import { setlist, type SetlistEntry } from '../lib/show/setlist.svelte'
import { sameSource, show, type ShowSource } from '../lib/show/show.svelte'
import { ui } from '../lib/ui/notices.svelte'
import { videoDeck } from '../lib/video/deck.svelte'
import type { PlayerCommand, VideoMode, VideoRef } from '../lib/video/protocol'
import { isRunning } from '../lib/video/remote'
import { afterChorus, findChorus, mainAction, type MainAction } from './transport'

/** Столько ждём второго нажатия — пока на экране висит объяснение */
const PRESS_AGAIN_MS = 4500

export type Tab = 'slides' | 'search' | 'bible' | 'songs' | 'order'

function buzz(): void {
  try {
    navigator.vibrate?.(8)
  } catch {
    // Вибрации нет — и не надо
  }
}

export class PhoneActions {
  tab = $state<Tab>('slides')
  /** Что сейчас догружается — подпись в месте касания; null — ничего */
  loading = $state<string | null>(null)
  /** Показанные слайды открытого элемента — «Назад» возвращает по ним */
  private trail: number[] = []
  private turn = 0
  /** Нажатие, которое оборвёт ролик, ждёт повторения */
  private armed: { press: string; until: number } | null = null

  constructor(private parts: PartsStore) {}

  /** Догрузить тексты: песня, глава в основном и во втором переводе */
  ensure = async (
    source: ShowSource,
    translation: string,
    secondary: string | null,
  ): Promise<boolean> => {
    if (source.kind === 'note' || source.kind === 'video') return true
    if (source.kind === 'song') return this.parts.ensureSong(source.id)
    const [main] = await Promise.all([
      this.parts.ensureBook(translation, source.code),
      secondary ? this.parts.ensureBook(secondary, source.code) : true,
    ])
    return main
  }

  /** Палец коснулся строки — тексты можно начинать грузить, не дожидаясь отпускания */
  prefetch(source: ShowSource): Promise<boolean> {
    return this.ensure(source, data.translation, projSettings.secondaryTranslation)
  }

  // ── Открыть ──────────────────────────────────────────

  /**
   * Общий ход: догрузить, открыть, при live — сразу показать. Касание другой
   * строки отменяет предыдущее: открыться должно то, что нажали последним.
   */
  private async open(
    source: ShowSource,
    title: string,
    apply: () => boolean,
    live: boolean,
  ): Promise<void> {
    const turn = ++this.turn
    this.loading = title
    const ready = await this.ensure(source, data.translation, projSettings.secondaryTranslation)
    if (turn !== this.turn) return
    this.loading = null
    if (!ready) {
      ui.notify(`«${title}» не загрузилось. Проверьте интернет и нажмите ещё раз.`)
      return
    }
    show.secondaryCode = projSettings.secondaryTranslation
    if (!apply()) return
    this.trail = []
    this.tab = 'slides'
    if (live) this.showSlide(show.previewIdx)
  }

  openSong(id: number, title: string, live = false, label?: string): Promise<void> {
    return this.open({ kind: 'song', id }, title, () => commands.openSong(id, label), live)
  }

  openRef(code: string, chapter: number, verse: number, title: string, live = false): Promise<void> {
    return this.open(
      { kind: 'bible', code, chapter },
      title,
      () => commands.openRef(code, chapter, verse),
      live,
    )
  }

  openSource(source: HistorySource, title: string, live = false): Promise<void> {
    if (source.kind === 'song') return this.openSong(source.id, title, live, title)
    if (source.kind === 'bible') {
      return this.openRef(source.code, source.chapter, source.verse, title, live)
    }
    return this.open(
      source,
      title,
      () => {
        return commands.openSource(source)
      },
      live,
    )
  }

  openItem(index: number, live = false): Promise<void> {
    const item = setlist.items[index]
    if (!item) return Promise.resolve()
    return this.open(
      itemSource(item),
      item.title,
      () => {
        setlist.open(index)
        return setlist.currentIdx === index
      },
      live,
    )
  }

  // ── Показать ─────────────────────────────────────────

  /**
   * В зале идёт ролик, а нажатие его оборвёт: случайное касание не должно.
   * Первое нажатие предупреждает, второе такое же — выполняется
   */
  private keepsVideo(press: string, text: string): boolean {
    const now = Date.now()
    const again = this.armed?.press === press && now < this.armed.until
    this.armed = null
    if (again || !videoDeck.atComputer || videoDeck.airVideo !== 'shown') return false
    this.armed = { press, until: now + PRESS_AGAIN_MS }
    ui.notify(`В зале идёт ролик. ${text}`)
    return true
  }

  showSlide(index: number): void {
    if (!show.slides[index]) return
    buzz()
    // Музыка картинку не меняет, но два звука сразу не играют: ролик уйдёт и ради неё
    const press = `${JSON.stringify(show.source)} ${index}`
    if (!show.videoOnAir && this.keepsVideo(press, 'Нажмите ещё раз — он уступит экран.')) return
    // Ролик показывает компьютер: команда попросит его или объяснит, почему нельзя
    if (show.kind === 'video') return commands.go()
    const firstSlide = show.kind === 'song' && show.liveIdx < 0
    // Нажали на слайд — ждут, что он появится: чёрный экран уходит сам
    if (show.blackout) commands.toggleBlackout()
    show.setPreview(index)
    // Именно этот слайд, а не следующая строка подсветки
    show.awaitingFirstGo = true
    commands.go()
    this.trail.push(index)
    // Музыку песни знает и включает компьютер
    if (firstSlide && videoDeck.atComputer) videoDeck.ask({ type: 'first-slide' }, null)
  }

  /** Ролик по ссылке из поиска: видео на экран или музыка под слайды */
  openVideo(ref: VideoRef, mode: VideoMode, live = false): Promise<void> {
    return this.open(
      { kind: 'video', mode, ...ref },
      ref.title,
      () => {
        commands.openVideo(ref, mode)
        return true
      },
      live,
    )
  }

  /** Что с открытым роликом: ещё не показан, идёт, стоит; null — открыт не ролик */
  get video(): 'closed' | 'ready' | 'playing' | 'paused' | null {
    const source = show.source
    if (source?.kind !== 'video') return null
    if (!videoDeck.atComputer) return 'closed'
    const player = videoDeck.remotePlayer
    const mine =
      player?.videoId === source.videoId && player.role === (source.mode === 'music' ? 'desk' : 'screen')
    if (!mine || (source.mode === 'video' && !show.videoOnAir)) return 'ready'
    if (isRunning(player)) return 'playing'
    // Паузу нажали раньше, чем ролик тронулся: плеер «готов», но экран уже его
    const held = source.mode === 'video' && videoDeck.airVideo === 'paused'
    return player.phase === 'paused' || held ? 'paused' : 'ready'
  }

  player(command: PlayerCommand): void {
    buzz()
    if (command.type === 'stop' && this.keepsVideo('stop', 'Нажмите «Стоп» ещё раз, чтобы остановить.')) return
    commands.player(command)
  }

  get main(): MainAction {
    const { video } = this
    if (video && video !== 'closed' && !show.blackout) return { kind: 'video', state: video }
    return mainAction({
      // На экране /tv/ ролик не показать — кнопка ведёт к следующему пункту
      slides: video ? 0 : show.slides.length,
      preview: show.previewIdx,
      live: show.liveIdx,
      blackout: show.blackout,
      service: serviceScreen.mode !== 'off',
      canStepLine: projSettings.lineHighlight && show.canStepLine,
      nextItem: setlist.currentIdx + 1 < setlist.items.length ? setlist.currentIdx + 1 : -1,
    })
  }

  runMain(): void {
    const action = this.main
    if (action.kind === 'video') {
      // «Показать» и возвращает с паузы, и снимает заставку поверх ролика
      if (action.state === 'playing') this.player({ type: 'pause' })
      else this.showSlide(0)
    } else if (action.kind === 'show' || action.kind === 'next') this.showSlide(action.slide)
    else if (action.kind === 'line') {
      buzz()
      commands.go()
    } else if (action.kind === 'unblack') this.toggleBlack()
    else if (action.kind === 'item') void this.openItem(action.index)
  }

  back(): void {
    const live = show.liveIdx
    if (live < 0) return commands.prev()
    // Последний в следе — тот, что на экране сейчас
    this.trail.pop()
    const target = this.trail.pop() ?? live - 1
    if (target >= 0) this.showSlide(target)
  }

  get canBack(): boolean {
    return show.liveIdx > 0 || (show.liveIdx < 0 && show.previewIdx > 0) || this.trail.length > 1
  }

  get chorus(): number {
    if (show.kind !== 'song') return -1
    const from = show.liveIdx >= 0 ? show.liveIdx : show.previewIdx
    return findChorus(
      show.slides.map((s) => s.label),
      from,
    )
  }

  showChorus(): void {
    const { chorus } = this
    if (chorus < 0) return
    const from = show.liveIdx
    this.showSlide(chorus)
    show.setPreview(afterChorus(from, chorus, show.slides.length))
  }

  toggleBlack(): void {
    buzz()
    commands.toggleBlackout()
  }

  clear(): void {
    buzz()
    if (this.keepsVideo('clear', 'Нажмите «Убрать» ещё раз, чтобы убрать его.')) return
    if (show.blackout) commands.toggleBlackout()
    commands.clearLive()
  }

  /** Открытое — в порядок служения. Об успехе говорит сама кнопка, не уведомление */
  addToOrder(): boolean {
    const added = setlist.addCurrent()
    if (added) ui.clearNotice()
    return added
  }

  // ── Перевод ──────────────────────────────────────────

  async setTranslation(code: string): Promise<void> {
    const ctx = show.source?.kind === 'bible' ? show.source : null
    if (ctx) {
      const turn = ++this.turn
      this.loading = translationLabel(code)
      const ready = await this.parts.ensureBook(code, ctx.code)
      if (turn !== this.turn) return
      this.loading = null
      if (!ready) return ui.notify('Перевод не загрузился. Проверьте интернет и нажмите ещё раз.')
    }
    commands.setTranslation(code)
  }

  async setSecondary(code: string | null): Promise<void> {
    if (code && show.source?.kind === 'bible') await this.parts.ensureBook(code, show.source.code)
    commands.setSecondaryTranslation(code)
  }
}

export function translationLabel(code: string): string {
  return TRANSLATIONS.find(([c]) => c === code)?.[1] ?? code
}

export function itemSource(item: SetlistEntry): ShowSource {
  if (item.kind === 'song') return { kind: 'song', id: item.id }
  if (item.kind === 'bible') return { kind: 'bible', code: item.code, chapter: item.chapter }
  if (item.kind === 'video') {
    return { kind: 'video', mode: item.mode, videoId: item.videoId, start: item.start, title: item.title }
  }
  return { kind: 'note', title: item.title, text: item.text }
}

/** Открыт именно этот пункт порядка, а не что-то найденное между пунктами */
export function isOpenItem(index: number): boolean {
  const item = setlist.items[index]
  return Boolean(item) && index === setlist.currentIdx && sameSource(show.source, itemSource(item))
}
