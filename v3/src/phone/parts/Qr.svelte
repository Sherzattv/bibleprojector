<script lang="ts">
  import { encode } from 'uqr'

  interface Props {
    text: string
  }
  let { text }: Props = $props()

  const qr = $derived(encode(text, { ecc: 'M', border: 0 }))
  const path = $derived(
    qr.data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join(''),
  )
</script>

<div class="bg-white p-4" data-url={text}>
  <svg viewBox="0 0 {qr.size} {qr.size}" shape-rendering="crispEdges" role="img" aria-label="QR-код для второго телефона" class="block w-full">
    <path d={path} fill="#000" />
  </svg>
</div>
