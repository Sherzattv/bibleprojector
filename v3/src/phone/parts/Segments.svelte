<script lang="ts" generics="T extends string">
  /** Выбор одного из нескольких: крупные кнопки в ряд */
  interface Props {
    label: string
    options: ReadonlyArray<{ value: T; label: string }>
    value: T
    onchange: (value: T) => void
  }
  let { label, options, value, onchange }: Props = $props()
</script>

<div
  role="group"
  aria-label={label}
  class="grid shrink-0 gap-1.5"
  style="grid-template-columns: repeat({options.length}, minmax(0, 1fr))"
>
  {#each options as o (o.value)}
    <button
      class="h-11 truncate rounded border px-1 text-sm {o.value === value
        ? 'border-accent bg-active text-ink'
        : 'border-stroke-2 bg-panel text-muted'}"
      aria-pressed={o.value === value}
      onclick={() => onchange(o.value)}>{o.label}</button
    >
  {/each}
</div>
