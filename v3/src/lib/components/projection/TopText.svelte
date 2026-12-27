<script lang="ts">
  import {
    FONT_SIZE_FACTOR,
    LINE_OPACITY,
    lineStates,
    type FontFamily,
    type ParallelLayout,
    type SecondaryText,
  } from '../../projection/content'
  import {
    fitTop,
    measureWith,
    TOP_CAPTION,
    TOP_GAP,
    TOP_LEADING,
    TOP_PAD,
    TOP_PAIR_GAP,
    TOP_SIDE,
    topRows,
  } from '../../projection/top-fit'
  import { lineIn, type SlideTransitionParams } from '../../projection/transitions'

  /**
   * Вывод «Сверху»: стих, куплет или заметка во всю ширину у верхнего края —
   * низ экрана в зале закрывают головы. Размеры — в долях собственной ширины
   * (cqw), поэтому карточка пульта — точная уменьшенная копия экрана.
   */
  interface Props {
    primary: SecondaryText
    secondary?: SecondaryText
    layout?: ParallelLayout
    /** Подсвеченная строка песни; undefined — подсветки нет */
    line?: number
    fontFamily: FontFamily
    fontScale: number
    showReference: boolean
    /** У заметки подпись — заголовок: стоит над текстом и видна всегда */
    note?: boolean
    motion?: SlideTransitionParams
  }
  let {
    primary,
    secondary,
    layout = 'stack',
    line,
    fontFamily,
    fontScale,
    showReference,
    note = false,
    motion = { kind: 'cut', ms: 0 },
  }: Props = $props()

  let width = $state(0)
  let height = $state(0)

  const parts = $derived(secondary ? [primary, secondary] : [primary])
  const columns = $derived(layout === 'side' && parts.length > 1)
  const captions = $derived(note ? Boolean(primary.reference) : showReference)
  const sans = $derived(fontFamily === 'sans')
  const fit = $derived(
    fitTop(
      parts.map((p) => p.text),
      {
        measure: measureWith(
          getComputedStyle(document.documentElement).getPropertyValue(
            sans ? '--font-sans' : '--font-serif',
          ),
          sans ? 500 : 400,
        ),
        aspect: width && height ? height / width : 9 / 16,
        scale: fontScale,
        fontFactor: FONT_SIZE_FACTOR[fontFamily],
        captions,
        columns,
        keepLines: note,
      },
    ),
  )
  const rowsOf = (text: string, line: number | undefined) =>
    topRows(
      lineStates(text, line).filter((l) => l.text.trim()),
      fit.paired,
    )
</script>

{#snippet caption(text: string, gap: string)}
  <div
    class="tracking-[0.12em] text-amber uppercase"
    style="font-size: {TOP_CAPTION * fontScale}cqw; line-height: 1.2; {gap}"
  >
    {text}
  </div>
{/snippet}

<div
  bind:clientWidth={width}
  bind:clientHeight={height}
  class="absolute inset-0 text-center"
  style="container-type: inline-size"
>
  <div
    class="grid {columns ? 'grid-cols-2' : ''}"
    style="padding: {TOP_PAD}cqw {TOP_SIDE}cqw 0; row-gap: {TOP_GAP}cqw"
  >
    {#each parts as part, i (i)}
      <div
        class={i === 0 ? '' : columns ? 'border-l border-white/20' : 'border-t border-amber/40'}
        style={columns
          ? `padding-${i ? 'left' : 'right'}: ${TOP_GAP}cqw`
          : i
            ? `padding-top: ${TOP_GAP}cqw`
            : ''}
      >
        {#if note && captions}{@render caption(part.reference, 'margin-bottom: 0.5em')}{/if}
        <div
          class="text-balance text-white {sans ? 'font-sans font-medium' : 'font-serif'}"
          style="font-size: {fit.size}cqw; line-height: {TOP_LEADING}"
        >
          {#each rowsOf(part.text, i ? undefined : line) as row, r (r)}
            <span class="block" in:lineIn|global={{ ...motion, index: i * 8 + r }}>
              {#each row as l, n (n)}<span
                  class="transition-opacity duration-500"
                  style="{n ? `margin-left: ${TOP_PAIR_GAP}em;` : ''}{l.state
                    ? `opacity: ${LINE_OPACITY[l.state]}`
                    : ''}">{l.text.trim()}</span
                >{/each}
            </span>
          {/each}
        </div>
        {#if !note && captions}{@render caption(part.reference, 'margin-top: 0.5em')}{/if}
      </div>
    {/each}
  </div>
</div>
