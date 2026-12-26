<script lang="ts">
  import { ChevronLeft } from '@lucide/svelte'
  import { BOOKS, bookLanguage, bookTitleIn } from '../../lib/bible/books'
  import { TRANSLATIONS, data } from '../../lib/data/db.svelte'
  import type { PartsStore } from '../../lib/data/parts.svelte'
  import type { PhoneActions } from '../actions.svelte'
  import { bible } from '../bible.svelte'
  import Segments from './Segments.svelte'

  /** Книга, глава, стих — три касания без клавиатуры */
  interface Props {
    actions: PhoneActions
    parts: PartsStore
  }
  let { actions, parts }: Props = $props()

  /** С Матфея начинается Новый Завет */
  const NEW = BOOKS.findIndex((b) => b.code === 'MAT')
  const books = $derived(
    (bible.testament === 'new' ? BOOKS.slice(NEW) : BOOKS.slice(0, NEW)).filter(
      (b) => parts.chapters(data.translation, b.code).length,
    ),
  )
  const russian = $derived(bookLanguage(data.translation) === 'ru')
  /** «1кор» → «1Кор»: короче не прочитать, длиннее не поместится */
  const short = (abbr: string) => abbr.replace(/^(\d?)(.)/, (_, n, c) => n + c.toUpperCase())

  const chapters = $derived(bible.book ? parts.chapters(data.translation, bible.book) : [])
  const verses = $derived(
    bible.book && bible.chapter ? parts.verses(data.translation, bible.book, bible.chapter) : [],
  )
  const title = $derived(bible.book ? bookTitleIn(bible.book, data.translation) : '')

  let area = $state<HTMLDivElement>()
  $effect(() => {
    void bible.book
    void bible.chapter
    if (area) area.scrollTop = 0
  })

  function pickBook(code: string) {
    bible.book = code
    // Пока выбирают главу и стих, книга успевает приехать
    void parts.ensureBook(data.translation, code)
  }

  function pickVerse(verse: number) {
    const { book, chapter } = bible
    if (!book || !chapter) return
    void actions.openRef(book, chapter, verse, `${title} ${chapter}:${verse}`)
    bible.chapter = null
  }

  const cell = 'h-12 rounded border border-stroke-2 bg-panel text-base short:h-11'
  const TESTAMENTS = [
    { value: 'old', label: 'Ветхий Завет' },
    { value: 'new', label: 'Новый Завет' },
  ] as const
  const TR = TRANSLATIONS.map(([value]) => ({ value, label: value }))
</script>

<div class="flex min-h-0 flex-1 flex-col gap-2 px-3 pt-2 pb-2">
  <div bind:this={area} class="scroll flex min-h-0 flex-1 flex-col">
    <div class="mt-auto"></div>
    {#if !bible.book}
      <div class="grid gap-1.5 {russian ? 'grid-cols-5' : 'grid-cols-2'}">
        {#each books as b (b.code)}
          <button
            class="{cell} truncate {russian ? '' : 'px-2 text-sm'}"
            aria-label={bookTitleIn(b.code, data.translation)}
            onclick={() => pickBook(b.code)}
            >{russian ? short(b.abbr[0]) : bookTitleIn(b.code, data.translation)}</button
          >
        {/each}
      </div>
    {:else if !bible.chapter}
      <div class="grid grid-cols-6 gap-1.5">
        {#each chapters as n (n)}
          <button class={cell} aria-label="Глава {n}" onclick={() => (bible.chapter = n)}>{n}</button>
        {/each}
      </div>
    {:else}
      <div class="grid grid-cols-6 gap-1.5">
        {#each verses as n (n)}
          <button class={cell} aria-label="Стих {n}" onclick={() => pickVerse(n)}>{n}</button>
        {/each}
      </div>
    {/if}
  </div>

  {#if bible.book}
    <button
      class="flex h-12 shrink-0 items-center gap-1 rounded border border-stroke-2 bg-panel-2 pr-3 pl-1.5 text-left font-semibold"
      onclick={() => (bible.chapter ? (bible.chapter = null) : (bible.book = null))}
    >
      <ChevronLeft size={22} class="shrink-0 text-muted" />
      <span class="truncate">{title}{bible.chapter ? ` ${bible.chapter}: выберите стих` : ': выберите главу'}</span>
    </button>
  {:else}
    <Segments label="Завет" options={TESTAMENTS} value={bible.testament} onchange={(v) => (bible.testament = v)} />
  {/if}
  <div class="shrink-0 short:hidden">
    <Segments label="Перевод" options={TR} value={data.translation} onchange={(c) => void actions.setTranslation(c)} />
  </div>
</div>
