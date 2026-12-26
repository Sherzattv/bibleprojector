/**
 * Что пульт помнит о роликах: недавние и связи «песня → музыка с YouTube».
 * Связь хранит и подпись песни: после обновления базы её id может съехать.
 */
import {
  asRecord,
  createBrowserStore,
  createMemoryStore,
  readJson,
  writeJson,
  type TextStore,
} from '../utils/storage'
import { FALLBACK_TITLE, normalizeVideoRef, type VideoRef } from './protocol'

const RECENT_KEY = 'bp3-videos-recent-v1'
const MUSIC_KEY = 'bp3-song-music-v1'
const RECENT_MAX = 12
const LINKS_MAX = 2000

export interface SongMusic extends VideoRef {
  songId: number
  /** Подпись песни — «Название · № 12» */
  label: string
}

export class VideoLibrary {
  recent = $state.raw<VideoRef[]>([])
  songs = $state.raw<SongMusic[]>([])
  private store: TextStore

  constructor(store: TextStore = createBrowserStore()) {
    this.store = store
    this.load()
  }

  private load() {
    const recent = readJson(this.store, RECENT_KEY)
    this.recent = (Array.isArray(recent) ? recent : [])
      .map(normalizeVideoRef)
      .filter((r) => r !== null)
      .slice(0, RECENT_MAX)
    const songs = readJson(this.store, MUSIC_KEY)
    this.songs = (Array.isArray(songs) ? songs : [])
      .map((value) => {
        const ref = normalizeVideoRef(value)
        const raw = asRecord(value)
        return ref && Number.isInteger(raw.songId) && typeof raw.label === 'string'
          ? { ...ref, songId: raw.songId as number, label: raw.label }
          : null
      })
      .filter((s) => s !== null)
      .slice(-LINKS_MAX)
  }

  remember(ref: VideoRef) {
    this.recent = [
      { ...ref },
      ...this.recent.filter((r) => r.videoId !== ref.videoId),
    ].slice(0, RECENT_MAX)
    writeJson(this.store, RECENT_KEY, this.recent)
  }

  forget(videoId: string) {
    this.recent = this.recent.filter((r) => r.videoId !== videoId)
    writeJson(this.store, RECENT_KEY, this.recent)
  }

  /** Музыка песни: по id с той же подписью, иначе — по подписи */
  musicOf(songId: number, label: string): VideoRef | null {
    const link =
      this.songs.find((s) => s.songId === songId && s.label === label) ??
      this.songs.find((s) => s.label === label)
    return link ? { videoId: link.videoId, start: link.start, title: link.title } : null
  }

  linkSong(songId: number, label: string, ref: VideoRef) {
    this.songs = [
      ...this.songs.filter((s) => s.label !== label),
      { songId, label, videoId: ref.videoId, start: ref.start, title: ref.title },
    ].slice(-LINKS_MAX)
    writeJson(this.store, MUSIC_KEY, this.songs)
  }

  unlinkSong(label: string) {
    this.songs = this.songs.filter((s) => s.label !== label)
    writeJson(this.store, MUSIC_KEY, this.songs)
  }

  /** Название пришло позже ссылки — подписываем то, что уже запомнили */
  rename(videoId: string, title: string) {
    const named = <T extends VideoRef>(r: T): T =>
      r.videoId === videoId && r.title === FALLBACK_TITLE ? { ...r, title } : r
    if (this.recent.some((r) => named(r) !== r)) {
      this.recent = this.recent.map(named)
      writeJson(this.store, RECENT_KEY, this.recent)
    }
    if (this.songs.some((s) => named(s) !== s)) {
      this.songs = this.songs.map(named)
      writeJson(this.store, MUSIC_KEY, this.songs)
    }
  }

  /** Для тестов: подменить хранилище */
  reset(store: TextStore = createMemoryStore()) {
    this.store = store
    this.load()
  }
}

export const videoLibrary = new VideoLibrary()
