/**
 * Слой команд — единая точка входа для UI.
 * Все мутации шоу/данных идут отсюда: здесь пишется история,
 * отсюда же состояние уходит на экран проектора.
 */
import { data } from '../data/db.svelte'
import { sameSource, show } from './show.svelte'
import { ui } from '../ui/notices.svelte'
import { history, type HistorySource } from './history.svelte'
import { projSettings } from '../projection/settings.svelte'
import { serviceScreen } from '../projection/service-screen.svelte'
import { songLangInfo, songLangOf } from '../songs/languages'
import { resolveSong } from '../songs/resolve'
import { videoDeck } from '../video/deck.svelte'
import { videoLibrary } from '../video/library.svelte'
import { isSound, sameTarget, type Ask, type Target } from '../video/remote'
import { isFatalError, playerErrorText, viewerText } from '../video/messages'
import {
  PLAYER_ERROR,
  type PlayerCommand,
  type VideoMode,
  type VideoRef,
} from '../video/protocol'

/** Почему песня не открылась: база её языка ещё едет, упала или песни в ней нет */
function songMissingNotice(id: number, label?: string): string {
  const lang = songLangOf(id)
  const base = `Песни «${songLangInfo(lang).label}»`
  const name = label ? `«${label}»` : `(id ${id})`
  const status = data.songStatus[lang]
  if (status === 'loading') return `${base} ещё загружаются — попробуйте через пару секунд`
  if (status === 'error') return `${base} не загрузились — песня ${name} недоступна`
  return `Песня ${name} не найдена в каталоге`
}

/** Почему ролик сейчас запускать нельзя; null — можно */
function videoObstacle(mode: VideoMode): string | null {
  if (!videoDeck.online) return 'Нет интернета: ролик не заиграет. На экране ничего не изменилось.'
  const status = mode === 'music' ? videoDeck.desk.status : videoDeck.preview.status
  const ref = mode === 'music' ? videoDeck.openMusic : videoDeck.preview.ref
  const lookup = videoDeck.lookupOf(ref?.videoId)
  if (status?.phase === 'error' && isFatalError(status.error)) {
    return playerErrorText(status.error!, lookup)
  }
  // GO нажали раньше, чем ответил плеер, а справка уже знает, что ролика нет
  const unanswered = !status || status.phase === 'loading'
  if (unanswered && lookup === 'missing') {
    return playerErrorText(PLAYER_ERROR.notFound)
  }
  return null
}

/** Есть ли у пульта связь с экраном проектора — сообщает App при запуске */
let screenConnected: () => boolean = () => true
export function watchScreen(connected: () => boolean): void {
  screenConnected = connected
}

/**
 * GO по открытому ролику. Пока в превью тот же ролик, что и в эфире, GO —
 * это пауза и продолжение: второй запуск с начала посреди показа не нужен
 * никому, а Space на видео привыкли нажимать именно так.
 */
function goVideo(mode: VideoMode): string | null {
  if (videoDeck.viewer) return askToShow(mode)
  if (mode === 'music') {
    if (videoDeck.desk.holds(videoDeck.openMusic) && videoDeck.desk.busy && !videoDeck.onAir) {
      videoDeck.command({ type: 'toggle' })
      return null
    }
    const obstacle = videoObstacle(mode)
    if (obstacle) return obstacle
    // Картинка в зале остаётся прежней, но со своим звуком ролик уходит
    if (videoDeck.onAir) {
      show.clear()
      videoDeck.leaveAir()
    }
    videoDeck.startMusic()
    show.awaitingFirstGo = false
    rememberInHistory()
    return null
  }
  const phase = videoDeck.screen.phase
  if (show.videoOnAir && phase !== 'ended' && phase !== 'error') {
    if (serviceScreen.mode !== 'off') {
      serviceScreen.hide()
      videoDeck.command({ type: 'play' })
    } else if (show.blackout) {
      return 'Экран чёрный. Нажмите B, и ролик продолжится.'
    } else videoDeck.command({ type: 'toggle' })
    return null
  }
  const obstacle = openVideoObstacle()
  if (obstacle) return obstacle
  if (serviceScreen.mode !== 'off') serviceScreen.hide()
  applyItemBackground()
  show.go()
  if (show.source?.kind === 'video') videoDeck.takeAir(show.source)
  rememberInHistory()
  return null
}

/** Почему открытый ролик сейчас не показать; null — можно или открыт не ролик */
export function openVideoObstacle(): string | null {
  const source = show.source
  if (source?.kind !== 'video') return null
  const obstacle = videoObstacle(source.mode)
  if (obstacle || source.mode === 'music' || screenConnected()) return obstacle
  return 'Экран проектора не открыт: ролик негде показать. Нажмите «Открыть экран» на компьютере.'
}

/** Телефон: показать ролик может только компьютер — просим его */
function askToShow(mode: VideoMode): string | null {
  if (!videoDeck.atComputer) return viewerText(false, mode)
  const silent = 'Компьютер не ответил. Проверьте, открыт ли на нём пульт, и нажмите ещё раз.'
  return videoDeck.ask({ type: 'show' }, openTarget(), () => ui.notify(silent)) ? null : silent
}

/** Открытый ролик: видео пойдёт на экран, музыка — в плеер пульта */
function openTarget(): Target | null {
  const source = show.source
  if (source?.kind !== 'video') return null
  return { videoId: source.videoId, role: source.mode === 'music' ? 'desk' : 'screen' }
}

/** Компьютер выполняет просьбы телефона — каждую один раз и только свежие */
export function performAsks(asks: readonly Ask[]): void {
  if (videoDeck.viewer) return
  for (const { id, target, command } of videoDeck.takeAsks(asks)) {
    if (command.type === 'show') videoDeck.answerAsk(id, showOpenVideo(target))
    else if (command.type === 'first-slide') startLinkedMusic()
    // Пока просьба ехала, ролик мог смениться: «Стоп» был не этому
    else if (isSound(command) || sameTarget(target, videoDeck.target)) commands.player(command)
  }
}

/** «Показать» с телефона: уже идущий ролик не останавливает, чёрный экран снимает */
function showOpenVideo(target: Target | null): string | null {
  const source = show.source
  if (source?.kind !== 'video' || !sameTarget(target, openTarget())) return 'На компьютере уже открыто другое. Откройте ролик ещё раз.'
  if (show.blackout) show.toggleBlackout()
  const slot = source.mode === 'music' ? videoDeck.desk : videoDeck.screen
  const mine = source.mode === 'music' ? slot.holds(source) : show.videoOnAir
  if (mine && slot.playing && serviceScreen.mode === 'off') return null
  return goVideo(source.mode)
}

/** Песня на экране — включить связанную с ней музыку, как по первому GO */
function startLinkedMusic(): void {
  if (!videoDeck.openMusic || !videoDeck.startWithGo) return
  if (!sameSource(show.air?.source ?? null, show.source)) return
  const obstacle = videoObstacle('music')
  if (obstacle) ui.notify(`Музыка не включилась. ${obstacle.replace(/ На экране.*$/, '')}`)
  else videoDeck.startMusic()
}

/** Пункт порядка служения со своим фоном: включаем вместе с первым слайдом */
function applyItemBackground(): void {
  if (!show.itemBackground) return
  projSettings.setBackground(show.itemBackground)
  show.itemBackground = null
}

function rememberInHistory(): void {
  const source = show.source
  if (!source) return
  if (source.kind === 'bible') {
    const live = show.liveSlide
    if (!live) return
    history.push({
      title: show.title,
      reference: live.reference,
      source: { ...source, verse: live.verse ?? 0 },
    })
  } else if (source.kind === 'song') {
    history.push({ title: show.title, reference: show.baseReference, source })
  } else {
    history.push({ title: source.title, reference: source.title, source })
  }
}

/** Плееры — вслед за открытым элементом, кто бы его ни открыл */
export function followOpen(): void {
  const source = show.source
  if (source?.kind === 'video') {
    const ref = { videoId: source.videoId, start: source.start, title: source.title }
    if (source.mode === 'video') videoDeck.openAsVideo(ref)
    else videoDeck.openAsMusic(ref)
  } else {
    videoDeck.openAsMusic(
      source?.kind === 'song' ? videoLibrary.musicOf(source.id, show.baseReference) : null,
    )
  }
}

/**
 * Эфир сменил другой пульт. Показали слайд или убрали картинку — ролик
 * уступает экран. Наоборот нельзя: чужое состояние ролик не запускает,
 * даже если опоздало и помнит его в эфире.
 */
export function followAir(): void {
  if (videoDeck.viewer) return
  const source = show.air?.source
  if (source?.kind === 'video') {
    if (videoDeck.onAir && videoDeck.screen.holds(source)) return
    show.clear()
  }
  videoDeck.leaveAir()
}

export const commands = {
  /**
   * Открыть песню. label — подпись из порядка служения или истории: по ней
   * песня находится, даже если после обновления базы её id съехал.
   */
  openSong(id: number, label?: string): boolean {
    const song = resolveSong(data.songsById, data.songs, id, label)
    if (!song) {
      ui.notify(songMissingNotice(id, label))
      return false
    }
    show.loadSong(song)
    followOpen()
    return true
  },

  openRef(code: string, chapter: number, verse = 1): boolean {
    if (!show.loadChapter(code, chapter, verse)) {
      ui.notify(`Глава ${code} ${chapter} не найдена в переводе ${data.translation}`)
      return false
    }
    followOpen()
    return true
  },

  openNote(title: string, text: string): void {
    show.loadNote(title, text)
    followOpen()
  },

  /** Открыть ролик YouTube: видео на экран зала или музыку в пульте */
  openVideo(ref: VideoRef, mode: VideoMode): void {
    show.loadVideo(ref, mode)
    if (videoDeck.viewer) return
    videoLibrary.remember(ref)
    followOpen()
    if (!videoDeck.online) {
      ui.notify('Нет интернета: ролик пока не заиграет. Песни и стихи работают как обычно.')
    }
  },

  /** Связать ролик с открытой песней: в следующий раз откроются вместе */
  linkMusic(ref: VideoRef): boolean {
    const source = show.source
    if (source?.kind !== 'song') return false
    videoLibrary.remember(ref)
    videoLibrary.linkSong(source.id, show.baseReference, ref)
    videoDeck.openAsMusic(ref)
    ui.notify(`Музыка связана с песней «${show.title}»`)
    return true
  },

  unlinkMusic(): void {
    if (show.source?.kind !== 'song') return
    videoLibrary.unlinkSong(show.baseReference)
    videoDeck.openAsMusic(null)
  },

  /** Команда плееру — от кнопок, клавиш или другого пульта */
  player(command: PlayerCommand): void {
    if (videoDeck.viewer) {
      if (!videoDeck.ask(command, isSound(command) ? null : videoDeck.target)) ui.notify('Нет связи с компьютером. Нажмите ещё раз, когда она вернётся.')
      return
    }
    if (command.type !== 'stop') {
      videoDeck.command(command)
      return
    }
    if (videoDeck.onAir) {
      show.clear()
      videoDeck.leaveAir()
    } else videoDeck.stopMusic()
  },

  /** Повторно открыть то, что уже было в эфире (история); label — подпись записи */
  openSource(source: HistorySource, label?: string): boolean {
    if (source.kind === 'song') return commands.openSong(source.id, label)
    if (source.kind === 'bible') return commands.openRef(source.code, source.chapter, source.verse)
    if (source.kind === 'video') {
      const { videoId, start, title } = source
      commands.openVideo({ videoId, start, title }, source.mode)
      return true
    }
    commands.openNote(source.title, source.text)
    return true
  },

  go(): void {
    if (!show.slides.length) return
    if (show.source?.kind === 'video') {
      const refusal = goVideo(show.source.mode)
      if (refusal) ui.notify(refusal)
      return
    }
    // GO во время отсчёта или заставки — оператор начинает служение:
    // служебный экран уходит, в эфир идёт превью (а не следующая строка)
    if (serviceScreen.mode !== 'off') serviceScreen.hide()
    // Подсветка строк в песне: GO сначала идёт по строкам живого слайда
    else if (projSettings.lineHighlight && show.stepLine()) return
    applyItemBackground()
    const first = show.awaitingFirstGo
    show.go()
    if (!show.liveSlide) return
    // Экран занял слайд — ролик уступает. Музыка из пульта играет дальше
    videoDeck.leaveAir()
    if (first) startLinkedMusic()
    rememberInHistory()
  },

  next(): void {
    show.next()
  },

  prev(): void {
    show.prev()
  },

  toggleBlackout(): void {
    show.toggleBlackout()
  },

  clearLive(): void {
    show.clear()
    serviceScreen.hide()
    videoDeck.leaveAir()
  },

  /** Второй перевод на экране; null — выключить */
  setSecondaryTranslation(code: string | null): void {
    projSettings.setParallel({ secondaryTranslation: code })
    show.secondaryCode = projSettings.secondaryTranslation
    show.refreshSecondary()
  },

  setTranslation(code: string): boolean {
    if (!data.bibles[code]) {
      ui.notify(`Перевод ${code} ещё не загружен`)
      return false
    }
    data.selectTranslation(code)
    show.reloadForTranslation()
    return true
  },
}
