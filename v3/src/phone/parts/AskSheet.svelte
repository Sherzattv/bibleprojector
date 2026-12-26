<script lang="ts">
  import type { RemoteControl } from '../../lib/remote/control.svelte'

  /** Второй телефон просится к экрану — решает хозяин */
  interface Props {
    control: RemoteControl
  }
  let { control }: Props = $props()
  const ask = $derived(control.asks[0])
</script>

<div class="absolute inset-0 z-50 flex flex-col justify-end bg-black/60">
  <div role="alertdialog" aria-modal="true" aria-labelledby="ask-title" class="safe-bottom flex flex-col gap-3 border-t border-stroke-2 bg-panel-2 px-4 pt-4">
    <h2 id="ask-title" class="text-xl font-semibold">Пустить второй телефон?</h2>
    <p class="text-muted">
      {ask.name} просит управлять экраном. Если вы никого не ждёте, откажите: код мог снять кто-то из зала.
    </p>
    <div class="grid grid-cols-2 gap-2 pb-2">
      <button class="h-14 rounded-md border border-stroke-2 bg-active text-lg font-semibold" onclick={() => control.answer(ask.id, false)}>Отказать</button>
      <button class="h-14 rounded-md bg-go-deep text-lg font-semibold text-white" onclick={() => control.answer(ask.id, true)}>Пустить</button>
    </div>
  </div>
</div>
