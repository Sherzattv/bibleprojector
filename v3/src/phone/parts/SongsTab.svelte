<script lang="ts">
  import { data, type SongRow } from '../../lib/data/db.svelte'
  import type { PartsStore } from '../../lib/data/parts.svelte'
  import { SONG_LANGS, songLangInfo } from '../../lib/songs/languages'
  import { foldText } from '../../lib/utils/text'
  import type { PhoneActions } from '../actions.svelte'
  import Segments from './Segments.svelte'

  /** Каталог песен на трёх языках с фильтром по названию и номеру */
  interface Props {
    actions: PhoneActions
    parts: PartsStore
  }
  let { actions, parts }: Props = $props()

  /** Тысячи строк сразу слабый телефон рисует секундами — добавляем порциями */
  const PAGE = 80
  let filter = $state('')
  let shown = $state(PAGE)
  let list = $state<HTMLDivElement>()

  const songs = $derived(data.songsByLang[data.songLang])
  const status = $derived(data.songStatus[data.songLang])
  const matched = $derived.by((): SongRow[] => {
    const q = foldText(filter.trim())
    if (!q) return songs
    return songs.filter((s) => s.songNumber?.startsWith(q) || foldText(s.title).includes(q))
  })
  // Точный номер нужнее, чем первый, который с него начинается
  const sorted = $derived.by(() => {
    const q = filter.trim()
    if (!/^\d+$/.test(q)) return matched
    return [...matched].sort((a, b) => Number(b.songNumber === q) - Number(a.songNumber === q))
  })
  $effect(() => {
    void filter
    void data.songLang
    shown = PAGE
    if (list) list.scrollTop = 0
  })

  function onscroll() {
    if (list && list.scrollTop + list.clientHeight > list.scrollHeight - 800) {
      shown = Math.min(sorted.length, shown + PAGE)
    }
  }
  const LANGS = SONG_LANGS.map((l) => ({ value: l.code, label: l.label }))
</script>

<div bind:this={list} class="scroll min-h-0 flex-1 px-3 pt-1" {onscroll}>
  {#each sorted.slice(0, shown) as song (song.id)}
    <button
      class="flex min-h-13 w-full items-center gap-3 border-b border-stroke text-left"
      onpointerdown={() => void actions.prefetch({ kind: 'song', id: song.id })}
      onclick={() => void actions.openSong(song.id, song.title)}
    >
      <span class="w-11 shrink-0 text-right text-sm text-muted tabular-nums">{song.songNumber ?? '—'}</span>
      <span class="truncate">{song.title}</span>
    </button>
  {:else}
    {#if status === 'error'}
      <button class="w-full py-6 text-accent-ink" onclick={() => void parts.loadCatalog(data.songLang)}>
        Песни «{songLangInfo(data.songLang).label}» не загрузились. Повторить
      </button>
    {:else}
      <p class="py-6 text-center text-muted">{status === 'ready' ? 'Такой песни нет' : 'Загружаю каталог…'}</p>
    {/if}
  {/each}
</div>
<div class="flex shrink-0 flex-col gap-2 px-3 py-2">
  <input
    bind:value={filter}
    type="search"
    enterkeyhint="done"
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
    placeholder="Название или номер"
    aria-label="Название или номер"
    class="h-12 w-full appearance-none rounded-md border border-stroke-2 bg-panel-2 px-3.5 text-lg outline-none placeholder:text-faint focus:border-accent"
    onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
  />
  <Segments label="Язык песен" options={LANGS} value={data.songLang} onchange={(l) => data.setSongLang(l)} />
</div>
