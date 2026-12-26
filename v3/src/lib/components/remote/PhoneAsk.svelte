<script lang="ts">
  import { phoneHost } from '../../remote/host.svelte'

  /** Чужой телефон просится по уже использованному коду — решает оператор */
  const ask = $derived(phoneHost.control?.owner ? phoneHost.control.asks[0] : undefined)
</script>

{#if ask}
  <div role="alertdialog" aria-label="Пустить телефон?" class="fixed top-14 right-3 z-50 w-80 rounded-md border border-stroke-2 bg-panel-2 p-3 shadow-xl shadow-black/50">
    <p class="text-sm text-ink">{ask.name} просит управлять экраном. Если вы никого не ждёте, откажите.</p>
    <div class="mt-2 flex justify-end gap-1.5">
      <button class="h-7 rounded border border-stroke-2 bg-panel px-3 text-sm text-ink hover:bg-hover" onclick={() => phoneHost.control?.answer(ask.id, false)}>Отказать</button>
      <button class="h-7 rounded border border-accent bg-panel px-3 text-sm text-ink hover:bg-hover" onclick={() => phoneHost.control?.answer(ask.id, true)}>Пустить</button>
    </div>
  </div>
{/if}
