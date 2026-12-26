<script lang="ts">
  import { ClipboardPaste, X } from '@lucide/svelte'
  import { textField } from '../ui/styles'
  import { videoLibrary } from '../../video/library.svelte'
  import { FALLBACK_TITLE, type VideoRef } from '../../video/protocol'
  import { formatTime, parseYouTubeLink } from '../../video/youtube-url'
  import VideoPoster from './VideoPoster.svelte'

  /** Поле для ссылки YouTube и недавние ролики под ним */
  interface Props {
    /** Ролик из поля распознан; null — поле пустое или там не ролик */
    onlink: (ref: VideoRef | null) => void
    /** Выбрали недавний */
    onpick: (ref: VideoRef) => void
    onsubmit: () => void
  }
  let { onlink, onpick, onsubmit }: Props = $props()

  let text = $state('')
  let input: HTMLInputElement
  const link = $derived(parseYouTubeLink(text))
  const problem = $derived(
    !text.trim()
      ? null
      : link === null
        ? 'Это не ссылка YouTube. Она выглядит так: youtube.com/watch?v=…'
        : link.kind === 'unsupported'
          ? link.reason
          : null,
  )

  $effect(() => input.focus())

  $effect(() => {
    if (link?.kind !== 'video') return onlink(null)
    const known = videoLibrary.recent.find((r) => r.videoId === link.videoId)
    onlink({ videoId: link.videoId, start: link.start, title: known?.title ?? FALLBACK_TITLE })
  })

  async function paste() {
    try {
      text = await navigator.clipboard.readText()
    } catch {
      // Браузер не дал читать буфер — остаётся Ctrl+V, поле уже в фокусе
    }
    input.focus()
  }
</script>

<div class="flex gap-1.5">
  <input
    bind:this={input}
    bind:value={text}
    onkeydown={(e) => {
      if (e.key === 'Enter' && link?.kind === 'video') onsubmit()
    }}
    class="{textField} min-w-0 flex-1"
    placeholder="Ссылка на ролик"
    aria-label="Ссылка на ролик YouTube"
    autocomplete="off"
    spellcheck="false"
  />
  <button
    type="button"
    onclick={paste}
    class="flex h-7 shrink-0 items-center gap-1.5 rounded border border-stroke-2 bg-panel px-2 text-sm text-muted hover:bg-hover hover:text-ink"
  >
    <ClipboardPaste size={13} />Вставить
  </button>
</div>
{#if problem}
  <p class="text-xs text-amber" role="alert">{problem}</p>
{/if}

{#if link?.kind !== 'video' && videoLibrary.recent.length}
  <div class="-mx-3 max-h-56 overflow-y-auto border-t border-stroke pt-1.5" aria-label="Недавние ролики" role="list">
    {#each videoLibrary.recent as ref (ref.videoId)}
      <div class="group flex items-center pr-2 hover:bg-hover" role="listitem">
        <button
          type="button"
          onclick={() => onpick(ref)}
          class="flex min-w-0 flex-1 items-center gap-2.5 py-1 pl-3 text-left"
        >
          <VideoPoster videoId={ref.videoId} class="h-7 w-12 shrink-0 rounded" />
          <span class="min-w-0 flex-1 truncate text-base">{ref.title}</span>
          {#if ref.start}<span class="font-mono text-xs text-faint">с {formatTime(ref.start)}</span>{/if}
        </button>
        <button
          type="button"
          onclick={() => videoLibrary.forget(ref.videoId)}
          class="ml-1 grid size-6 shrink-0 place-items-center rounded text-faint opacity-0 group-hover:opacity-100 hover:text-live focus-visible:opacity-100"
          aria-label="Убрать «{ref.title}» из недавних"
        ><X size={12} /></button>
      </div>
    {/each}
  </div>
{/if}
