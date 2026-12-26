<script lang="ts">
  import type { Snippet } from 'svelte'
  import { SquarePlay } from '@lucide/svelte'
  import { posterUrl } from '../../video/youtube-url'

  /** Кадр ролика картинкой — там, где самому плееру не место */
  interface Props {
    videoId: string
    class?: string
    children?: Snippet
  }
  let { videoId, class: className = '', children }: Props = $props()

  let failed = $state<string | null>(null)
</script>

<div class="relative overflow-hidden bg-black {className}">
  {#if failed !== videoId}
    <img
      src={posterUrl(videoId)}
      alt=""
      class="absolute inset-0 size-full object-cover"
      onerror={() => (failed = videoId)}
    />
  {:else}
    <!-- Без интернета картинки нет, но ролик остаётся узнаваемым местом -->
    <span class="absolute inset-0 grid place-items-center text-faint"><SquarePlay size={20} /></span>
  {/if}
  {@render children?.()}
</div>
