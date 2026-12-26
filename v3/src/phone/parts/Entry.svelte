<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte'
  import type { RemoteControl } from '../../lib/remote/control.svelte'
  import { CLOSE, SHORT_PATH } from '../../lib/remote/protocol'
  import { forgetPairing } from '../pairing'

  /** Всё, что до пульта: подключение, ожидание разрешения, понятные отказы */
  interface Props {
    control: RemoteControl | null
    dataError: boolean
    onretry: () => void
  }
  let { control, dataError, onretry }: Props = $props()

  const SCAN = 'Откройте на экране bibleprojector.kz/tv и наведите на код камеру телефона.'

  interface View {
    title: string
    text: string
    wait?: boolean
    /** Предложить ввести цифры с экрана */
    digits?: boolean
    button?: string
    run?: () => void
  }
  const view = $derived.by((): View => {
    if (!control) return { title: 'Пульт для экрана', text: SCAN, digits: true }
    if (control.phase === 'asking') {
      return {
        title: 'Экран уже подключён к другому телефону',
        text: 'Мы спросили разрешение у того, кто сейчас управляет. Как только он согласится, пульт откроется сам. Если тот телефон недоступен, нажмите OK или любую клавишу у экрана и выберите «Подключить другой телефон».',
        wait: true,
      }
    }
    if (control.phase === 'closed') {
      switch (control.refused) {
        case CLOSE.replaced:
          return {
            title: 'Пульт открыт в другой вкладке',
            text: 'Управлять можно только из одной.',
            button: 'Управлять здесь',
            run: () => control.resume(),
          }
        case CLOSE.refused:
          return { title: 'Вам отказали', text: 'Тот, кто управляет экраном, не дал доступ.' }
        case CLOSE.full:
          return {
            title: 'Слишком много телефонов',
            text: 'Попробуйте позже или попросите отключить лишний.',
            button: 'Попробовать ещё раз',
            run: () => control.resume(),
          }
        case CLOSE.gone:
          return { title: 'Телефон отключён от экрана', text: `Чтобы вернуться: ${SCAN[0].toLowerCase()}${SCAN.slice(1)}`, digits: true }
        case CLOSE.noRoom:
          return { title: 'Сеанс с этим экраном закончился', text: SCAN, digits: true }
        default:
          return { title: 'Этот код уже не действует', text: SCAN, digits: true }
      }
    }
    if (dataError) {
      return {
        title: 'Тексты не загрузились',
        text: 'Проверьте интернет на телефоне.',
        button: 'Повторить',
        run: onretry,
      }
    }
    // Экран уже на связи, едут тексты
    if (control.phase === 'ready') return { title: 'Загружаю тексты…', text: '', wait: true }
    if (control.trouble === 'limit') {
      return {
        title: 'Связь на сегодня исчерпана',
        text: 'Бесплатный лимит обновится ночью. Сейчас слайды можно показать с компьютера: bibleprojector.kz/app',
      }
    }
    if (control.trouble === 'network') {
      return { title: 'Нет интернета', text: 'Проверьте сеть на телефоне. Пульт подключится сам.', wait: true }
    }
    return { title: 'Подключаюсь к экрану…', text: '', wait: true }
  })

  // Цифры с экрана: шестая сразу отправляет, кнопку искать не нужно
  let digits = $state('')
  let checking = $state(false)
  let error = $state('')

  async function enter() {
    digits = digits.replace(/\D/g, '').slice(0, 6)
    error = ''
    if (digits.length < 6 || checking) return
    checking = true
    try {
      const r = await fetch(SHORT_PATH, { method: 'POST', body: digits })
      if (r.ok) {
        const { room, code } = (await r.json()) as { room: string; code: string }
        location.replace(`${location.pathname}#${room}${code}`)
        location.reload()
        return
      }
      digits = ''
      if (r.status === 404) error = 'Такого кода нет. Проверьте цифры на экране: они обновляются.'
      else if (r.status === 423) error = 'Слишком много попыток. Подождите 10 минут или наведите камеру на QR-код.'
      else error = 'Связь на сегодня исчерпана, лимит обновится ночью.'
    } catch {
      error = 'Нет интернета. Проверьте сеть на телефоне.'
    }
    checking = false
  }

  // Пускать дважды по одному коду не будут — в следующий раз начнём с чистого листа
  $effect(() => {
    if (control?.phase !== 'closed') return
    if (control.refused !== CLOSE.replaced && control.refused !== CLOSE.full) forgetPairing()
  })
</script>

<div class="phone safe-bottom flex flex-col justify-end gap-3 bg-bg px-6 pb-10" role="status">
  {#if view.wait}<LoaderCircle size={30} class="animate-spin text-accent" />{/if}
  <h1 class="text-xl font-semibold">{view.title}</h1>
  {#if view.text}<p class="text-lg text-muted">{view.text}</p>{/if}
  {#if view.digits}
    <label class="mt-2 text-muted" for="digits">Камера не читает? Введите шесть цифр с экрана</label>
    <input
      id="digits"
      bind:value={digits}
      oninput={enter}
      disabled={checking}
      inputmode="numeric"
      autocomplete="one-time-code"
      maxlength="7"
      placeholder="000 000"
      class="h-16 rounded-md border border-stroke-2 bg-panel-2 text-center text-[30px] tracking-[0.2em] tabular-nums outline-none placeholder:text-stroke-2 focus:border-accent"
    />
    {#if error}<p class="text-amber" role="alert">{error}</p>{/if}
  {/if}
  {#if view.button}
    <button class="mt-2 h-15 rounded-md bg-go-deep text-lg font-semibold text-white" onclick={view.run}>{view.button}</button>
  {/if}
</div>
