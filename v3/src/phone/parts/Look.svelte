<script lang="ts">
  import { BACKGROUNDS, PALETTES } from '../../lib/backgrounds/catalog'
  import { DIM_MAX } from '../../lib/backgrounds/settings'
  import { TRANSLATIONS, data } from '../../lib/data/db.svelte'
  import type { TransitionKind } from '../../lib/projection/content'
  import { projSettings } from '../../lib/projection/settings.svelte'
  import type { PhoneActions } from '../actions.svelte'
  import Segments from './Segments.svelte'

  /** Основные настройки вида: размер, фон, шрифт, второй перевод */
  interface Props {
    actions: PhoneActions
    /** Экран в простом режиме: фон на нём неподвижный */
    simple: boolean
  }
  let { actions, simple }: Props = $props()

  // Свой файл живёт в компьютере — с телефона его не выбрать
  const backgrounds = BACKGROUNDS.filter((b) => b.kind !== 'media')
  const preset = $derived(projSettings.background.preset)

  function swatch(id: string, palette: string): string {
    if (id === 'black') return '#000'
    const [base, a, , c] = PALETTES.find((p) => p.id === palette)!.colors
    return `linear-gradient(135deg, ${a}, ${base} 55%, ${c})`
  }

  const step = (delta: number) =>
    projSettings.setFontScale(Math.round((projSettings.fontScale + delta) * 100) / 100)

  const FONTS = [
    { value: 'serif', label: 'С засечками' },
    { value: 'sans', label: 'Без засечек' },
  ] as const
  const REFERENCE = [
    { value: 'on', label: 'Показывать' },
    { value: 'off', label: 'Скрыть' },
  ] as const
  const TRANSITIONS: Array<{ value: TransitionKind; label: string }> = [
    { value: 'fade', label: 'Плавно' },
    { value: 'cut', label: 'Резко' },
    { value: 'rise', label: 'Подъём' },
  ]
  const second = $derived([
    { value: '', label: 'Нет' },
    ...TRANSLATIONS.filter(([c]) => c !== data.translation).map(([c]) => ({ value: c, label: c })),
  ])

  const round = 'grid h-13 w-16 place-items-center rounded-md border border-stroke-2 bg-active'
  const label = 'mb-1.5 text-sm text-muted'
</script>

<div class="flex items-center gap-2">
  <span class="flex-1">Размер текста</span>
  <button class="{round} text-base" aria-label="Мельче" disabled={projSettings.fontScale <= 0.5} onclick={() => step(-0.1)}>A</button>
  <span class="w-14 text-center tabular-nums" aria-live="polite">{Math.round(projSettings.fontScale * 100)}%</span>
  <button class="{round} text-xl" aria-label="Крупнее" disabled={projSettings.fontScale >= 2} onclick={() => step(0.1)}>A</button>
</div>

<div>
  <div class={label}>Фон{simple ? '. На этом экране он неподвижный' : ''}</div>
  <div class="scroll -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
    {#each backgrounds as b (b.id)}
      <button
        class="h-16 w-24 shrink-0 rounded-md border-2 px-1 text-xs font-medium text-white {b.id === preset
          ? 'border-accent'
          : 'border-stroke-2'}"
        style="background: {swatch(b.id, b.id === preset ? projSettings.background.palette : b.palette)}"
        aria-pressed={b.id === preset}
        onclick={() => projSettings.selectBackground(b.id)}>{b.name}</button
      >
    {/each}
  </div>
  {#if preset !== 'black'}
    <div class="mt-2 grid grid-cols-6 gap-1.5">
      {#each PALETTES as p (p.id)}
        <button
          class="h-11 rounded border-2 {p.id === projSettings.background.palette ? 'border-accent' : 'border-stroke-2'}"
          style="background: {swatch(preset, p.id)}"
          aria-label="Цвета: {p.name}"
          aria-pressed={p.id === projSettings.background.palette}
          onclick={() => projSettings.setBackground({ palette: p.id })}
        ></button>
      {/each}
    </div>
    <label class="mt-3 flex items-center gap-3 text-sm text-muted">
      Затемнение
      <input
        type="range"
        min="0"
        max={DIM_MAX}
        step="0.05"
        value={projSettings.background.dim}
        oninput={(e) => projSettings.setBackground({ dim: Number(e.currentTarget.value) })}
        class="h-11 min-w-0 flex-1 accent-accent"
      />
    </label>
  {/if}
</div>

<div>
  <div class={label}>Второй перевод рядом с основным</div>
  <Segments
    label="Второй перевод"
    options={second}
    value={projSettings.secondaryTranslation ?? ''}
    onchange={(c) => void actions.setSecondary(c || null)}
  />
</div>
<div>
  <div class={label}>Шрифт</div>
  <Segments label="Шрифт" options={FONTS} value={projSettings.fontFamily} onchange={(fontFamily) => projSettings.setText({ fontFamily })} />
</div>
<div>
  <div class={label}>Подпись под текстом</div>
  <Segments
    label="Подпись под текстом"
    options={REFERENCE}
    value={projSettings.showReference ? 'on' : 'off'}
    onchange={(v) => projSettings.setShowReference(v === 'on')}
  />
</div>
<div>
  <div class={label}>Смена слайдов</div>
  <Segments label="Смена слайдов" options={TRANSITIONS} value={projSettings.transition} onchange={(transition) => projSettings.setText({ transition })} />
</div>
