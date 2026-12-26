<script lang="ts">
  import { Smartphone } from '@lucide/svelte'
  import { createBrowserStore } from '../../utils/storage'
  import Popover from '../ui/Popover.svelte'
  import { headerIconButton } from '../ui/styles'

  /**
   * Телефон как второй пульт. Всё, что для этого нужно, грузится по нажатию:
   * пульт без телефона не открывает ни одного соединения и не тяжелеет.
   */
  const load = () =>
    Promise.all([
      import('../remote/PhoneHostPanel.svelte'),
      import('../remote/PhoneAsk.svelte'),
      import('../../remote/host.svelte'),
    ])
  let parts = $state.raw<Awaited<ReturnType<typeof load>> | null>(null)
  let failed = $state(false)

  async function prepare() {
    failed = false
    try {
      parts ??= await load()
    } catch {
      failed = true
    }
  }

  // Пульт перезагрузили во время служения — телефон остаётся подключён.
  // Ключ тот же, что HOST_KEY в remote/host.svelte.ts: сам модуль ещё не загружен
  $effect(() => {
    if (createBrowserStore().get('bp-host') === null) return
    void prepare().then(() => parts?.[2].phoneHost.start())
  })

  const phones = $derived.by(() => {
    const control = parts?.[2].phoneHost.control
    return control?.phones.filter((p) => p.online && p.id !== control.id).length ?? 0
  })
  let open = $state(false)
</script>

<Popover label="Управление с телефона" panelClass="flex w-64 flex-col gap-2.5 p-3" bind:open>
  {#snippet trigger({ open: shown, toggle })}
    <button
      class="relative {headerIconButton(shown)}"
      onclick={() => {
        void prepare()
        toggle()
      }}
      title={phones ? 'Телефон подключён' : 'Управлять с телефона'}
      aria-label="Управлять с телефона"
      aria-expanded={shown}
    >
      <Smartphone size={13} />
      {#if phones}<span class="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-go"></span>{/if}
    </button>
  {/snippet}
  {#if parts}
    {@const Panel = parts[0].default}
    <Panel />
  {:else}
    <p class="text-xs text-faint">{failed ? 'Не загрузилось: нужен интернет.' : 'Загружаю…'}</p>
  {/if}
</Popover>
{#if parts}
  {@const Ask = parts[1].default}
  <Ask />
{/if}
