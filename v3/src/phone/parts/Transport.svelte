<script lang="ts">
  import { ChevronLeft } from '@lucide/svelte'
  import { serviceScreen } from '../../lib/projection/service-screen.svelte'
  import { setlist } from '../../lib/show/setlist.svelte'
  import { show } from '../../lib/show/show.svelte'
  import { videoDeck } from '../../lib/video/deck.svelte'
  import type { PhoneActions } from '../actions.svelte'
  import { firstLine } from '../transport'

  /** Всё, чем управляют во время песни и чтения, — под большим пальцем */
  interface Props {
    actions: PhoneActions
    /** Открыты слайды: на маленьком экране остальным вкладкам ряд уступает место */
    main: boolean
    onlook: () => void
    onsaver: () => void
    onverse: () => void
  }
  let { actions, main: onSlides, onlook, onsaver, onverse }: Props = $props()

  const main = $derived(actions.main)
  const slideLine = (i: number) => {
    const s = show.slides[i]
    return s ? `${s.label}: ${firstLine(s.text)}` : ''
  }
  const button = $derived.by(() => {
    switch (main.kind) {
      case 'show':
        return { title: 'Показать', note: slideLine(main.slide), tone: 'bg-go-deep' }
      case 'next':
        return { title: 'Дальше', note: slideLine(main.slide), tone: 'bg-go-deep' }
      case 'line':
        return { title: 'Следующая строка', note: slideLine(show.liveIdx), tone: 'bg-go-deep' }
      case 'unblack':
        return { title: 'Вернуть картинку', note: 'Сейчас экран чёрный', tone: 'bg-go-deep' }
      case 'item':
        return {
          title: show.slides.length ? 'Открыть следующий пункт' : 'Начать по порядку',
          note: setlist.items[main.index]?.title ?? '',
          tone: 'bg-[#2f62cf]',
        }
      case 'video': {
        const music = show.source?.kind === 'video' && show.source.mode === 'music'
        const title = { ready: music ? 'Включить музыку' : 'Показать ролик', playing: 'Пауза', paused: 'Продолжить' }
        return {
          title: videoDeck.pending ? 'Запускаю…' : title[main.state],
          note: show.title,
          tone: main.state === 'playing' ? 'bg-[#2f62cf]' : 'bg-go-deep',
        }
      }
      case 'end':
        return { title: 'Последний слайд', note: show.title, tone: 'bg-active' }
      default:
        return { title: 'Выберите песню или стих', note: 'Поиск, Библия, Песни или Порядок', tone: 'bg-active' }
    }
  })

  const small =
    'h-11 min-w-0 rounded border border-stroke-2 bg-panel-2 px-0 text-[clamp(11px,3.4vw,13px)] font-medium whitespace-nowrap short:h-10'
  const active = 'border-live! bg-[#3a1719]!'
</script>

<div class="mb-1.5 grid grid-cols-5 gap-1.5 {onSlides ? '' : 'short:hidden'}">
  {#if show.kind === 'bible'}
    <button class={small} onclick={onverse}>Стих №</button>
  {:else}
    <button class={small} disabled={actions.chorus < 0} onclick={() => actions.showChorus()}>Припев</button>
  {/if}
  <button class="{small} {show.blackout ? active : ''}" aria-pressed={show.blackout} onclick={() => actions.toggleBlack()}>Чёрный</button>
  <button
    class={small}
    disabled={!show.liveSlide && serviceScreen.mode === 'off' && !show.blackout}
    onclick={() => actions.clear()}>Убрать</button
  >
  <button class="{small} {serviceScreen.mode !== 'off' ? active : ''}" onclick={onsaver}>Заставка</button>
  <button class={small} onclick={onlook}>Вид</button>
</div>

<div class="flex gap-1.5">
  <button
    class="grid h-16 w-15 shrink-0 short:h-14 place-items-center rounded-md border border-stroke-2 bg-panel-2"
    aria-label="Назад"
    disabled={!actions.canBack}
    onclick={() => actions.back()}><ChevronLeft size={26} /></button
  >
  <button
    class="h-16 min-w-0 flex-1 short:h-14 rounded-md px-4 text-left text-white {button.tone}"
    disabled={main.kind === 'none' || main.kind === 'end' || (main.kind === 'video' && videoDeck.pending)}
    data-testid="main-action"
    onclick={() => actions.runMain()}
  >
    <span class="block truncate text-lg font-bold">{button.title}</span>
    <span class="block truncate text-sm text-white/90">{button.note}</span>
  </button>
</div>
