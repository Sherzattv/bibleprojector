/**
 * Связи роликов с остальным пультом: сеть, порядок служения, экран и
 * клавиатура. Вызывать при инициализации корневого компонента пульта.
 */
import type { ProjectorLink } from '../projector/link.svelte'
import { watchScreen } from '../show/commands.svelte'
import { setlist } from '../show/setlist.svelte'
import { show } from '../show/show.svelte'
import { videoDeck } from './deck.svelte'

export function wireVideo(projector: ProjectorLink): void {
  watchScreen(() => projector.connected)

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
    const sync = () => (videoDeck.online = navigator.onLine !== false)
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
