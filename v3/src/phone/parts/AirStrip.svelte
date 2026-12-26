<script lang="ts">
  import { MonitorSmartphone } from '@lucide/svelte'
  import { data } from '../../lib/data/db.svelte'
  import { serviceScreen } from '../../lib/projection/service-screen.svelte'
  import type { RemoteControl } from '../../lib/remote/control.svelte'
  import { show } from '../../lib/show/show.svelte'
  import { videoDeck } from '../../lib/video/deck.svelte'
  import ScreenPreview from './ScreenPreview.svelte'

  /** Что сейчас видит зал и есть ли связь — всегда на виду, на любой вкладке */
  interface Props {
    control: RemoteControl
    ondevices: () => void
  }
  let { control, ondevices }: Props = $props()

  let large = $state(false)

  const air = $derived.by(() => {
    if (show.blackout) return { state: 'Экран чёрный', title: 'Текст скрыт', live: true }
    if (serviceScreen.mode === 'countdown') return { state: 'Заставка', title: 'Идёт отсчёт', live: true }
    if (serviceScreen.mode === 'welcome') return { state: 'Заставка', title: serviceScreen.churchName, live: true }
    const slide = show.liveSlide
    // Название песни длинное, а важнее знать, какая её часть сейчас в зале
    const source = show.air?.source
    if (source?.kind === 'video') {
      const states = {
        shown: 'На экране ролик',
        paused: 'Ролик на паузе',
        ended: 'Ролик закончился',
        error: 'Ролик не показан',
      }
      const { airVideo } = videoDeck
      return { state: states[airVideo ?? 'paused'], title: source.title, live: airVideo === 'shown' }
    }
    if (slide && source?.kind === 'song') {
      const title = data.songsById.get(source.id)?.title ?? slide.reference
      return { state: `На экране, ${slide.label.toLowerCase()}`, title, live: true }
    }
    if (slide) return { state: 'На экране', title: slide.reference, live: true }
    return { state: 'Экран свободен', title: 'Ничего не показано', live: false }
  })

  // Экран подтверждает каждый слайд. Короткую задержку не показываем: это
  // обычная дорога по сети, а мигающая подпись отвлекает
  const LATE_MS = 1500
  let late = $state(false)
  $effect(() => {
    if (control.delivered) {
      late = false
      return
    }
    const id = setTimeout(() => (late = true), LATE_MS)
    return () => clearTimeout(id)
  })

  const status = $derived.by(() => {
    if (control.link !== 'online') {
      if (control.trouble === 'limit') return { text: 'Связь на сегодня исчерпана', ok: false }
      return { text: 'Нет сети, подключаюсь…', ok: false }
    }
    const computer = control.screen.mode === 'computer'
    if (!control.screen.online) {
      return { text: computer ? 'Компьютер не на связи' : 'Экран не на связи', ok: false }
    }
    if (computer) return { text: 'Вместе с компьютером', ok: true }
    if (late) return { text: 'Экран не отвечает…', ok: false }
    return { text: 'Экран на связи', ok: true }
  })
</script>

<header class="safe-top shrink-0 border-b border-stroke bg-panel px-3 pb-2.5 short:pb-1.5">
  <div class="flex items-center gap-3">
    <button
      class="w-24 shrink-0 overflow-hidden rounded border-2 {air.live ? 'border-live' : 'border-stroke-2'}"
      aria-label={large ? 'Свернуть экран' : 'Посмотреть экран крупно'}
      aria-expanded={large}
      onclick={() => (large = !large)}
    >
      <ScreenPreview />
    </button>
    <div class="min-w-0 flex-1" role="status" aria-label="Что на экране">
      <div class="text-xs font-semibold {air.live ? 'text-live-ink' : 'text-muted'}">{air.state}</div>
      <div class="truncate font-semibold">{air.title}</div>
      <div class="truncate text-xs {status.ok ? 'text-go-hover' : 'text-amber'}">{status.text}</div>
    </div>
    <button
      class="relative grid size-11 shrink-0 place-items-center rounded border border-stroke-2 bg-panel-2 text-muted"
      aria-label="Экран и телефоны"
      onclick={ondevices}><MonitorSmartphone size={20} /></button
    >
  </div>
  {#if large}
    <button class="mt-2.5 block w-full overflow-hidden rounded border border-stroke-2" aria-label="Свернуть экран" onclick={() => (large = false)}>
      <ScreenPreview />
    </button>
  {/if}
</header>
