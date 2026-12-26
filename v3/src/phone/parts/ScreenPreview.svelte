<script lang="ts">
  import { projSettings } from '../../lib/projection/settings.svelte'
  import { currentContent } from '../../lib/projector/sync.svelte'
  import { SimpleView } from '../../tv/simple-view'
  import '../../tv/simple-view.css'

  /**
   * Уменьшенная копия экрана: рисует тот же код, что и простой экран
   * телевизора, на холсте 1280×720 — строки переносятся так же, как в зале.
   */
  const WIDTH = 1280
  const HEIGHT = 720

  let box = $state<HTMLDivElement>()
  let stage = $state<HTMLDivElement>()
  let width = $state(0)
  let view = $state.raw<SimpleView | null>(null)

  $effect(() => {
    if (!stage) return
    const v = new SimpleView(stage, () => WIDTH)
    view = v
    return () => {
      v.destroy()
      view = null
    }
  })
  $effect(() => {
    view?.show(currentContent(), { ...projSettings.snapshot(), transition: 'cut' })
  })
</script>

<div bind:this={box} bind:clientWidth={width} class="relative aspect-video w-full overflow-hidden bg-black" aria-hidden="true">
  <div
    class="absolute top-0 left-0 origin-top-left"
    style="width: {WIDTH}px; height: {HEIGHT}px; transform: scale({width / WIDTH})"
  >
    <div bind:this={stage}></div>
  </div>
</div>
