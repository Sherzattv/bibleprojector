<script lang="ts">
  /** Строка списка: касание открывает, «Показать» сразу выводит на экран */
  interface Props {
    title: string
    note: string
    onopen: () => void
    onlive: () => void
    /** Палец на строке: пора готовить тексты */
    ontouch?: () => void
    current?: boolean
    /** Что сделает правая кнопка: музыку не показывают, а включают */
    action?: string
  }
  let { title, note, onopen, onlive, ontouch, current = false, action = 'Показать' }: Props = $props()
</script>

<div class="flex shrink-0 items-stretch gap-1.5">
  <button
    class="min-h-15 min-w-0 flex-1 rounded-md border px-3 py-1.5 text-left {current
      ? 'border-accent bg-active'
      : 'border-stroke-2 bg-panel'}"
    onpointerdown={ontouch}
    onclick={onopen}
  >
    <span class="block truncate font-semibold">{title}</span>
    <span class="block truncate text-sm text-muted">{note}</span>
  </button>
  <button class="w-20 shrink-0 rounded-md bg-go-deep text-sm font-semibold text-white" aria-label="{action}: {title}" onpointerdown={ontouch} onclick={onlive}>
    {action}
  </button>
</div>
