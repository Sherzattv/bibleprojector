<script lang="ts">
  import { Pause, Play, RotateCcw, RotateCw, Square, Volume2, VolumeX } from '@lucide/svelte'
  import { tickingNow } from '../../lib/ui/now.svelte'
  import { videoDeck } from '../../lib/video/deck.svelte'
  import { AD_HINT_MS, playerErrorText } from '../../lib/video/messages'
  import { SKIP_SECONDS } from '../../lib/video/protocol'
  import { isRunning, playerTime } from '../../lib/video/remote'
  import { formatTime } from '../../lib/video/youtube-url'
  import type { PhoneActions } from '../actions.svelte'

  /**
   * Ролик или музыка на компьютере — на любой вкладке, пока они есть: можно
   * листать слайды и тут же приглушить или остановить звук.
   */
  interface Props {
    actions: PhoneActions
  }
  let { actions }: Props = $props()

  const player = $derived(videoDeck.atComputer ? videoDeck.remotePlayer : null)
  const running = $derived(player !== null && isRunning(player))
  const now = tickingNow(() => running, 500)
  const time = $derived(player ? playerTime(player, now.value) : 0)
  const left = $derived(player?.duration ? player.duration - time : null)
  const waiting = $derived(
    player !== null &&
      (player.phase === 'starting' || player.phase === 'buffering') &&
      now.value - player.at > AD_HINT_MS,
  )
  const alarm = $derived(waiting || player?.phase === 'error' || player?.phase === 'blocked')
  let volumeOpen = $state(false)
  /** Палец на ползунке: просим один раз, когда отпустят, а не десятки раз в пути */
  let dragged = $state<number | null>(null)
  const volume = $derived(dragged ?? player?.volume ?? 0)
  // Ушли на другую вкладку или ролик сменился — снова главные кнопки
  const place = $derived(`${actions.tab} ${player?.role} ${player?.videoId}`)
  $effect(() => {
    void place
    volumeOpen = false
  })

  const note = $derived.by(() => {
    if (!player) return ''
    if (player.phase === 'error' && player.error !== null) return playerErrorText(player.error)
    if (player.phase === 'blocked') return 'На компьютере нажмите «Включить звук»'
    if (waiting) {
      return player.role === 'screen'
        ? 'Реклама или загрузка. «Пропустить» — мышью на экране проектора'
        : 'Реклама или загрузка. «Пропустить» — в плеере на компьютере'
    }
    if (player.phase === 'ready' && videoDeck.airVideo === 'paused') return 'Ролик на паузе'
    const words = player.role === 'screen' ? 'Ролик' : 'Музыка'
    const states = {
      loading: 'загружается',
      ready: player.role === 'screen' ? 'готов' : 'готова',
      starting: 'запускается',
      playing: player.role === 'screen' ? 'на экране' : 'играет',
      buffering: 'загружается',
      paused: 'на паузе',
      ended: player.role === 'screen' ? 'закончился' : 'закончилась',
    } as const
    return `${words} ${states[player.phase as keyof typeof states] ?? ''}`
  })

  const button =
    'grid h-12 place-items-center rounded-md border border-stroke-2 bg-panel-2 text-sm font-semibold short:h-10'
</script>

{#if player}
  <!-- Телефон лежит боком: высоты мало, поэтому всё в одну строку -->
  <section aria-label="Плеер" class="mb-2 border-b border-stroke pb-2 short:mb-1.5 short:flex short:items-center short:gap-3 short:pb-1.5">
    <div class="mb-1.5 flex items-baseline gap-2 short:mb-0 short:w-44 short:shrink-0">
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-semibold">{player.title}</div>
        <div class="text-xs short:line-clamp-2 {alarm ? 'text-amber' : 'text-muted'}" role="status">{note}</div>
      </div>
      {#if left !== null}
        <span class="shrink-0 font-mono text-lg font-semibold tabular-nums short:text-base" aria-label="Осталось {formatTime(left)}">−{formatTime(left)}</span>
      {/if}
    </div>
    {#if volumeOpen}
      <!-- Вместо кнопок, а не под ними: списку на маленьком телефоне нужно место -->
      <div class="flex h-12 flex-1 items-center gap-2 short:h-10">
        <button
          class="{button} w-12 shrink-0 {player.muted ? 'border-amber text-amber' : ''}"
          aria-label="Без звука"
          aria-pressed={player.muted}
          onclick={() => actions.player({ type: 'mute', on: !player.muted })}
        >{#if player.muted || player.volume === 0}<VolumeX size={20} />{:else}<Volume2 size={20} />{/if}</button>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          class="h-11 min-w-0 flex-1 accent-accent scheme-dark"
          aria-label="Громкость"
          value={volume}
          oninput={(e) => (dragged = e.currentTarget.valueAsNumber)}
          onchange={(e) => {
            actions.player({ type: 'volume', value: e.currentTarget.valueAsNumber })
            dragged = null
          }}
        />
        <span class="w-11 shrink-0 text-right text-sm tabular-nums">{volume}%</span>
        <button class="{button} shrink-0 px-3" onclick={() => (volumeOpen = false)}>Готово</button>
      </div>
    {:else}
      <div class="grid flex-1 grid-cols-5 gap-1.5">
        <button
          class={button}
          aria-label={running ? 'Пауза ролика' : 'Играть ролик'}
          disabled={player.phase === 'error'}
          onclick={() => actions.player({ type: running ? 'pause' : 'play' })}
        >{#if running}<Pause size={20} fill="currentColor" />{:else}<Play size={20} fill="currentColor" />{/if}</button>
        <button class={button} aria-label="Назад на 10 секунд" onclick={() => actions.player({ type: 'skip', by: -SKIP_SECONDS })}>
          <span class="flex items-center gap-1"><RotateCcw size={16} />10</span>
        </button>
        <button class={button} aria-label="Вперёд на 10 секунд" onclick={() => actions.player({ type: 'skip', by: SKIP_SECONDS })}>
          <span class="flex items-center gap-1">10<RotateCw size={16} /></span>
        </button>
        <button class={button} aria-label="Громкость ролика" onclick={() => (volumeOpen = true)}>
          {#if player.muted || player.volume === 0}<VolumeX size={20} class="text-amber" />{:else}<Volume2 size={20} />{/if}
        </button>
        <button class="{button} text-live-ink" aria-label="Остановить ролик" onclick={() => actions.player({ type: 'stop' })}>
          <Square size={18} fill="currentColor" />
        </button>
      </div>
    {/if}
  </section>
{/if}
