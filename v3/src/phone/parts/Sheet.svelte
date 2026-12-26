<script lang="ts">
  import { X } from '@lucide/svelte'
  import type { Snippet } from 'svelte'

  /** Лист снизу: открывается под пальцем, закрывается касанием мимо и крестиком */
  interface Props {
    title: string
    onclose: () => void
    children: Snippet
  }
  let { title, onclose, children }: Props = $props()
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<div class="absolute inset-0 z-40 flex flex-col justify-end">
  <button class="min-h-0 flex-1 bg-black/60" aria-label="Закрыть" tabindex="-1" onclick={onclose}></button>
  <div
    role="dialog"
    aria-modal="true"
    aria-label={title}
    class="safe-bottom flex max-h-[82%] flex-col border-t border-stroke-2 bg-panel-2"
  >
    <div class="flex shrink-0 items-center justify-between pt-2 pr-2 pl-4">
      <h2 class="text-xl font-semibold">{title}</h2>
      <button class="grid size-12 place-items-center text-muted" aria-label="Закрыть" onclick={onclose}>
        <X size={22} />
      </button>
    </div>
    <div class="scroll flex flex-col gap-4 px-4 pt-1 pb-4">{@render children()}</div>
  </div>
</div>
