<script lang="ts">
  import { ui } from '../../lib/ui/notices.svelte'

  const NOTICE_MS = 4500
  $effect(() => {
    if (!ui.lastNotice) return
    const id = setTimeout(() => ui.clearNotice(), NOTICE_MS)
    return () => clearTimeout(id)
  })
</script>

{#if ui.lastNotice}
  <div role="status" class="absolute inset-x-3 top-24 z-50">
    <button
      class="w-full rounded-md border border-stroke-2 bg-active px-4 py-3 text-left text-base"
      onclick={() => ui.clearNotice()}>{ui.lastNotice}</button
    >
  </div>
{/if}
