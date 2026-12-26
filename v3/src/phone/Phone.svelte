<script lang="ts">
  import { untrack } from 'svelte'
  import { data } from '../lib/data/db.svelte'
  import { PartsStore } from '../lib/data/parts.svelte'
  import { serviceScreen } from '../lib/projection/service-screen.svelte'
  import { projSettings } from '../lib/projection/settings.svelte'
  import { currentContent } from '../lib/projector/sync.svelte'
  import { RemoteControl } from '../lib/remote/control.svelte'
  import { roomSocketUrl } from '../lib/remote/protocol'
  import { setlist } from '../lib/show/setlist.svelte'
  import { show } from '../lib/show/show.svelte'
  import { ui } from '../lib/ui/notices.svelte'
  import { videoDeck } from '../lib/video/deck.svelte'
  import { PhoneActions, itemSource, type Tab } from './actions.svelte'
  import { markBorrowed, readPairing, telegramStart } from './pairing'
  import { PhoneSearch } from './search.svelte'
  import { onKeyboard } from './viewport'
  import AirStrip from './parts/AirStrip.svelte'
  import BibleTab from './parts/BibleTab.svelte'
  import Devices from './parts/Devices.svelte'
  import Entry from './parts/Entry.svelte'
  import Look from './parts/Look.svelte'
  import OrderTab from './parts/OrderTab.svelte'
  import PlayerStrip from './parts/PlayerStrip.svelte'
  import Saver from './parts/Saver.svelte'
  import SearchTab from './parts/SearchTab.svelte'
  import Sheet from './parts/Sheet.svelte'
  import SlidesTab from './parts/SlidesTab.svelte'
  import SongsTab from './parts/SongsTab.svelte'
  import Toast from './parts/Toast.svelte'
  import Transport from './parts/Transport.svelte'
  import VersePicker from './parts/VersePicker.svelte'
  import AskSheet from './parts/AskSheet.svelte'

  /**
   * Пульт на телефоне. Вся логика эфира — та же, что на компьютере; здесь
   * раскладка под большой палец: важное внизу, экран зала — полоской сверху.
   */
  // Плееров у телефона нет: ролик YouTube показывает компьютер, телефон просит
  videoDeck.viewer = true

  const pairing = readPairing(telegramStart(location.search, location.hash) || location.hash)
  const parts = new PartsStore(data, '/app/data/')
  const search = new PhoneSearch()
  parts.local = search
  const actions = new PhoneActions(parts)

  const control = pairing
    ? new RemoteControl({
        url: roomSocketUrl(location.origin, pairing.room),
        credentials: pairing.code
          ? { role: 'join', key: pairing.key, code: pairing.code }
          : { role: 'phone', key: pairing.key },
        ensure: actions.ensure,
        air: () => ({ content: currentContent(), settings: projSettings.snapshot() }),
        onJoin(empty) {
          // Код сработал — в адресе остаётся только комната: ссылку из истории
          // или закладки больше некому перехватить
          history.replaceState(null, '', `${location.pathname}#${pairing.room}`)
          // Пришли по коду туда, где уже работают: дальше порядок и вид — общие,
          // а свои, собранные дома, остаются в телефоне нетронутыми
          if (!pairing.borrowed && (empty || !pairing.code)) return
          markBorrowed(pairing)
          setlist.reset()
          serviceScreen.resetStore()
          projSettings.reset()
        },
      })
    : null

  $effect(() => {
    videoDeck.atComputer = control?.screen.mode === 'computer'
    videoDeck.reachable = control?.link === 'online' && control.screen.online
  })

  // Связь и данные — параллельно: пульт виден сразу, как готово и то и другое
  $effect(() => {
    control?.start()
    return () => control?.stop()
  })

  let dataError = $state(false)
  async function loadData() {
    dataError = false
    try {
      await parts.start()
      await parts.loadCatalogs()
      search.start(data.songs, data.translation)
    } catch (e) {
      console.error('Данные не загрузились', e)
      dataError = true
    }
  }
  $effect(() => {
    if (pairing) untrack(() => void loadData())
  })

  // Вошли в пустую комнату, а порядок уже собран — готовим первый пункт
  let prepared = false
  $effect(() => {
    if (prepared || control?.phase !== 'ready' || data.status !== 'ready') return
    prepared = true
    if (control.fresh && !show.source && setlist.items.length) untrack(() => void actions.openItem(0))
  })

  // Тексты порядка служения — заранее, по одному: пункт откроется сразу и
  // даже если к этому времени пропадёт сеть
  $effect(() => {
    if (control?.phase !== 'ready' || data.status !== 'ready') return
    const items = [...setlist.items]
    // Сменили перевод — тексты нужны уже в нём
    void data.translation
    let stopped = false
    untrack(async () => {
      for (const item of items) {
        await new Promise((r) => setTimeout(r, 250))
        if (stopped) return
        await actions.prefetch(itemSource(item))
      }
    })
    return () => (stopped = true)
  })

  // Второй перевод мог приехать позже главы
  $effect(() => {
    void data.bibles
    untrack(() => show.refreshSecondary())
  })

  // Экран сам перешёл на упрощённый вид — оператор должен узнать об этом сразу
  let slow = false
  $effect(() => {
    const now = control?.screen.why === 'slow'
    if (now && !slow) ui.notify('Экран не тянет живой фон — показываю неподвижный. Слайды работают как обычно.')
    slow = now
  })

  let sheet = $state<'look' | 'saver' | 'devices' | 'verse' | null>(null)
  const close = () => (sheet = null)

  let typing = $state(false)
  $effect(() => onKeyboard((open) => (typing = open)))

  // Телефон не гаснет, пока пульт открыт: разблокировать его посреди песни некогда
  $effect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {})
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => document.removeEventListener('visibilitychange', ask)
  })

  const TABS: Array<[Tab, string]> = [
    ['slides', 'Слайды'],
    ['search', 'Поиск'],
    ['bible', 'Библия'],
    ['songs', 'Песни'],
    ['order', 'Порядок'],
  ]
</script>

{#if !control || control.phase !== 'ready' || data.status !== 'ready'}
  <Entry {control} {dataError} onretry={loadData} />
{:else}
  <div class="phone flex flex-col bg-bg text-base">
    <AirStrip {control} ondevices={() => (sheet = 'devices')} />

    <main class="flex min-h-0 flex-1 flex-col">
      {#if actions.tab === 'slides'}
        <SlidesTab {actions} />
      {:else if actions.tab === 'search'}
        <SearchTab {actions} {parts} {search} />
      {:else if actions.tab === 'bible'}
        <BibleTab {actions} {parts} />
      {:else if actions.tab === 'songs'}
        <SongsTab {actions} {parts} />
      {:else}
        <OrderTab {actions} />
      {/if}
    </main>

    <!-- Пока открыта клавиатура, место нужно результатам поиска -->
    {#if !typing}
      <div class="safe-bottom shrink-0 border-t border-stroke bg-panel px-3 pt-2 short:pt-1.5">
        <PlayerStrip {actions} />
        <Transport
          {actions}
          main={actions.tab === 'slides'}
          onlook={() => (sheet = 'look')}
          onsaver={() => (sheet = 'saver')}
          onverse={() => (sheet = 'verse')}
        />
        <nav class="mt-1 grid grid-cols-5" aria-label="Разделы">
          {#each TABS as [id, label] (id)}
            <button
              class="h-12 border-t-2 text-sm short:h-10 {actions.tab === id
                ? 'border-accent text-ink'
                : 'border-transparent text-muted'}"
              aria-current={actions.tab === id ? 'page' : undefined}
              onclick={() => (actions.tab = id)}>{label}</button
            >
          {/each}
        </nav>
      </div>
    {/if}

    {#if control.owner && control.asks.length}
      <AskSheet {control} />
    {:else if sheet === 'look'}
      <Sheet title="Вид экрана" onclose={close}><Look {actions} screen={control.screen} onfull={() => control.tryFull()} /></Sheet>
    {:else if sheet === 'saver'}
      <Sheet title="Заставка" onclose={close}><Saver onclose={close} /></Sheet>
    {:else if sheet === 'devices'}
      <Sheet title="Экран и телефоны" onclose={close}><Devices {control} room={pairing!.room} /></Sheet>
    {:else if sheet === 'verse'}
      <Sheet title="Показать стих" onclose={close}><VersePicker {actions} onclose={close} /></Sheet>
    {/if}
    <Toast />
  </div>
{/if}
