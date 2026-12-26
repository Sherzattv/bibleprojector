/**
 * Пульт → экран проектора: всё, что уходит в эфир, и свои файлы оператора.
 * Вызывать при инициализации корневого компонента пульта.
 */
import { buildContent, type ProjectionContent } from '../projection/content'
import { projSettings } from '../projection/settings.svelte'
import { serviceScreen } from '../projection/service-screen.svelte'
import { mediaLibrary } from '../media/library.svelte'
import { show } from '../show/show.svelte'
import { ui } from '../ui/notices.svelte'
import { videoDeck } from '../video/deck.svelte'
import type { ProjectorLink } from './link.svelte'

/** Что сейчас в эфире — единственное место, где состояние пульта становится картинкой */
export function currentContent(): ProjectionContent {
  const source = show.air?.source
  return buildContent({
    blackout: show.blackout,
    kind: show.liveKind,
    liveSlide: show.liveSlide,
    line: projSettings.lineHighlight ? show.liveLine : undefined,
    service: serviceScreen.content(),
    video: source?.kind === 'video' && videoDeck.showsVideo ? source : null,
  })
}

export function syncProjector(projector: ProjectorLink): void {
  // Свои файлы оператора: подняли из IndexedDB — экран спросит их сам
  $effect(() => {
    void mediaLibrary.init()
  })
  projector.onMediaRequest = (slot) => {
    mediaLibrary
      .payload(slot)
      .then((p) => {
        if (p) projector.sendMedia(p)
      })
      .catch(() => ui.notify('Не удалось прочитать свой файл — загрузите его заново.'))
  }

  // Пока экран закрыт чёрным или заставкой, ролик стоит на паузе и с экрана
  // убран: играть из плеера, которого не видно, YouTube не разрешает
  const covered = () => show.blackout || serviceScreen.mode !== 'off'
  projector.onVideoStatus = (status) => videoDeck.acceptScreen(status, covered())
  projector.videoOnHello = () => videoDeck.screenPlanAfterReload(covered())

  // Любое изменение эфира или настроек мгновенно уезжает на экран проектора
  $effect(() => {
    projector.sendState(
      currentContent(),
      // $state.snapshot: вложенные ссылки — прокси, BroadcastChannel их не клонирует
      { ...projSettings.snapshot(), media: $state.snapshot(mediaLibrary.refs) },
      videoDeck.screenPlan(covered()),
    )
  })
}
