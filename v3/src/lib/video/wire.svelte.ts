/**
 * Связи роликов с остальным пультом: сеть, порядок служения, экран и
 * клавиатура. Вызывать при инициализации корневого компонента пульта.
 */
import { untrack } from 'svelte'
import type { ProjectorLink } from '../projector/link.svelte'
import { watchScreen } from '../show/commands.svelte'
import { setlist } from '../show/setlist.svelte'
import { show } from '../show/show.svelte'
import { serviceScreen } from '../projection/service-screen.svelte'
import { asRecord } from '../utils/storage'
import { videoDeck } from './deck.svelte'
import { normalizeVideoPlan, normalizeVideoRef } from './protocol'

/** Ролик в эфире: запись живёт только в этой вкладке */
const AIR_KEY = 'bp3-video-air'
/**
 * Старше — это уже не «нажали F5», а новый запуск: сам собой ролик тогда
 * начинаться не должен
 */
const AIR_FRESH_MS = 15_000

export function wireVideo(projector: ProjectorLink): void {
  watchScreen(() => projector.connected)
  restoreAir()
  $effect(keepAir)

  // Доиграл — следующий пункт уже в превью: оператору остаётся один GO.
  // Если он успел открыть что-то сам, его выбор не трогаем
  videoDeck.onEnded = () => {
    if (show.videoOnAir) setlist.openNext()
  }
  videoDeck.onTitle = (videoId, title) => {
    show.renameVideo(videoId, title)
    setlist.renameVideo(videoId, title)
  }

  $effect(() => {
    const sync = () => {
      const online = navigator.onLine !== false
      const back = online && !untrack(() => videoDeck.online)
      videoDeck.online = online
      if (back) untrack(() => videoDeck.recover())
    }
    sync()
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
    }
  })

  $effect(returnKeysFromPlayer)
}

/** Пульт перезагрузили, пока шёл ролик: зал не должен этого заметить */
function restoreAir(): void {
  try {
    const saved = asRecord(JSON.parse(sessionStorage.getItem(AIR_KEY) ?? 'null'))
    sessionStorage.removeItem(AIR_KEY)
    const ref = normalizeVideoRef(saved.ref)
    const plan = normalizeVideoPlan(saved.plan)
    const age = Date.now() - Number(saved.at)
    if (!ref || !plan || !(age >= 0 && age < AIR_FRESH_MS)) return
    show.loadVideo(ref, 'video')
    show.go()
    videoDeck.restoreAir({ ref, plan, time: Number(saved.time) || plan.startAt })
  } catch {
    // Хранилище недоступно или запись битая — пульт стартует как обычно
  }
}

function keepAir(): () => void {
  const save = () => {
    try {
      const covered = show.blackout || serviceScreen.mode !== 'off'
      const air = videoDeck.airSnapshot(covered)
      if (air) sessionStorage.setItem(AIR_KEY, JSON.stringify({ ...air, at: Date.now() }))
      else sessionStorage.removeItem(AIR_KEY)
    } catch {
      // Без хранилища ролик просто не вернётся после перезагрузки
    }
  }
  const timer = setInterval(save, 1000)
  window.addEventListener('pagehide', save)
  return () => {
    clearInterval(timer)
    window.removeEventListener('pagehide', save)
  }
}

/**
 * Нажатие на плеер («Пропустить рекламу») уносит клавиатуру внутрь YouTube:
 * Space перестал бы листать слайды. Само нажатие плеер уже получил, поэтому
 * клавиши сразу возвращаем пульту. Возвращает отмену.
 */
function returnKeysFromPlayer(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const onBlur = () => {
    timer = setTimeout(() => {
      const active = document.activeElement
      if (!(active instanceof HTMLIFrameElement) || !('youtubePlayer' in active.dataset)) return
      active.blur()
      window.focus()
    }, 0)
  }
  window.addEventListener('blur', onBlur)
  return () => {
    clearTimeout(timer)
    window.removeEventListener('blur', onBlur)
  }
}
