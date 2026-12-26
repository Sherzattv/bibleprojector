<script lang="ts">
  import { ChevronDown, ChevronUp, Trash2 } from '@lucide/svelte'
  import { setlist, type SetlistEntry } from '../../lib/show/setlist.svelte'
  import { show } from '../../lib/show/show.svelte'
  import { itemSource, type PhoneActions } from '../actions.svelte'
  import { liveLabel } from '../transport'
  import ResultRow from './ResultRow.svelte'

  /** Порядок служения: пройти по пунктам, собрать, переставить */
  interface Props {
    actions: PhoneActions
  }
  let { actions }: Props = $props()

  let editing = $state(false)
  let noteOpen = $state(false)
  let noteTitle = $state('')
  let noteText = $state('')
  let confirmClear = $state(false)

  const KIND: Record<SetlistEntry['kind'], string> = {
    song: 'Песня',
    bible: 'Библия',
    note: 'Заметка',
    video: 'Ролик YouTube',
  }

  function saveNote() {
    const text = noteText.trim()
    if (!text) return
    const title = noteTitle.trim() || 'Объявление'
    if (!setlist.add({ kind: 'note', title, text })) return
    noteOpen = false
    noteTitle = noteText = ''
    void actions.openItem(setlist.items.length - 1)
  }

  const tool = 'grid size-12 place-items-center rounded border border-stroke-2 bg-panel-2 text-muted'
  const action = 'h-12 rounded-md border border-stroke-2 bg-panel-2 px-2 text-sm font-medium'
</script>

{#if noteOpen}
  <form class="flex min-h-0 flex-1 flex-col gap-2 p-3" onsubmit={(e) => (e.preventDefault(), saveNote())}>
    <input
      bind:value={noteTitle}
      placeholder="Заголовок"
      aria-label="Заголовок заметки"
      class="h-12 rounded-md border border-stroke-2 bg-panel-2 px-3.5 text-lg outline-none placeholder:text-faint focus:border-accent"
    />
    <textarea
      bind:value={noteText}
      placeholder="Текст для экрана"
      aria-label="Текст заметки"
      class="min-h-24 flex-1 resize-none rounded-md border border-stroke-2 bg-panel-2 px-3.5 py-3 text-lg outline-none placeholder:text-faint focus:border-accent"
    ></textarea>
    <div class="grid grid-cols-2 gap-2">
      <button type="button" class={action} onclick={() => (noteOpen = false)}>Отмена</button>
      <button class="h-12 rounded-md bg-go-deep font-semibold text-white" disabled={!noteText.trim()}>Добавить</button>
    </div>
  </form>
{:else}
  <div class="scroll flex min-h-0 flex-1 flex-col gap-1.5 px-3 pt-3 pb-2" role="list" aria-label="Порядок служения">
    {#each setlist.items as item, i (i)}
      <div role="listitem">
        {#if editing}
          <div class="flex items-center gap-1.5">
            <span class="min-w-0 flex-1 truncate font-semibold">{item.title}</span>
            <button class={tool} disabled={i === 0} aria-label="Выше: {item.title}" onclick={() => setlist.move(i, -1)}><ChevronUp size={20} /></button>
            <button class={tool} disabled={i === setlist.items.length - 1} aria-label="Ниже: {item.title}" onclick={() => setlist.move(i, 1)}><ChevronDown size={20} /></button>
            <button class="{tool} text-live-ink" aria-label="Удалить: {item.title}" onclick={() => setlist.remove(i)}><Trash2 size={18} /></button>
          </div>
        {:else}
          <ResultRow
            title={item.title}
            note={item.kind === 'video' && item.mode === 'music' ? 'Музыка с YouTube' : KIND[item.kind]}
            action={liveLabel(itemSource(item))}
            current={i === setlist.currentIdx}
            ontouch={() => void actions.prefetch(itemSource(item))}
            onopen={() => void actions.openItem(i)}
            onlive={() => void actions.openItem(i, true)}
          />
        {/if}
      </div>
    {:else}
      <p class="m-auto max-w-72 text-center text-muted">
        Порядок пуст. Откройте песню или стих и нажмите «Добавить открытое». Порядок сохранится в этом телефоне.
      </p>
    {/each}
  </div>
  <div class="grid shrink-0 grid-cols-3 gap-1.5 px-3 py-2">
    {#if editing}
      <button
        class="{action} text-live-ink"
        onclick={() => {
          if (confirmClear) setlist.clear()
          confirmClear = !confirmClear
        }}>{confirmClear ? 'Точно очистить?' : 'Очистить всё'}</button
      >
      <button class="{action} col-span-2 border-accent" onclick={() => ((editing = false), (confirmClear = false))}>Готово</button>
    {:else}
      <button class={action} disabled={!show.source} onclick={() => actions.addToOrder()}>Добавить открытое</button>
      <button class={action} onclick={() => (noteOpen = true)}>Заметка</button>
      <button class={action} disabled={!setlist.items.length} onclick={() => (editing = true)}>Изменить</button>
    {/if}
  </div>
{/if}
