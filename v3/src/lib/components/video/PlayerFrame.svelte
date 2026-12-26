<script lang="ts">
  import { untrack } from 'svelte'
  import { VideoPlayer } from '../../video/player'
  import { createYouTubeDriver } from '../../video/youtube-driver'
  import type { PlayerStatus, VideoPlan } from '../../video/protocol'

  /**
   * Плеер YouTube, который следует плану. Поверх него ничего не рисуем и
   * частями не закрываем — таковы правила YouTube; всё остальное (подписи,
   * кнопки) живёт рядом.
   */
  interface Props {
    plan: VideoPlan | null
    /** Плеер сейчас на виду — только тогда ему можно играть */
    visible: boolean
    /** Кнопки самого YouTube */
    controls?: boolean
    onstatus: (status: PlayerStatus) => void
    /** Плеер пора показать или убрать; вызывается до запуска */
    onshown?: (shown: boolean) => void
    canSound?: () => boolean
  }
  let { plan, visible, controls = false, onstatus, onshown, canSound }: Props = $props()

  let host = $state<HTMLDivElement>()
  let player = $state.raw<VideoPlayer | null>(null)

  $effect(() => {
    if (!host) return
    const created = new VideoPlayer({
      host,
      createDriver: createYouTubeDriver,
      controls: untrack(() => controls),
      onStatus: (status) => onstatus(status),
      onShown: (shown) => onshown?.(shown),
      canSound: () => canSound?.() ?? true,
    })
    player = created
    return () => {
      created.destroy()
      player = null
    }
  })

  $effect(() => {
    const target = player
    const next = plan
    const seen = visible
    // Плеер отвечает сразу и пишет в состояние пульта — это не зависимости
    untrack(() => target?.update(next, seen))
  })

  export function retryBlocked() {
    player?.retryBlocked()
  }
</script>

<div bind:this={host} class="size-full bg-black"></div>
