<script lang="ts">
  import { show } from '../../lib/show/show.svelte'
  import type { PhoneActions } from '../actions.svelte'

  /** «А теперь двадцать пятый стих»: номер — и он на экране */
  interface Props {
    actions: PhoneActions
    onclose: () => void
  }
  let { actions, onclose }: Props = $props()
</script>

<p class="text-sm text-muted">{show.title}. Стих появится на экране сразу.</p>
<div class="grid grid-cols-6 gap-1.5">
  {#each show.slides as slide, i (i)}
    <button
      class="h-12 rounded border bg-panel {i === show.liveIdx ? 'border-live text-live-ink' : 'border-stroke-2'}"
      onclick={() => {
        actions.tab = 'slides'
        actions.showSlide(i)
        onclose()
      }}>{slide.verse ?? i + 1}</button
    >
  {/each}
</div>
