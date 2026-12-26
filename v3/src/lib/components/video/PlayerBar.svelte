<script lang="ts">
  import {
    ChevronRight, MonitorPlay, Music, Pause, Play, RotateCcw, RotateCw, Square, Volume2, VolumeX,
  } from '@lucide/svelte'
  import { commands } from '../../show/commands.svelte'
  import { setlist } from '../../show/setlist.svelte'
  import { show } from '../../show/show.svelte'
  import { serviceScreen } from '../../projection/service-screen.svelte'
  import { getProjectorLink, requestDisplaySound, screens } from '../../projector/service.svelte'
  import { tickingNow } from '../../ui/now.svelte'
  import { videoDeck } from '../../video/deck.svelte'
  import { AD_HINT_MS, isFatalError, phaseText, playerErrorText, screenDirection } from '../../video/messages'
  import { SKIP_SECONDS, timeLeft } from '../../video/protocol'
  import { formatTime } from '../../video/youtube-url'

  /** Управление роликом: одно место и для видео на экране, и для музыки */
  const projector = getProjectorLink()
  const slot = $derived(videoDeck.active)
  const onScreen = $derived(videoDeck.activeRole === 'screen')
  const phase = $derived(slot?.phase ?? 'loading')
  const status = $derived(slot?.status ?? null)
  const waiting = $derived(phase === 'starting' || phase === 'buffering')
  const now = tickingNow(() => waiting)
  const left = $derived(timeLeft(status))
  const covered = $derived(onScreen && (show.blackout || serviceScreen.mode !== 'off'))

  const forMs = $derived(waiting && slot ? Math.max(0, now.value - slot.since) : 0)
  const note = $derived(
    phaseText({
      mode: onScreen ? 'video' : 'music',
      phase,
      forMs,
      blackout: onScreen && show.blackout,
      covered,
      connected: projector.connected,
      online: videoDeck.online,
      direction: screenDirection(
        screens.list.find((s) => s.isCurrent) ?? null,
        screens.target,
      ),
    }),
  )
  const alarming = $derived(
    phase === 'error' || phase === 'blocked' || (waiting && forMs >= AD_HINT_MS) ||
      (onScreen && !projector.connected),
  )

  // Пока оператор тянет ползунок, он стоит под мышью, а не под роликом
  let dragging = $state<number | null>(null)
  const position = $derived(dragging ?? status?.time ?? slot?.ref?.start ?? 0)

  const btn =
    'flex h-7 shrink-0 items-center gap-1 rounded border border-stroke-2 bg-panel-2 px-2 text-sm font-medium text-muted hover:bg-hover hover:text-ink disabled:pointer-events-none disabled:opacity-40'
  const main =
    'flex h-7 w-30 shrink-0 items-center justify-center gap-1.5 rounded bg-ink text-sm font-semibold text-bg hover:bg-white disabled:pointer-events-none disabled:opacity-40'

  /** После мыши ползунок отдаёт клавиши пульту: Space снова GO */
  const release = (e: Event) => (e.currentTarget as HTMLElement).blur()
</script>

{#if slot?.ref}
  <section
    aria-label="Плеер"
    class="flex shrink-0 flex-col gap-1.5 border-b border-stroke bg-panel px-3 py-2"
  >
    <div class="flex h-5 items-center gap-2">
      {#if onScreen}<MonitorPlay size={14} class="shrink-0 text-live" />
      {:else}<Music size={14} class="shrink-0 text-accent" />{/if}
      <span class="min-w-0 truncate text-base font-medium">{slot.ref.title}</span>
      <span class="shrink-0 text-xs {alarming ? 'text-amber' : 'text-faint'}" role="status">
        {videoDeck.fading ? 'затихает…' : note}
      </span>
      <span class="ml-auto flex shrink-0 items-center gap-3">
        {#if onScreen && show.videoOnAir && setlist.nextItem}
          <button
            class="flex h-5 max-w-48 items-center gap-0.5 rounded px-1 text-xs text-accent hover:bg-hover"
            onclick={() => setlist.openNext()}
            title="Поставить следующий пункт в превью; ролик продолжит идти"
          >
            <span class="truncate">Дальше: {setlist.nextItem.title}</span><ChevronRight size={12} class="shrink-0" />
          </button>
        {/if}
        {#if left !== null}
          <span class="font-mono text-lg font-semibold tabular-nums" title="Осталось" aria-label="Осталось {formatTime(left)}">
            −{formatTime(left)}
          </span>
        {/if}
      </span>
    </div>

    {#if phase === 'error' && status?.error != null}
      <div class="flex items-center gap-2">
        <p class="min-w-0 flex-1 text-sm text-ink">{playerErrorText(status.error, videoDeck.lookupOf(slot.ref.videoId))}</p>
        {#if !isFatalError(status.error)}
          <button class={btn} onclick={() => videoDeck.retry()}><RotateCw size={13} />Повторить</button>
        {/if}
        <button class={btn} onclick={() => commands.player({ type: 'stop' })}><Square size={12} />Убрать</button>
      </div>
    {:else if phase === 'blocked'}
      <div class="flex items-center gap-2">
        <p class="min-w-0 flex-1 text-sm text-ink">
          {onScreen
            ? 'Экран проектора должен один раз получить нажатие. Нажмите кнопку справа, потом пробел.'
            : 'Нажмите «Играть» ещё раз или щёлкните по самому плееру.'}
        </p>
        {#if onScreen}
          <button class="{btn} border-amber/60 text-amber" onclick={() => requestDisplaySound()}>
            <Volume2 size={13} />Включить звук
          </button>
        {:else}
          <button class={btn} onclick={() => commands.player({ type: 'play' })}><Play size={13} />Играть</button>
        {/if}
        <button class={btn} onclick={() => commands.player({ type: 'mute', on: true })}>
          <VolumeX size={13} />Играть без звука
        </button>
        <button class={btn} onclick={() => commands.player({ type: 'stop' })}><Square size={12} />Стоп</button>
      </div>
    {:else}
      <div class="flex items-center gap-1.5">
        <button class={main} onclick={() => commands.player({ type: 'toggle' })} disabled={covered}>
          {#if slot.playing && !covered}
            <Pause size={13} fill="currentColor" />Пауза
          {:else if phase === 'ended'}
            <RotateCcw size={13} />Сначала
          {:else}
            <Play size={13} fill="currentColor" />{phase === 'paused' ? 'Продолжить' : 'Играть'}
          {/if}
        </button>
        <button class={btn} onclick={() => commands.player({ type: 'skip', by: -SKIP_SECONDS })} aria-label="Назад на 10 секунд">
          <RotateCcw size={12} />10
        </button>
        <button class={btn} onclick={() => commands.player({ type: 'skip', by: SKIP_SECONDS })} aria-label="Вперёд на 10 секунд">
          10<RotateCw size={12} />
        </button>
        <span class="w-11 shrink-0 text-right font-mono text-xs text-muted tabular-nums">{formatTime(position)}</span>
        <input
          type="range"
          class="min-w-0 flex-1 accent-accent scheme-dark disabled:opacity-40"
          aria-label="Место в ролике"
          min="0"
          max={status?.duration || 1}
          step="1"
          value={status?.duration ? position : 0}
          disabled={!status?.duration}
          oninput={(e) => (dragging = e.currentTarget.valueAsNumber)}
          onchange={(e) => {
            commands.player({ type: 'seek', to: e.currentTarget.valueAsNumber })
            dragging = null
          }}
          onpointerup={release}
        />
        <span class="w-11 shrink-0 font-mono text-xs text-faint tabular-nums">
          {status?.duration ? formatTime(status.duration) : '–:––'}
        </span>
        <button
          class="{btn} {videoDeck.muted ? 'border-amber/60 text-amber' : ''}"
          onclick={() => commands.player({ type: 'mute', on: !videoDeck.muted })}
          aria-pressed={videoDeck.muted}
          aria-label="Без звука"
          title={videoDeck.muted ? 'Включить звук' : 'Без звука'}
        >
          {#if videoDeck.muted}<VolumeX size={14} />{:else}<Volume2 size={14} />{/if}
        </button>
        <input
          type="range"
          class="w-20 shrink-0 accent-accent scheme-dark {videoDeck.muted ? 'opacity-40' : ''}"
          aria-label="Громкость"
          min="0"
          max="100"
          step="1"
          value={videoDeck.volume}
          oninput={(e) => commands.player({ type: 'volume', value: e.currentTarget.valueAsNumber })}
          onpointerup={release}
        />
        <button class="{btn} hover:border-live/50 hover:text-live" onclick={() => commands.player({ type: 'stop' })}>
          <Square size={12} fill="currentColor" />Стоп
        </button>
      </div>
    {/if}
  </section>
{/if}
