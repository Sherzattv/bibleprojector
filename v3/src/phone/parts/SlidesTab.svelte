<script lang="ts">
  import { Check, ChevronRight, LoaderCircle, Plus } from '@lucide/svelte'
  import { TRANSLATIONS, data } from '../../lib/data/db.svelte'
  import { setlist } from '../../lib/show/setlist.svelte'
  import { show } from '../../lib/show/show.svelte'
  import { videoDeck } from '../../lib/video/deck.svelte'
  import { viewerText } from '../../lib/video/messages'
  import { isOpenItem, type PhoneActions } from '../actions.svelte'
  import Segments from './Segments.svelte'

  /** Слайды открытой песни или главы: касание сразу показывает слайд */
  interface Props {
    actions: PhoneActions
  }
  let { actions }: Props = $props()

  let list = $state<HTMLDivElement>()
  /** Телефон повернули или открылся плеер — слайд надо вернуть в кадр */
  let height = $state(0)

  // Живой слайд всегда в кадре, и следующий за ним тоже виден
  /** null — вкладку только что открыли: тоже без плавной прокрутки */
  let shown: unknown = null
  $effect(() => {
    const opened = show.source !== shown
    shown = show.source
    const at = show.liveIdx >= 0 ? show.liveIdx : show.previewIdx
    const el = list?.querySelector<HTMLElement>(`[data-slide="${at}"]`)
    if (!el || !list) return
    const top = el.offsetTop - list.offsetTop
    const above = top < list.scrollTop + 8
    const below = top + el.offsetHeight + 90 > list.scrollTop + height
    // Новую главу открываем сразу на нужном стихе, внутри неё едем плавно
    if (above || below || opened) {
      list.scrollTo({ top: Math.max(0, top - Math.min(56, height / 6)), behavior: opened ? 'instant' : 'smooth' })
    }
  })

  const position = $derived(
    isOpenItem(setlist.currentIdx) ? `Пункт ${setlist.currentIdx + 1} из ${setlist.items.length}` : '',
  )
  // Перевод главы и так подписан в переключателе ниже
  const note = $derived(position || (show.kind === 'bible' ? '' : show.subtitle))
  const next = $derived(setlist.items[setlist.currentIdx + 1])
  let added = $state(false)
  $effect(() => {
    void show.source
    void show.previewIdx
    added = false
  })
  function add() {
    if (!added) added = actions.addToOrder()
  }
  /** Открыт плеер, а телефон лежит боком: место отдаём слайдам, а не подписям */
  const tight = $derived(videoDeck.atComputer && videoDeck.remotePlayer !== null)
  const TR = TRANSLATIONS.map(([value]) => ({ value, label: value }))
</script>

{#if actions.loading}
  <div class="flex shrink-0 items-center gap-2 border-b border-stroke px-3 py-2 text-sm text-muted" role="status">
    <LoaderCircle size={16} class="animate-spin" />Загружаю «{actions.loading}»…
  </div>
{/if}

{#if show.slides.length}
  <div class="flex shrink-0 items-center gap-2 px-3 pt-2.5 pb-1.5 {tight ? 'short:hidden' : 'short:pt-1.5'}">
    <div class="min-w-0 flex-1">
      <h1 class="truncate text-lg font-semibold">{show.title}</h1>
      {#if note}<div class="text-xs text-muted">{note}</div>{/if}
    </div>
    {#if !position}
      <button
        class="flex h-10 shrink-0 items-center gap-1 rounded border border-stroke-2 px-3 text-sm text-accent-ink"
        onclick={add}
        >{#if added}<Check size={16} />Добавлено{:else}<Plus size={16} />В порядок{/if}</button
      >
    {/if}
  </div>
  {#if show.kind === 'bible'}
    <div class="shrink-0 px-3 pb-2 {tight ? 'short:hidden' : 'short:pb-1.5'}">
      <Segments label="Перевод" options={TR} value={data.translation} onchange={(c) => void actions.setTranslation(c)} />
    </div>
  {/if}

  <div bind:this={list} bind:clientHeight={height} class="scroll flex min-h-0 flex-1 flex-col gap-2 px-3 pt-1 pb-3 short:pt-1.5">
    {#if show.source?.kind === 'video'}
      <p class="rounded-md border border-stroke bg-panel px-3 py-2.5" role="note">
        {(videoDeck.atComputer && actions.video === 'ready' && videoDeck.obstacle) ||
          viewerText(videoDeck.atComputer, show.source.mode, actions.video === 'playing' || actions.video === 'paused')}
      </p>
    {/if}
    {#each show.kind === 'video' ? [] : show.slides as slide, i (i)}
      {@const live = i === show.liveIdx}
      {@const ready = !live && i === show.previewIdx}
      <button
        data-slide={i}
        class="shrink-0 rounded-md border-2 px-3 pt-2 pb-2.5 text-left {live
          ? 'border-live bg-[#241315]'
          : ready
            ? 'border-accent bg-panel'
            : 'border-stroke bg-panel'}"
        aria-current={live ? 'true' : undefined}
        onclick={() => actions.showSlide(i)}
      >
        <span
          class="flex justify-between text-xs font-semibold {live
            ? 'text-live-ink'
            : ready
              ? 'text-accent-ink'
              : 'text-muted'}"
        >
          <span>{slide.label}</span>
          <span>{live ? 'На экране' : ready ? (show.liveIdx < 0 ? 'Готов' : 'Следующий') : ''}</span>
        </span>
        <span class="mt-0.5 block whitespace-pre-line">{slide.text}</span>
      </button>
    {/each}
    {#if next}
      <button
        class="flex min-h-14 shrink-0 items-center gap-2 rounded-md border border-stroke-2 px-3 text-left"
        onclick={() => void actions.openItem(setlist.currentIdx + 1)}
      >
        <span class="min-w-0 flex-1">
          <span class="block text-xs text-muted">Дальше по порядку</span>
          <span class="block truncate font-semibold">{next.title}</span>
        </span>
        <ChevronRight size={20} class="shrink-0 text-muted" />
      </button>
    {/if}
  </div>
{:else}
  <div class="flex flex-1 flex-col justify-end gap-3 p-3">
    <p class="px-1 text-muted">Экран готов. Что показать первым?</p>
    <button class="h-15 rounded-md border border-stroke-2 bg-panel px-4 text-left text-lg font-semibold" onclick={() => (actions.tab = 'search')}>
      Найти стих или песню
    </button>
    <div class="grid grid-cols-2 gap-3">
      <button class="h-15 rounded-md border border-stroke-2 bg-panel px-4 text-left text-lg font-semibold" onclick={() => (actions.tab = 'bible')}>Библия</button>
      <button class="h-15 rounded-md border border-stroke-2 bg-panel px-4 text-left text-lg font-semibold" onclick={() => (actions.tab = 'songs')}>Песни</button>
    </div>
  </div>
{/if}
