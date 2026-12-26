<script lang="ts">
  /** Те же права, что у QR, цифрами: продиктовать или набрать на bibleprojector.kz/p */
  interface Props {
    short: string
  }
  let { short }: Props = $props()
</script>

<p class="text-center text-sm text-muted">
  Или на телефоне: bibleprojector.kz/p, код
  <b class="block text-xl font-semibold tracking-widest text-ink tabular-nums" data-testid="short">{short.slice(0, 3)} {short.slice(3)}</b>
</p>
