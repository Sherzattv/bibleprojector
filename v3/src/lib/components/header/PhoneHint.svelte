<script lang="ts">
  import { createBrowserStore } from '../../utils/storage'

  /**
   * Пульт для компьютера открыли на телефоне: подсказываем, где удобный.
   * Мышиное окно любой ширины подсказку не видит.
   */
  const KEY = 'bp3-phone-hint'
  const store = createBrowserStore()
  let shown = $state(
    matchMedia('(pointer: coarse) and (max-width: 700px)').matches && store.get(KEY) === null,
  )
  function close() {
    store.set(KEY, 'closed')
    shown = false
  }
</script>

{#if shown}
  <div role="note" class="fixed inset-x-3 bottom-3 z-[70] rounded-md border border-accent bg-panel-2 p-4 text-ink shadow-xl shadow-black/50">
    <p class="text-[16px] leading-6">
      Этот пульт сделан для компьютера. С телефона удобнее так: откройте на телевизоре или
      компьютере <b>bibleprojector.kz/tv</b> и наведите камеру на код.
    </p>
    <button class="mt-3 h-11 w-full rounded border border-stroke-2 bg-active text-[16px]" onclick={close}>Понятно</button>
  </div>
{/if}
