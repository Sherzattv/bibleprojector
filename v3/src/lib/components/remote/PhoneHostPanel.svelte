<script lang="ts">
  import { untrack } from 'svelte'
  import { phoneHost } from '../../remote/host.svelte'
  import Qr from './Qr.svelte'
  import ShortCode from './ShortCode.svelte'

  /** Панель «Управлять с телефона»: код, список телефонов, отключение */
  const control = $derived(phoneHost.control)
  const phones = $derived(control?.phones.filter((p) => p.id !== control.id) ?? [])

  // Панель открыли — код нужен сразу; закрыли — он больше не действует на виду
  $effect(() => {
    untrack(() => phoneHost.start())
    return () => phoneHost.control?.closeInvite()
  })
  $effect(() => {
    if (control?.phase === 'ready' && !untrack(() => phones.length)) control.requestInvite()
  })
  let known = 0
  $effect(() => {
    if (phones.length > known) control?.closeInvite()
    known = phones.length
  })
  $effect(() => {
    if (control?.phase === 'closed') untrack(() => phoneHost.forget())
  })

  let copied = $state('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(phoneHost.url ?? '')
      copied = 'Скопировано, отправьте себе'
    } catch {
      copied = 'Не вышло скопировать'
    }
    setTimeout(() => (copied = ''), 3000)
  }

  const small =
    'h-7 rounded border border-stroke-2 bg-panel px-2 text-sm text-muted hover:bg-hover hover:text-ink'
</script>

<div class="text-sm font-medium text-ink">Управлять с телефона</div>
{#if phoneHost.url}
  <Qr text={phoneHost.url} />
  {#if control?.invite?.short}<ShortCode short={control.invite.short} />{/if}
  <button class={small} onclick={copy}>{copied || 'Скопировать ссылку для телефона'}</button>
  <p class="text-xs text-faint">
    Наведите камеру телефона. Код виден только здесь и сработает один раз. Телефон и этот пульт
    управляют вместе: выполняется последнее нажатие.
  </p>
{:else if control?.phase !== 'ready'}
  <p class="text-xs text-faint">
    {#if control?.trouble === 'limit'}
      Бесплатный лимит связи на сегодня исчерпан, он обновится ночью. Сам пульт работает как обычно.
    {:else if control?.trouble === 'network'}
      Нет интернета. Для телефона он нужен, сам пульт работает как обычно.
    {:else}
      Готовим код…
    {/if}
  </p>
{/if}

{#if phones.length}
  <ul class="flex flex-col gap-1">
    {#each phones as p (p.id)}
      <li class="flex items-center gap-2 text-sm text-muted">
        <span class="size-1.5 shrink-0 rounded-full {p.online ? 'bg-go' : 'bg-stroke-2'}"></span>
        <span class="min-w-0 flex-1 truncate">{p.name}{p.online ? '' : ', не на связи'}</span>
        <button class={small} onclick={() => control?.kick(p.id)}>Отключить</button>
      </li>
    {/each}
  </ul>
  {#if !phoneHost.url}
    <button class={small} onclick={() => control?.requestInvite()}>Подключить ещё телефон</button>
  {/if}
  <button class={small} onclick={() => phoneHost.stop()}>Отключить все телефоны</button>
{/if}
<p class="border-t border-stroke pt-2 text-xs text-faint">
  Без компьютера: откройте на телевизоре bibleprojector.kz/tv и наведите телефон на код.
</p>
