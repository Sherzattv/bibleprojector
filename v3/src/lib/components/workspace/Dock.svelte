<script lang="ts">
  import { ChevronLeft, ChevronRight, Pause, Play, SquareSlash, X, RotateCw } from '@lucide/svelte'
  import { show } from '../../show/show.svelte'
  import { data, TRANSLATIONS } from '../../data/db.svelte'
  import { commands } from '../../show/commands.svelte'
  import { videoDeck } from '../../video/deck.svelte'
  import { SKIP_SECONDS } from '../../video/protocol'
  import TranslationPicker from './TranslationPicker.svelte'
  import ServiceScreenPanel from './ServiceScreenPanel.svelte'

  // Отступы кнопок и зазоры дока подобраны так, чтобы весь ряд помещался в
  // одну строку на 1280 с открытым порядком служения — там центру достаётся
  // 732px. Шире тянуть нечего: следующий запас даёт только сворачиваемая
  // библиотека, а не сжатие кнопок.
  const btn =
    'flex h-7 items-center gap-1.5 rounded border border-stroke-2 bg-panel-2 px-2 text-sm font-medium text-muted hover:bg-hover hover:text-ink disabled:opacity-40 disabled:pointer-events-none'
  const kbd = 'font-mono text-2xs text-faint'

  // Ролик из превью уже на экране: Space ставит его на паузу и продолжает,
  // стрелки перематывают — кнопки дока говорят и делают то же самое
  const onAirVideo = $derived(show.videoOnAir)
  const goLabel = $derived.by(() => {
    const started = onAirVideo && !['ended', 'error'].includes(videoDeck.screen.phase)
    const music =
      show.source?.kind === 'video' && show.source.mode === 'music' &&
      !videoDeck.onAir && videoDeck.desk.holds(videoDeck.openMusic) && videoDeck.desk.busy
    if (!started && !music) return 'go'
    return (started ? videoDeck.screen : videoDeck.desk).playing && !show.blackout ? 'pause' : 'resume'
  })

  function step(direction: -1 | 1) {
    if (onAirVideo) commands.player({ type: 'skip', by: direction * SKIP_SECONDS })
    else if (direction < 0) commands.prev()
    else commands.next()
  }

  const failedTranslations = $derived(
    TRANSLATIONS.filter(([code]) => data.translationStatus[code] === 'error').map(([code]) => code),
  )

  async function retryFailed() {
    for (const code of failedTranslations) await data.retryTranslation(code)
  }
</script>

<div class="dock flex shrink-0 items-center gap-1.5 border-t border-stroke bg-panel px-2.5 py-2">
  <button class={btn} onclick={() => step(-1)} disabled={!show.slides.length}>
    <ChevronLeft size={14} />{onAirVideo ? '−10 с' : 'Назад'} <kbd class={kbd}>←</kbd>
  </button>
  <button class={btn} onclick={() => step(1)} disabled={!show.slides.length}>
    {onAirVideo ? '+10 с' : 'Вперёд'}<ChevronRight size={14} /> <kbd class={kbd}>→</kbd>
  </button>

  <button
    onclick={() => commands.go()}
    disabled={!show.slides.length}
    class="mx-1 flex h-7 items-center gap-2 rounded bg-go px-4 text-sm font-bold text-white hover:bg-go-hover disabled:pointer-events-none disabled:opacity-40"
  >
    {#if goLabel === 'pause'}<Pause size={13} fill="currentColor" />Пауза
    {:else}<Play size={13} fill="currentColor" />{goLabel === 'resume' ? 'Играть' : 'GO'}{/if}
    <kbd class="font-mono text-2xs font-normal text-white/60">Space</kbd>
  </button>

  <span class="mx-1 h-5 w-px bg-stroke-2"></span>

  <button
    class="{btn} {show.blackout ? 'border-live/50! bg-live-dim! text-live!' : ''}"
    onclick={() => commands.toggleBlackout()}
  >
    <SquareSlash size={13} />Blackout <kbd class={kbd}>B</kbd>
  </button>
  <ServiceScreenPanel buttonClass={btn} />
  <button class={btn} onclick={() => commands.clearLive()} disabled={!show.liveSlide}>
    <X size={13} />Очистить <kbd class={kbd}>Esc</kbd>
  </button>

  <div class="ml-auto">
    <TranslationPicker />
  </div>
  {#if failedTranslations.length}
    <button
      class="{btn} border-live/50 text-live"
      onclick={retryFailed}
      title="Повторить загрузку: {failedTranslations.join(', ')}"
    >
      <RotateCw size={13} />Повторить
    </button>
  {/if}
</div>
