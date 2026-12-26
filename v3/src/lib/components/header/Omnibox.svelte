<script lang="ts">
  import { untrack } from 'svelte'
  import { Search, BookOpen, MonitorPlay, Music, CornerDownLeft, LoaderCircle } from '@lucide/svelte'
  import { data } from '../../data/db.svelte'
  import { commands } from '../../show/commands.svelte'
  import { resolveReference, type ResolvedReference } from '../../bible/reference'
  import type { VerseHit } from '../../search/engine'
  import {
    buildOptions,
    createDeferredClose,
    nextIndex,
    optionIndex,
    pickActionAt,
    youtubeOptions,
    YOUTUBE_MODES,
    type OmniOption,
  } from '../../search/omni-list'
  import { show } from '../../show/show.svelte'
  import { videoLibrary } from '../../video/library.svelte'
  import { FALLBACK_TITLE } from '../../video/protocol'
  import { formatTime, parseYouTubeLink } from '../../video/youtube-url'
  import { getSearchClient } from '../../search/service.svelte'
  import { ui } from '../../ui/notices.svelte'
  import { overlays } from '../../ui/overlays.svelte'
  import type { SongRow } from '../../data/db.svelte'
  import { popoverSurface, sectionLabel } from '../ui/styles'
  import { songLangInfo, songLangOf } from '../../songs/languages'

  let query = $state('')
  let open = $state(false)
  let active = $state(-1)
  let input: HTMLInputElement

  $effect(() => {
    if (open) return untrack(() => overlays.enter())
  })

  const client = getSearchClient()
  const deferredClose = createDeferredClose(() => (open = false))

  /** Вставили ссылку YouTube — искать по ней песни и стихи незачем */
  const youtube = $derived(parseYouTubeLink(query))
  const parsedRef = $derived(youtube ? null : resolveReference(query, data.translation))

  // Поиск уходит в Web Worker (debounce внутри клиента);
  // распознанная ссылка — не повод искать полнотекстом
  $effect(() => {
    client.search(parsedRef || youtube ? '' : query, data.translation, data.songLang)
  })

  const songHits = $derived(client.results.songs)
  /** Первые titleCount песен подошли по названию — они стоят выше стихов */
  const titleCount = $derived(client.results.titleCount ?? 0)
  const isOtherLang = (song: SongRow) => songLangOf(song.id) !== data.songLang
  const verseHits = $derived(client.results.verses)
  const empty = $derived(!youtube && !parsedRef && !verseHits.length && !songHits.length && !client.indexing)

  const options = $derived(
    youtube
      ? youtube.kind === 'video' ? youtubeOptions() : []
      : buildOptions(!!parsedRef, verseHits.length, songHits.length, titleCount),
  )

  // Результаты изменились — активная позиция больше не осмысленна
  $effect(() => {
    void options
    active = -1
  })

  /** Плоский индекс опции для ARIA и подсветки */
  function optionIdx(kind: OmniOption['kind'], index = 0): number {
    return optionIndex(options, kind, index)
  }

  export function focus() {
    input.focus()
  }

  /** Результат открыт: фокус уходит из поля, и следующий Space — уже GO */
  function close() {
    input.blur()
    deferredClose.cancel()
    open = false
    query = ''
    client.search('', data.translation)
  }

  function openRef(ref: ResolvedReference, live = false) {
    if (commands.openRef(ref.canonicalCode, ref.chapter, ref.verse)) {
      if (live) commands.go()
      close()
    }
  }

  function openVerseHit(hit: VerseHit) {
    if (!hit.canonicalCode) {
      ui.notify(`«${hit.ref}» не удалось открыть`)
      return
    }
    if (commands.openRef(hit.canonicalCode, hit.chapter, hit.verse)) close()
  }

  /** Номер песни; у песен других языков — ещё и язык */
  function songMeta(song: SongRow): string {
    const number = song.songNumber ? `№ ${song.songNumber}` : 'без номера'
    if (!isOtherLang(song)) return number
    return `${number} · ${songLangInfo(songLangOf(song.id)).label}`
  }

  function openSong(song: SongRow) {
    if (commands.openSong(song.id)) close()
  }

  /** Ролик по ссылке: видео на экран или музыка — к открытой песне, если она есть */
  function openYouTube(index: number, live = false) {
    if (youtube?.kind !== 'video') return
    const { videoId, start } = youtube
    const title = videoLibrary.recent.find((r) => r.videoId === videoId)?.title ?? FALLBACK_TITLE
    const mode = YOUTUBE_MODES[index]
    if (mode === 'music' && show.kind === 'song') commands.linkMusic({ videoId, start, title })
    else commands.openVideo({ videoId, start, title }, mode)
    if (live) commands.go()
    close()
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      open = false
      input.blur()
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      active = nextIndex(options.length, active, e.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (e.key !== 'Enter') return
    client.flush()
    // В эфир по Ctrl+Enter уходит только точная ссылка — fuzzy никогда
    const action = pickActionAt(options, active, e.ctrlKey || e.metaKey)
    if (!action) return
    if (action.type === 'youtube') openYouTube(action.index, action.live)
    else if (action.type === 'ref') openRef(parsedRef!, action.live)
    else if (action.type === 'verse') openVerseHit(verseHits[action.index])
    else openSong(songHits[action.index])
  }

  const group = `px-3 pt-2 pb-1 ${sectionLabel}`
  const item = 'flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-hover'
</script>

{#snippet songRows(from: number, to: number, heading: string)}
  {#each songHits.slice(from, to) as song, offset (song.id)}
    {@const si = from + offset}
    {@const other = isOtherLang(song)}
    <!-- Заголовок — у первой песни части и там, где начинаются другие языки -->
    {#if offset === 0 || other !== isOtherLang(songHits[si - 1])}
      <div class={group}>
        {heading} · {other ? 'другие языки' : songLangInfo(data.songLang).label}
      </div>
    {/if}
    <button
      id="omni-opt-{optionIdx('song', si)}"
      role="option"
      aria-selected={active === optionIdx('song', si)}
      tabindex="-1"
      class="{item} {active === optionIdx('song', si) ? 'bg-hover' : ''}"
      onpointerdown={(e) => {
        e.preventDefault()
        openSong(song)
      }}
    >
      <Music size={14} class="shrink-0 text-faint" />
      <span class="min-w-0">
        <span class="text-base font-medium">{song.title}</span>
        <span class="block text-xs text-faint">{songMeta(song)}</span>
      </span>
    </button>
  {/each}
{/snippet}

<div class="relative mx-auto w-full max-w-[560px] flex-1">
  <Search size={13} class="pointer-events-none absolute top-2 left-2.5 text-faint" />
  <input
    bind:this={input}
    bind:value={query}
    oninput={() => (open = query.trim().length > 0)}
    onfocus={deferredClose.onFocus}
    onblur={deferredClose.onBlur}
    onkeydown={onKeydown}
    type="text"
    role="combobox"
    aria-expanded={open}
    aria-controls="omni-listbox"
    aria-autocomplete="list"
    aria-activedescendant={active >= 0 ? `omni-opt-${active}` : undefined}
    placeholder="Стих, песня или текст… или ссылка YouTube"
    autocomplete="off"
    class="h-7 w-full rounded border border-stroke-2 bg-bg pr-14 pl-8 text-sm text-ink
           placeholder:text-faint focus:border-accent focus:outline-none"
  />
  <kbd class="absolute top-1.5 right-2 font-mono text-2xs text-faint">Ctrl K</kbd>

  {#if open}
    <div
      id="omni-listbox"
      role="listbox"
      aria-label="Результаты поиска"
      class="absolute top-full right-0 left-0 z-50 mt-1 max-h-[420px] overflow-y-auto pb-1 {popoverSurface}"
    >
      {#if youtube?.kind === 'unsupported'}
        <div class={group}>YouTube</div>
        <div class="px-3 py-1.5 text-sm text-muted">{youtube.reason}</div>
      {:else if youtube}
        <div class={group}>Ролик YouTube{youtube.start ? ` · с ${formatTime(youtube.start)}` : ''}</div>
        {#each YOUTUBE_MODES as mode, index (mode)}
          {@const Icon = mode === 'video' ? MonitorPlay : Music}
          <button
            id="omni-opt-{optionIdx('youtube', index)}"
            role="option"
            aria-selected={active === optionIdx('youtube', index)}
            tabindex="-1"
            class="{item} {active === optionIdx('youtube', index) ? 'bg-hover' : ''}"
            onpointerdown={(e) => {
              e.preventDefault()
              openYouTube(index)
            }}
          >
            <Icon size={14} class="shrink-0 text-accent" />
            <span class="min-w-0 flex-1 truncate text-base font-medium">
              {mode === 'video'
                ? 'Видео на экран зала'
                : show.kind === 'song'
                  ? `Музыка к песне «${show.title}»`
                  : 'Музыка, на экране наши слайды'}
            </span>
            {#if index === 0}
              <span class="flex items-center gap-1 font-mono text-2xs whitespace-nowrap text-faint">
                <CornerDownLeft size={11} />превью · Ctrl⏎ в эфир
              </span>
            {/if}
          </button>
        {/each}
      {/if}

      {#if parsedRef}
        <div class={group}>Ссылка на стих</div>
        <!-- pointerdown срабатывает до blur инпута — клик не теряется -->
        <button
          id="omni-opt-{optionIdx('ref')}"
          role="option"
          aria-selected={active === optionIdx('ref')}
          tabindex="-1"
          class="{item} {active === optionIdx('ref') ? 'bg-hover' : ''}"
          onpointerdown={(e) => {
            e.preventDefault()
            openRef(parsedRef)
          }}
        >
          <BookOpen size={14} class="shrink-0 text-accent" />
          <span class="min-w-0">
            <span class="text-base font-medium">{parsedRef.label}</span>
            <span class="block text-xs text-faint">{data.translation}</span>
          </span>
          <span class="ml-auto flex items-center gap-1 font-mono text-2xs whitespace-nowrap text-faint">
            <CornerDownLeft size={11} />превью · Ctrl⏎ в эфир
          </span>
        </button>
      {/if}

      {@render songRows(0, titleCount, 'Песни')}

      {#if client.indexing}
        <div class="flex items-center gap-2 px-3 py-2 text-xs text-faint">
          <LoaderCircle size={12} class="animate-spin" />Индексация перевода…
        </div>
      {/if}

      {#if verseHits.length}
        <div class={group}>Найдено в Библии · {data.translation}</div>
        {#each verseHits as v, vi (v.id)}
          <button
            id="omni-opt-{optionIdx('verse', vi)}"
            role="option"
            aria-selected={active === optionIdx('verse', vi)}
            tabindex="-1"
            class="{item} {active === optionIdx('verse', vi) ? 'bg-hover' : ''}"
            onpointerdown={(e) => {
              e.preventDefault()
              openVerseHit(v)
            }}
          >
            <BookOpen size={14} class="shrink-0 text-faint" />
            <span class="min-w-0">
              <span class="text-base font-medium">{v.ref}</span>
              <span class="block truncate text-xs text-muted">{v.text}</span>
            </span>
          </button>
        {/each}
      {/if}

      {@render songRows(titleCount, songHits.length, titleCount ? 'Ещё песни' : 'Песни')}

      {#if empty}
        <div class="px-3 py-2 text-xs text-faint">
          Ничего не найдено — попробуйте «ин 3 16», «благодать», «579»
        </div>
      {/if}
    </div>
  {/if}
</div>
