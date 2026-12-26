<script lang="ts">
  import { LoaderCircle, Search, X } from '@lucide/svelte'
  import { untrack } from 'svelte'
  import { findChapter } from '../../lib/bible/chapters'
  import { resolveReference } from '../../lib/bible/reference'
  import { data } from '../../lib/data/db.svelte'
  import type { PartsStore } from '../../lib/data/parts.svelte'
  import { buildOptions } from '../../lib/search/omni-list'
  import type { ShowSource } from '../../lib/show/show.svelte'
  import { history } from '../../lib/show/history.svelte'
  import { songLangInfo, songLangOf } from '../../lib/songs/languages'
  import { countLabel } from '../../lib/utils/format'
  import { stripMarkup } from '../../lib/utils/text'
  import { videoDeck } from '../../lib/video/deck.svelte'
  import { viewerText } from '../../lib/video/messages'
  import { FALLBACK_TITLE } from '../../lib/video/protocol'
  import { formatTime, parseYouTubeLink } from '../../lib/video/youtube-url'
  import type { PhoneActions } from '../actions.svelte'
  import type { PhoneSearch } from '../search.svelte'
  import { liveLabel } from '../transport'
  import ResultRow from './ResultRow.svelte'

  /**
   * Общий поиск: стих, песня, текст. Поле — внизу, прямо над клавиатурой;
   * результаты над ним, лучший первым.
   */
  interface Props {
    actions: PhoneActions
    parts: PartsStore
    search: PhoneSearch
  }
  let { actions, parts, search }: Props = $props()

  let query = $state('')
  let input = $state<HTMLInputElement>()

  /** Вставили ссылку YouTube — искать по ней стихи и песни незачем */
  const youtube = $derived(parseYouTubeLink(query))
  const parsed = $derived(youtube ? null : resolveReference(query, data.translation))
  const chapters = $derived(parsed ? parts.chapters(data.translation, parsed.canonicalCode) : [])
  /** Ссылка на существующую главу; «ин 99» открывать некуда */
  const ref = $derived(parsed && chapters.includes(parsed.chapter) ? parsed : null)

  // Книгу качаем, пока оператор дописывает номер стиха: к касанию она уже здесь
  $effect(() => {
    if (ref) void parts.ensureBook(data.translation, ref.canonicalCode)
  })
  const refText = $derived.by(() => {
    if (!ref || !data.db) return ''
    const chapter = findChapter(data.db, ref.canonicalCode, data.translation, ref.chapter)
    const verse = chapter?.Verses.find((v) => v.VerseId === ref.verse)
    return verse ? stripMarkup(verse.Text) : ''
  })
  $effect(() => {
    search.search(parsed || youtube ? '' : query, data.translation, data.songLang)
  })
  // Сменили перевод — его стихи тоже должны искаться по словам
  $effect(() => {
    const { translation } = data
    if (!search.songsReady) return
    // Только при смене перевода: на сбой загрузки повтор нажимает оператор
    untrack(() => {
      if (!search.versesReady.includes(translation) && !search.failed) search.loadFull(translation)
    })
  })

  interface Row {
    key: string
    title: string
    note: string
    source: ShowSource
    open: (live: boolean) => void
  }

  const rows = $derived.by((): Row[] => {
    if (youtube) {
      if (youtube.kind !== 'video' || !videoDeck.atComputer) return []
      const ref = { videoId: youtube.videoId, start: youtube.start, title: FALLBACK_TITLE }
      const from = youtube.start ? `, с ${formatTime(youtube.start)}` : ''
      return (['video', 'music'] as const).map((mode) => ({
        key: `y${mode}`,
        title: mode === 'video' ? 'Видео на экран' : 'Музыка, на экране слайды',
        note: `Ролик YouTube${from}`,
        source: { kind: 'video', mode, ...ref },
        open: (live) => void actions.openVideo(ref, mode, live),
      }))
    }
    const { songs, verses, titleCount } = search.client.results
    return buildOptions(ref !== null, verses.length, songs.length, titleCount).flatMap((o): Row[] => {
      if (o.kind === 'ref') {
        return [
          {
            key: 'ref',
            title: ref!.label,
            note: refText || data.translation,
            source: { kind: 'bible', code: ref!.canonicalCode, chapter: ref!.chapter },
            open: (live) => void actions.openRef(ref!.canonicalCode, ref!.chapter, ref!.verse, ref!.label, live),
          },
        ]
      }
      if (o.kind === 'verse') {
        const v = verses[o.index]
        if (!v.canonicalCode) return []
        return [
          {
            key: `v${v.id}`,
            title: v.ref,
            note: v.text,
            source: { kind: 'bible', code: v.canonicalCode, chapter: v.chapter },
            open: (live) => void actions.openRef(v.canonicalCode, v.chapter, v.verse, v.ref, live),
          },
        ]
      }
      const s = songs[o.index]
      const lang = songLangOf(s.id)
      const number = s.songNumber ? `Песня № ${s.songNumber}` : 'Песня'
      return [
        {
          key: `s${s.id}`,
          title: s.title,
          source: { kind: 'song', id: s.id },
          note: lang === data.songLang ? number : `${number}, ${songLangInfo(lang).label}`,
          open: (live) => {
            // Поиск уже принёс песню с текстом — второй раз её не качаем
            if (s.text) data.putSongs([s])
            void actions.openSong(s.id, s.title, live)
          },
        },
      ]
    })
  })

  const recent = $derived<Row[]>(
    history.items.slice(0, 8).map((h) => ({
      key: `h${h.at}`,
      title: h.reference,
      note: { song: 'Песня', bible: 'Библия', note: 'Заметка', video: 'Ролик YouTube' }[h.source.kind],
      source: h.source,
      open: (live) => void actions.openSource(h.source, h.reference, live),
    })),
  )
  const list = $derived(query.trim() ? rows : recent)

  function run(row: Row, live: boolean) {
    // Слово могло оказаться не тем: запрос остаётся, пока не показали
    input?.blur()
    row.open(live)
    query = ''
  }

  function onsubmit(e: SubmitEvent) {
    e.preventDefault()
    search.client.flush()
    if (rows[0]) run(rows[0], false)
  }

  const hint = $derived.by(() => {
    if (!query.trim()) return 'Недавно на экране'
    return youtube ? 'Касание откроет ролик, кнопка справа запустит сразу' : 'Касание откроет слайды, «Показать» выведет сразу'
  })
  const full = $derived(search.songsReady && search.versesReady.includes(data.translation))
</script>

<div class="flex min-h-0 flex-1 flex-col">
  <div class="scroll flex min-h-0 flex-1 flex-col gap-1.5 px-3 pt-3 pb-2" role="list" aria-label="Результаты поиска" data-answer={search.client.results.query}>
    <div class="mt-auto"></div>
    {#if list.length}
      <p class="px-1 text-xs text-muted">{hint}</p>
    {:else if youtube}
      <p class="px-1 pb-2 text-muted" role="note">{youtube.kind === 'unsupported' ? youtube.reason : viewerText(false, 'video')}</p>
    {:else if parsed}
      <p class="px-1 pb-2 text-muted">В этой книге {countLabel(chapters.length, ['глава', 'главы', 'глав'])}.</p>
    {:else if query.trim()}
      <p class="px-1 pb-2 text-muted">{full ? 'Ничего не нашлось.' : 'По названиям не нашлось.'}</p>
    {:else}
      <p class="px-1 pb-2 text-muted">Например: «ин 3 16», «579», «благодать». Сюда же вставляют ссылку YouTube.</p>
    {/if}
    {#each list as row (row.key)}
      <div role="listitem">
        <ResultRow title={row.title} note={row.note} action={liveLabel(row.source)} ontouch={() => void actions.prefetch(row.source)} onopen={() => run(row, false)} onlive={() => run(row, true)} />
      </div>
    {/each}
  </div>

  {#if !full && !youtube}
    <div class="flex min-h-9 shrink-0 items-center gap-2 px-4 text-xs text-muted" role="status">
      {#if search.waiting || search.failed}
        <button class="min-h-11 flex-1 text-left text-accent-ink" onclick={() => search.loadFull(data.translation)}>
          {search.failed ? 'Поиск по словам не загрузился. Повторить' : 'Искать и по словам: загрузить 5 МБ'}
        </button>
      {:else}
        <LoaderCircle size={14} class="shrink-0 animate-spin" />
        Поиск по словам ещё загружается
      {/if}
    </div>
  {/if}

  <form class="shrink-0 px-3 pb-2" action="." {onsubmit}>
    <label class="flex h-13 items-center gap-2 rounded-md border border-accent bg-panel-2 pl-3.5">
      <Search size={20} class="shrink-0 text-muted" />
      <!-- 16px и крупнее: иначе iPhone увеличит всю страницу -->
      <input
        bind:this={input}
        bind:value={query}
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        placeholder="Стих, песня или текст"
        aria-label="Стих, песня или текст"
        class="h-full min-w-0 flex-1 appearance-none bg-transparent text-lg outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
      />
      {#if query}
        <button
          type="button"
          class="grid size-12 shrink-0 place-items-center text-muted"
          aria-label="Очистить поиск"
          onclick={() => {
            query = ''
            input?.focus()
          }}><X size={20} /></button
        >
      {/if}
    </label>
  </form>
</div>
