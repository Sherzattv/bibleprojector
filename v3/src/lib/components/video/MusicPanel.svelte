<script lang="ts">
  import { videoDeck } from '../../video/deck.svelte'
  import PlayerFrame from './PlayerFrame.svelte'

  /**
   * Музыка с YouTube: маленький плеер внизу библиотеки. Он на виду, пока
   * играет: слушать ролик, спрятав картинку, YouTube не разрешает. Слой выше
   * всех панелей и диалогов — поверх плеера не должно быть ничего. Размер
   * не меньше 200×200, это тоже правило YouTube.
   */
  interface Props {
    /** Панель с плеером сейчас видна (на узком окне её можно закрыть) */
    visible: boolean
  }
  let { visible }: Props = $props()
</script>

<section aria-label="Музыка с YouTube" class="relative z-[85] shrink-0 border-t border-stroke bg-panel">
  <div class="h-50 w-full"><PlayerFrame plan={videoDeck.desk.plan} {visible} onstatus={(s) => videoDeck.acceptDesk(s)} /></div>
  <p class="px-3 py-1.5 text-xs text-faint">
    Звук идёт с этого компьютера, зал видит слайды. Реклама? «Пропустить» — в плеере.
  </p>
</section>
