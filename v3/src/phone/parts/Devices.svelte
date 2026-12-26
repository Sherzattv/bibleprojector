<script lang="ts">
  import { untrack } from 'svelte'
  import { pairingUrl } from '../../lib/remote/protocol'
  import type { RemoteControl } from '../../lib/remote/control.svelte'
  import { ui } from '../../lib/ui/notices.svelte'
  import Qr from '../../lib/components/remote/Qr.svelte'

  /** Кто подключён к экрану, код для помощника и отключение */
  interface Props {
    control: RemoteControl
    room: string
  }
  let { control, room }: Props = $props()

  const url = $derived(control.invite ? pairingUrl(location.origin, room, control.invite.code) : null)
  $effect(() => () => control.closeInvite())

  // Помощник подключился — код больше не нужен
  let known = untrack(() => control.phones.length)
  $effect(() => {
    if (control.phones.length > known) control.closeInvite()
    known = control.phones.length
  })

  async function share() {
    if (!url) return
    try {
      if (navigator.share) await navigator.share({ url })
      else {
        await navigator.clipboard.writeText(url)
        ui.notify('Ссылка скопирована')
      }
    } catch {
      // Передумал делиться — код остаётся на экране
    }
  }

  let confirmEnd = $state(false)
  const screenText = $derived.by(() => {
    if (control.screen.mode === 'computer') {
      return control.screen.online ? 'Вы управляете вместе с компьютером.' : 'Компьютер не на связи.'
    }
    if (!control.screen.online) return 'Экран не на связи. Проверьте, что на нём открыта страница bibleprojector.kz/tv.'
    return control.screen.mode === 'simple'
      ? 'Экран на связи, простой режим: фон неподвижный, всё остальное как обычно.'
      : 'Экран на связи.'
  })
  const wide = 'min-h-13 w-full rounded-md border border-stroke-2 bg-active px-4 text-lg font-medium'
</script>

<p class="text-muted">{screenText}</p>

{#if url}
  <div class="mx-auto w-full max-w-64"><Qr text={url} /></div>
  <p class="text-center text-sm text-muted">Помощник наводит камеру на этот код. Он сработает один раз, в течение 10 минут.</p>
  <button class={wide} onclick={share}>Отправить ссылкой</button>
{:else}
  <ul class="flex flex-col gap-1.5">
    {#each control.phones as p (p.id)}
      <li class="flex min-h-13 items-center gap-2 rounded-md border border-stroke-2 bg-panel pr-1.5 pl-3.5">
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium">{p.name}{p.id === control.id ? ', это вы' : ''}</span>
          <span class="block text-xs text-muted">{p.online ? 'На связи' : 'Не на связи'}{p.owner ? ', главный' : ''}</span>
        </span>
        {#if control.owner && p.id !== control.id}
          <button class="h-11 rounded border border-stroke-2 px-3 text-sm text-live-ink" onclick={() => control.kick(p.id)}>Отключить</button>
        {/if}
      </li>
    {/each}
  </ul>
  {#if control.owner}
    <button class={wide} onclick={() => control.requestInvite()}>Подключить ещё телефон</button>
  {/if}
  <button
    class="{wide} text-live-ink"
    onclick={() => {
      if (confirmEnd) control.disconnect()
      confirmEnd = true
    }}
    >{confirmEnd
      ? control.owner && control.screen.mode !== 'computer'
        ? 'Точно? Экран очистится и покажет код'
        : 'Точно отключиться?'
      : control.owner && control.screen.mode !== 'computer'
        ? 'Отключить экран'
        : 'Отключиться'}</button
  >
{/if}
