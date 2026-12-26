/**
 * Состояние пульта целиком — чтобы телефон после обрыва вернулся туда же, где
 * был, а второй пульт того же экрана видел то же самое. Снимок собирается из
 * обычных хранилищ пульта и раскладывается обратно в них же.
 */
import { bookTitleIn } from '../bible/books'
import { data } from '../data/db.svelte'
import { serviceScreen } from '../projection/service-screen.svelte'
import { projSettings } from '../projection/settings.svelte'
import { normalizeEntry, normalizeItemBackground, type SetlistEntry } from '../show/setlist-entries'
import { setlist } from '../show/setlist.svelte'
import { sameSource, show, type OnAir, type ShowSlide, type ShowSource } from '../show/show.svelte'
import { followAir, followOpen, openVideoObstacle, performAsks } from '../show/commands.svelte'
import { ui } from '../ui/notices.svelte'
import { videoDeck } from '../video/deck.svelte'
import { normalizeVideoRef } from '../video/protocol'
import { normalizeReport, shiftReport, type VideoReport } from '../video/remote'
import { resolveSong } from '../songs/resolve'
import { asRecord } from '../utils/storage'
import { shiftClock } from './clock'

export interface Session {
  v: 1
  translation: string
  /** Открытый элемент; label — подпись, по ней песня находится и в другой базе */
  open: {
    source: ShowSource
    label: string
    preview: number
    fresh: boolean
    background: { preset: string; palette: string } | null
  } | null
  air: OnAir | null
  /**
   * Ролик YouTube: компьютер докладывает, что с ним, телефон просит. Само
   * состояние ролик не запускает — только свежая просьба (video/remote.ts)
   */
  video: VideoReport
  line: number
  blackout: boolean
  service: unknown
  setlist: SetlistEntry[]
  current: number
}

/** Тексты для чужого состояния могли ещё не приехать — догрузить их */
export type EnsureSource = (
  source: ShowSource,
  translation: string,
  secondary: string | null,
) => Promise<boolean>

export function takeSession(): Session {
  return {
    v: 1,
    translation: data.translation,
    open: show.source
      ? {
          source: $state.snapshot(show.source) as ShowSource,
          label: show.baseReference,
          preview: show.previewIdx,
          fresh: show.awaitingFirstGo,
          background: show.itemBackground ? { ...show.itemBackground } : null,
        }
      : null,
    air: show.air,
    video: videoDeck.report(videoDeck.viewer ? null : openVideoObstacle()),
    line: show.liveLine,
    blackout: show.blackout,
    service: serviceScreen.snapshot(),
    setlist: $state.snapshot(setlist.items) as SetlistEntry[],
    current: setlist.currentIdx,
  }
}

function index(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : fallback
}

function normalizeSource(raw: unknown): ShowSource | null {
  const r = asRecord(raw)
  if (r.kind === 'song' && typeof r.id === 'number') return { kind: 'song', id: r.id }
  if (r.kind === 'bible' && typeof r.code === 'string' && typeof r.chapter === 'number') {
    return { kind: 'bible', code: r.code, chapter: r.chapter }
  }
  if (r.kind === 'note' && typeof r.title === 'string' && typeof r.text === 'string') {
    return { kind: 'note', title: r.title, text: r.text }
  }
  if (r.kind === 'video') {
    const ref = normalizeVideoRef(r)
    return ref && { kind: 'video', mode: r.mode === 'music' ? 'music' : 'video', ...ref }
  }
  return null
}

function normalizeAir(raw: unknown): OnAir | null {
  const r = asRecord(raw)
  const s = asRecord(r.slide)
  const source = normalizeSource(r.source)
  if (!source || typeof s.text !== 'string' || typeof s.reference !== 'string') return null
  const second = asRecord(s.secondary)
  const slide: ShowSlide = {
    label: typeof s.label === 'string' ? s.label : '',
    text: s.text,
    reference: s.reference,
    ...(typeof s.verse === 'number' ? { verse: s.verse } : {}),
    ...(typeof second.text === 'string' && typeof second.reference === 'string'
      ? { secondary: { text: second.text, reference: second.reference } }
      : {}),
  }
  return { kind: source.kind, source, index: index(r.index), slide }
}

/** Снимок с другого устройства: другая версия или мусор пульт не роняют */
export function normalizeSession(raw: unknown): Session | null {
  const r = asRecord(raw)
  if (r.v !== 1) return null
  const o = asRecord(r.open)
  const source = normalizeSource(o.source)
  return {
    v: 1,
    translation: typeof r.translation === 'string' ? r.translation : data.translation,
    open: source
      ? {
          source,
          label: typeof o.label === 'string' ? o.label : '',
          preview: index(o.preview),
          fresh: o.fresh === true,
          background: normalizeItemBackground(o.background) ?? null,
        }
      : null,
    air: normalizeAir(r.air),
    video: normalizeReport(r.video),
    line: index(r.line),
    blackout: r.blackout === true,
    service: r.service,
    setlist: Array.isArray(r.setlist)
      ? r.setlist.map(normalizeEntry).filter((e): e is SetlistEntry => e !== null)
      : [],
    current: index(r.current, -1),
  }
}

/** Момент окончания отсчёта — по часам сервера или по своим */
export function shiftSession(session: Session, ms: number): Session {
  return {
    ...session,
    service: shiftClock(session.service, ms),
    video: shiftReport(session.video, ms),
  }
}

/** Всё, для чего не нужны тексты: эфир, порядок, настройки, заставка */
export function applyLive(session: Session, settings: unknown): void {
  projSettings.restore(settings)
  serviceScreen.restore(session.service)
  setlist.restore(session.setlist, session.current)
  show.restoreAir(session.air, session.line)
  const refusal = videoDeck.receive(session.video)
  if (refusal) ui.notify(refusal)
  followAir()
  show.blackout = session.blackout
}

/**
 * Открыть то же, что открыто на другом пульте. stale() — за время загрузки
 * оператор успел сделать что-то сам: тогда его действие важнее. done() зовём
 * тут же, в одном такте с изменениями: иначе пульт примет их за действие
 * оператора и отправит обратно.
 */
export async function applyOpen(
  session: Session,
  ensure: EnsureSource,
  stale: () => boolean,
  done: () => void,
): Promise<void> {
  await openSame(session, ensure, stale, done)
  // После done(): что изменится здесь, должно уйти всем пультам как новое.
  // Просьбы выполняем, даже если открыть не вышло: паузу нажали всё равно
  if (!videoDeck.viewer) videoDeck.retitle()
  performAsks(session.video.asks)
}

async function openSame(
  session: Session,
  ensure: EnsureSource,
  stale: () => boolean,
  done: () => void,
): Promise<void> {
  const { open, translation } = session
  const secondary = projSettings.secondaryTranslation
  const same =
    open !== null &&
    sameSource(show.source, open.source) &&
    data.translation === translation &&
    show.secondaryCode === secondary
  if (open && !same) {
    const ready = await ensure(open.source, translation, secondary)
    if (stale()) return
    if (data.translation !== translation && data.bibles[translation]) {
      data.selectTranslation(translation)
    }
    show.secondaryCode = secondary
    if (!ready || !load(open.source, open.label)) return done()
  }
  if (open) {
    // Название ролика компьютер узнаёт от YouTube позже, чем его открыли
    if (open.source.kind === 'video') show.renameVideo(open.source.videoId, open.source.title)
    show.setPreview(open.preview)
    show.awaitingFirstGo = open.fresh
    show.itemBackground = normalizeItemBackground(open.background) ?? null
  }
  done()
}

function load(source: ShowSource, label: string): boolean {
  const loaded = loadSource(source, label)
  if (loaded) followOpen()
  return loaded
}

function loadSource(source: ShowSource, label: string): boolean {
  if (source.kind === 'video') {
    show.loadVideo({ videoId: source.videoId, start: source.start, title: source.title }, source.mode)
    return true
  }
  if (source.kind === 'note') {
    show.loadNote(source.title, source.text)
    return true
  }
  if (source.kind === 'bible') return show.loadChapter(source.code, source.chapter)
  const song = resolveSong(data.songsById, data.songs, source.id, label)
  if (!song?.text) return false
  show.loadSong(song)
  return true
}

/** Подпись элемента для списков: «От Иоанна 3» */
export function sourceTitle(source: ShowSource): string {
  if (source.kind === 'bible') return `${bookTitleIn(source.code, data.translation)} ${source.chapter}`
  if (source.kind === 'note' || source.kind === 'video') return source.title
  return data.songsById.get(source.id)?.title ?? 'Песня'
}
