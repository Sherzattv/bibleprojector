<script lang="ts">
  import { Check, CircleAlert, Info, LoaderCircle, TriangleAlert } from '@lucide/svelte'
  import SegmentedControl from '../ui/SegmentedControl.svelte'
  import { textField } from '../ui/styles'
  import { commands } from '../../show/commands.svelte'
  import { setlist } from '../../show/setlist.svelte'
  import { show } from '../../show/show.svelte'
  import { getProjectorLink, openProjection, requestDisplaySound } from '../../projector/service.svelte'
  import { videoDeck } from '../../video/deck.svelte'
  import { videoChecks, type Check as CheckItem, type CheckAction } from '../../video/messages'
  import type { VideoMode } from '../../video/protocol'
  import { formatTime, parseTime } from '../../video/youtube-url'

  /** Открытый ролик вместо сетки слайдов: режим, начало и готовность до GO */
  const projector = getProjectorLink()
  const source = $derived(show.source?.kind === 'video' ? show.source : null)

  const MODES: ReadonlyArray<{ value: VideoMode; label: string }> = [
    { value: 'video', label: 'Видео на экран' },
    { value: 'music', label: 'Только музыка' },
  ]

  const checks = $derived(
    source
      ? videoChecks({
          mode: source.mode,
          online: videoDeck.online,
          connected: projector.connected,
          sound: projector.displaySound,
          presentation: projector.displayPresentation,
          probe:
            source.mode === 'music'
              ? videoDeck.desk.holds(source) ? videoDeck.desk.status : null
              : videoDeck.preview.status,
          lookup: videoDeck.lookup?.videoId === source.videoId ? videoDeck.lookup.result : 'unknown',
        })
      : [],
  )

  const icons = { ok: Check, warn: TriangleAlert, bad: CircleAlert, wait: LoaderCircle, info: Info } as const
  const tones: Record<CheckItem['level'], string> = {
    ok: 'text-go',
    warn: 'text-amber',
    bad: 'text-live',
    wait: 'animate-spin text-faint',
    info: 'text-faint',
  }
  const actions: Record<CheckAction, { label: string; run: () => void }> = {
    'open-screen': { label: 'Открыть экран', run: () => void openProjection() },
    'allow-sound': { label: 'Разрешить звук', run: requestDisplaySound },
    retry: { label: 'Повторить', run: () => videoDeck.retry() },
  }

  /** Другой режим или начало — это тот же пункт, открытый заново */
  function reopen(patch: { mode?: VideoMode; start?: number }) {
    if (!source) return
    const { videoId, title, start, mode } = { ...source, ...patch }
    const place = setlist.currentIdx
    commands.openVideo({ videoId, start, title }, mode)
    setlist.updateVideo(place, { videoId, start, mode })
  }

  const watched = $derived(Math.floor(videoDeck.preview.status?.time ?? 0))
</script>

{#if source}
  <div class="flex max-w-xl flex-col gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <div class="w-64">
        <SegmentedControl label="Режим ролика" options={MODES} value={source.mode} onchange={(mode) => reopen({ mode })} />
      </div>
      <label class="flex items-center gap-2 text-sm text-muted">
        Начать с
        <input
          class="{textField} w-16! text-center font-mono"
          value={formatTime(source.start)}
          aria-label="С какого места начать"
          onchange={(e) => {
            const start = parseTime(e.currentTarget.value)
            if (start === null) e.currentTarget.value = formatTime(source.start)
            else reopen({ start })
          }}
          onkeydown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      </label>
      {#if source.mode === 'video' && !show.videoOnAir && watched > 0 && watched !== source.start}
        <button
          class="h-7 rounded border border-stroke-2 bg-panel-2 px-2 text-sm text-muted hover:bg-hover hover:text-ink"
          onclick={() => reopen({ start: watched })}
        >
          Начать отсюда: {formatTime(watched)}
        </button>
      {/if}
    </div>

    <ul class="flex flex-col gap-1.5" aria-label="Готовность ролика">
      {#each checks as check (check.text)}
        {@const Icon = icons[check.level]}
        <li class="flex items-start gap-2 text-sm {check.level === 'info' ? 'text-faint' : 'text-ink'}">
          <Icon size={14} class="mt-px shrink-0 {tones[check.level]}" />
          <span class="min-w-0">{check.text}</span>
          {#if check.action}
            {@const action = actions[check.action]}
            <button
              class="-my-1 h-6 shrink-0 rounded border border-stroke-2 bg-panel-2 px-2 text-sm text-ink hover:bg-hover"
              onclick={action.run}
            >{action.label}</button>
          {/if}
        </li>
      {/each}
    </ul>

    {#if source.mode === 'music'}
      <p class="text-sm text-faint">
        Чтобы музыка открывалась вместе с песней, откройте песню и нажмите «Музыка с YouTube» над её слайдами.
      </p>
    {/if}
  </div>
{/if}
