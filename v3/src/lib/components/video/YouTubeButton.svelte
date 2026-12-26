<script lang="ts">
  import { MonitorPlay, Music, SquarePlay } from '@lucide/svelte'
  import Popover from '../ui/Popover.svelte'
  import LinkField from './LinkField.svelte'
  import { commands } from '../../show/commands.svelte'
  import { show } from '../../show/show.svelte'
  import type { VideoMode, VideoRef } from '../../video/protocol'

  /** Кнопка в шапке: вставить ссылку и выбрать, что с роликом делать */
  let found = $state.raw<VideoRef | null>(null)
  const song = $derived(show.kind === 'song' ? show.title : null)

  function open(mode: VideoMode, ref: VideoRef | null, close: () => void) {
    if (!ref) return
    // Музыку к открытой песне сразу и связываем с ней
    if (mode === 'music' && song) commands.linkMusic(ref)
    else commands.openVideo(ref, mode)
    close()
  }

  const choice =
    'flex h-9 w-full items-center gap-2.5 rounded border border-stroke-2 bg-panel px-2.5 text-left text-base text-ink hover:border-accent hover:bg-hover'
</script>

<Popover label="YouTube" panelClass="flex w-96 flex-col gap-2.5 p-3">
  {#snippet trigger({ open: isOpen, toggle })}
    <button
      onclick={toggle}
      aria-expanded={isOpen}
      title="Показать ролик YouTube или включить с него музыку"
      class="youtube-button flex h-7 items-center gap-1.5 rounded border bg-panel-2 px-2.5 text-sm font-medium text-ink hover:bg-hover
             {isOpen ? 'border-accent' : 'border-stroke-2'}"
    >
      <SquarePlay size={14} class="text-live" /><span>YouTube</span>
    </button>
  {/snippet}
  {#snippet children({ close })}
    <LinkField
      onlink={(ref) => (found = ref)}
      onpick={(ref) => open('video', ref, close)}
      onsubmit={() => open('video', found, close)}
    />
    {#if found}
      <button class={choice} onclick={() => open('video', found, close)}>
        <MonitorPlay size={15} class="shrink-0 text-accent" />
        <span class="flex-1">Видео на экран зала</span>
        <kbd class="font-mono text-2xs text-faint">Enter</kbd>
      </button>
      <button class={choice} onclick={() => open('music', found, close)}>
        <Music size={15} class="shrink-0 text-accent" />
        <span class="min-w-0 flex-1 truncate">
          {song ? `Музыка к песне «${song}»` : 'Музыка, на экране наши слайды'}
        </span>
      </button>
    {/if}
    <p class="text-2xs text-faint">
      Ролики показывает плеер YouTube. Действуют
      <a class="underline hover:text-muted" href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">условия YouTube</a>
      и
      <a class="underline hover:text-muted" href="https://policies.google.com/privacy" target="_blank" rel="noopener">политика Google</a>.
    </p>
  {/snippet}
</Popover>
