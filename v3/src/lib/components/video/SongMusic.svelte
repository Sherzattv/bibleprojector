<script lang="ts">
  import { Music, Unlink } from '@lucide/svelte'
  import Popover from '../ui/Popover.svelte'
  import LinkField from './LinkField.svelte'
  import VideoPoster from './VideoPoster.svelte'
  import { commands } from '../../show/commands.svelte'
  import { videoDeck } from '../../video/deck.svelte'
  import type { VideoRef } from '../../video/protocol'

  /** Музыка открытой песни: связать ролик, сменить или убрать связь */
  const linked = $derived(videoDeck.openMusic)
  let found = $state.raw<VideoRef | null>(null)

  function link(ref: VideoRef | null, close: () => void) {
    if (ref && commands.linkMusic(ref)) close()
  }
</script>

<Popover label="Музыка песни" panelClass="flex w-80 flex-col gap-2.5 p-3">
  {#snippet trigger({ open, toggle })}
    <button
      onclick={toggle}
      aria-expanded={open}
      class="flex h-6 max-w-64 items-center gap-1.5 rounded border px-2 text-sm hover:bg-hover hover:text-ink
             {linked ? 'border-accent/50 bg-accent-dim text-ink' : 'border-stroke-2 bg-panel-2 text-muted'}"
    >
      <Music size={12} class="shrink-0" />
      <span class="truncate">{linked ? linked.title : 'Музыка с YouTube'}</span>
    </button>
  {/snippet}
  {#snippet children({ close })}
    {#if linked}
      <div class="flex items-center gap-2.5">
        <VideoPoster videoId={linked.videoId} class="h-9 w-16 shrink-0 rounded" />
        <span class="min-w-0 flex-1 text-base leading-snug">{linked.title}</span>
        <button
          class="flex h-7 shrink-0 items-center gap-1.5 rounded border border-stroke-2 bg-panel px-2 text-sm text-muted hover:text-live"
          onclick={() => {
            commands.unlinkMusic()
            close()
          }}
        ><Unlink size={12} />Убрать</button>
      </div>
      <label class="flex items-center gap-2 text-sm text-muted">
        <input
          type="checkbox"
          class="accent-accent"
          checked={videoDeck.startWithGo}
          onchange={(e) => videoDeck.setStartWithGo(e.currentTarget.checked)}
        />
        Включать музыку вместе с первым GO
      </label>
      <p class="text-xs text-faint">Другой ролик для этой песни:</p>
    {:else}
      <p class="text-sm text-muted">Музыка с YouTube, на экране наши слайды. Ролик запомнится для этой песни.</p>
    {/if}
    <LinkField onlink={(ref) => (found = ref)} onpick={(ref) => link(ref, close)} onsubmit={() => link(found, close)} />
    {#if found}
      <button
        class="h-7 rounded bg-accent text-sm font-semibold text-white hover:brightness-110"
        onclick={() => link(found, close)}
      >Связать с песней</button>
    {/if}
  {/snippet}
</Popover>
