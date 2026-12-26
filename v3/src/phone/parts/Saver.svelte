<script lang="ts">
  import { COUNTDOWN_MINUTES, formatCountdown, serviceScreen } from '../../lib/projection/service-screen.svelte'
  import { tickingNow } from '../../lib/ui/now.svelte'

  /** Отсчёт до начала и экран ожидания с объявлениями */
  interface Props {
    onclose: () => void
  }
  let { onclose }: Props = $props()

  const now = tickingNow(() => serviceScreen.running)
  const left = $derived.by(() => {
    void now.value
    return serviceScreen.remaining()
  })
  const on = $derived(serviceScreen.mode !== 'off')

  function countdown(minutes: number) {
    serviceScreen.setMinutes(minutes)
    serviceScreen.start()
    serviceScreen.show('countdown')
    onclose()
  }
  function welcome() {
    serviceScreen.show('welcome')
    onclose()
  }

  const field =
    'w-full rounded-md border border-stroke-2 bg-panel px-3.5 text-lg outline-none placeholder:text-faint focus:border-accent'
</script>

{#if on}
  <button
    class="h-15 shrink-0 rounded-md border border-live bg-[#3a1719] text-lg font-semibold"
    onclick={() => {
      serviceScreen.hide()
      onclose()
    }}
    >Убрать заставку{serviceScreen.mode === 'countdown' ? `, осталось ${formatCountdown(left)}` : ''}</button
  >
{:else}
  <p class="text-sm text-muted">Закрывает слайды до начала служения. Любой показанный слайд её уберёт.</p>
{/if}

<div>
  <div class="mb-1.5 text-sm text-muted">Отсчёт до начала, минут</div>
  <div class="grid grid-cols-4 gap-1.5">
    {#each COUNTDOWN_MINUTES as m (m)}
      <button class="h-13 rounded-md border border-stroke-2 bg-active text-lg" aria-label="Отсчёт {m} мин" onclick={() => countdown(m)}>{m}</button>
    {/each}
  </div>
</div>

<div class="flex flex-col gap-2">
  <div class="text-sm text-muted">Экран ожидания</div>
  <input
    class="{field} h-12"
    value={serviceScreen.churchName}
    aria-label="Название общины"
    placeholder="Название общины"
    onchange={(e) => serviceScreen.setTexts({ churchName: e.currentTarget.value })}
  />
  <textarea
    class="{field} min-h-24 py-2.5"
    value={serviceScreen.announcements.join('\n')}
    aria-label="Объявления, по одному на строку"
    placeholder="Объявления, по одному на строку"
    onchange={(e) => serviceScreen.setAnnouncements(e.currentTarget.value)}
  ></textarea>
  <button class="h-13 rounded-md border border-stroke-2 bg-active text-lg font-medium" onclick={welcome}>Показать экран ожидания</button>
</div>
