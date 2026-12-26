/**
 * Что сказать оператору о ролике: ошибки YouTube простыми словами, проверка
 * готовности до GO и подпись состояния.
 * Чистый модуль — покрыт tests/video/messages.test.ts.
 */
import { PLAYER_ERROR, type PlayerPhase, type PlayerStatus, type VideoMode } from './protocol'

/** Ответ справочной YouTube (oEmbed) о ролике */
export type LookupResult = 'found' | 'forbidden' | 'missing' | 'unknown'

/**
 * Что случилось и что делать — двумя короткими фразами. Удалённому ролику
 * плеер отвечает тем же кодом 150, что и запрету на показ, — причину
 * различает справочная (проверено на настоящем YouTube).
 */
export function playerErrorText(code: number, lookup: LookupResult = 'unknown'): string {
  switch (code) {
    case PLAYER_ERROR.badRequest:
      return 'Ссылка на ролик повреждена. Скопируйте её на YouTube ещё раз.'
    case PLAYER_ERROR.notFound:
      return 'Ролик удалён или закрыт автором. Найдите другой такой же.'
    case PLAYER_ERROR.embedForbidden:
    case PLAYER_ERROR.embedForbiddenAlias:
      if (lookup === 'missing') return playerErrorText(PLAYER_ERROR.notFound)
      return lookup === 'found'
        ? 'Автор разрешил смотреть этот ролик только на самом YouTube. Возьмите такой же ролик у другого канала.'
        : 'YouTube не даёт показать этот ролик у нас: автор запретил или закрыл его. Возьмите такой же ролик у другого канала.'
    case PLAYER_ERROR.noReferer:
      return `YouTube не увидел адрес нашего сайта (ошибка 153). Откройте приложение по обычному адресу bibleprojector.kz/app и отключите расширения, которые прячут адрес сайта.`
    case PLAYER_ERROR.noPlayer:
      return 'Плеер YouTube не загрузился. Проверьте интернет и не закрыт ли YouTube в этой сети.'
    case PLAYER_ERROR.noAnswer:
      return 'YouTube не отвечает. Проверьте интернет и попробуйте ещё раз.'
    case PLAYER_ERROR.html5:
      return 'Браузер не смог показать этот ролик. Попробуйте ещё раз или возьмите другой.'
    default:
      return `YouTube не смог показать ролик (ошибка ${code}). Попробуйте ещё раз или возьмите другой.`
  }
}

/** С такой ошибкой ролик не пойдёт, сколько ни запускай: GO её не пропускает */
export function isFatalError(code: number | null): boolean {
  return (
    code === PLAYER_ERROR.badRequest ||
    code === PLAYER_ERROR.notFound ||
    code === PLAYER_ERROR.embedForbidden ||
    code === PLAYER_ERROR.embedForbiddenAlias ||
    code === PLAYER_ERROR.noReferer
  )
}

export interface CheckInput {
  mode: VideoMode
  online: boolean
  /** Экран проектора на связи */
  connected: boolean
  /** Разрешён ли звук на экране; null — экран не сказал */
  sound: boolean | null
  /** Экран открыт через диалог Chrome (Presentation API) */
  presentation: boolean
  /** Плеер, который проверяет ролик заранее (превью или музыка) */
  probe: Pick<PlayerStatus, 'phase' | 'error'> | null
  lookup: LookupResult
}

export type CheckAction = 'open-screen' | 'allow-sound' | 'retry'

export interface Check {
  level: 'ok' | 'warn' | 'bad' | 'wait' | 'info'
  text: string
  action?: CheckAction
}

/** Список готовности под превью: всё, что можно узнать до GO */
export function videoChecks(input: CheckInput): Check[] {
  const checks: Check[] = []
  if (!input.online) {
    checks.push({ level: 'bad', text: 'Нет интернета: ролик не заиграет. Песни и стихи работают как обычно.' })
  } else checks.push(probeCheck(input))

  if (input.mode === 'music') {
    checks.push({
      level: 'info',
      text: 'Зал услышит музыку с этого компьютера, а на экране останутся ваши слайды. Рекламу можно пропустить прямо в плеере.',
    })
    return checks
  }

  if (!input.connected) {
    checks.push({ level: 'bad', text: 'Экран проектора не открыт: ролик негде показать.', action: 'open-screen' })
    return checks
  }
  checks.push({ level: 'ok', text: 'Экран проектора подключён' })
  if (input.sound === false) {
    checks.push({
      level: 'warn',
      text: 'Браузер не даёт экрану звук, пока на нём ни разу не нажали.',
      action: 'allow-sound',
    })
  } else if (input.sound) checks.push({ level: 'ok', text: 'Звук на экране разрешён' })

  checks.push({
    level: 'info',
    text: input.presentation
      ? 'Экран открыт через окно Chrome: вход в YouTube и Premium там не действуют, реклама возможна. С подпиской открывайте экран стрелкой рядом с кнопкой «Открыть экран», выбрав монитор.'
      : 'Перед роликом YouTube может показать рекламу. Её не будет, если в этом браузере выполнен вход в YouTube с подпиской Premium.',
  })
  return checks
}

function probeCheck({ probe, lookup }: CheckInput): Check {
  if (probe?.phase === 'error' && probe.error !== null) {
    return isFatalError(probe.error)
      ? { level: 'bad', text: playerErrorText(probe.error, lookup) }
      : { level: 'bad', text: playerErrorText(probe.error), action: 'retry' }
  }
  if (lookup === 'missing') return { level: 'bad', text: playerErrorText(PLAYER_ERROR.notFound) }
  if (lookup === 'forbidden') {
    return {
      level: 'warn',
      text: 'Похоже, ролик закрыт или автор запретил показывать его вне YouTube. Проверьте: нажмите на него в превью.',
    }
  }
  if (!probe || probe.phase === 'loading') return { level: 'wait', text: 'Проверяю ролик…' }
  return { level: 'ok', text: 'YouTube открыл ролик без ошибок' }
}

export interface PhaseContext {
  mode: VideoMode
  phase: PlayerPhase
  /** Сколько длится это состояние, мс */
  forMs: number
  blackout: boolean
  /** Экран закрыт заставкой */
  covered: boolean
  connected: boolean
  online: boolean
  /** Где монитор проектора относительно пульта: «справа», «слева»… */
  direction: string | null
}

/** Через столько ожидания говорим про рекламу: раньше — просто запуск */
export const AD_HINT_MS = 2500

/** YouTube не сообщает, что идёт реклама: видно только, что ролик стоит */
function adHint({ mode, direction }: PhaseContext): string {
  if (mode === 'music') return 'реклама или загрузка. «Пропустить» есть в самом плеере'
  const where = direction ? ` (он ${direction})` : ''
  return `реклама или загрузка. «Пропустить» нажмите мышью на экране проектора${where}`
}

/** Подпись под названием ролика: что происходит и что видит зал */
export function phaseText(ctx: PhaseContext): string {
  const { mode, phase } = ctx
  if (mode === 'video') {
    if (!ctx.connected) return 'экран проектора отключился'
    if (ctx.blackout) return 'чёрный экран, ролик на паузе'
    if (ctx.covered) return 'на экране заставка, ролик на паузе'
  }
  switch (phase) {
    case 'loading':
      return 'загружаю…'
    case 'ready':
      return mode === 'video' ? 'готов, зал видит фон' : 'готова'
    case 'starting':
      if (!ctx.online) return 'нет интернета'
      if (ctx.forMs < AD_HINT_MS) return 'запускаю…'
      return adHint(ctx)
    case 'playing':
      return mode === 'video' ? 'идёт на экране' : 'играет, на экране слайды'
    case 'buffering':
      if (!ctx.online) return 'нет интернета, ролик остановился'
      return ctx.forMs < AD_HINT_MS ? 'загружается…' : adHint(ctx)
    case 'paused':
      return mode === 'video' ? 'пауза, зал видит фон' : 'пауза'
    case 'ended':
      return mode === 'video' ? 'закончился, зал видит фон' : 'закончилась'
    case 'blocked':
      return mode === 'video'
        ? 'браузер не дал включить звук на экране'
        : 'браузер не дал включить звук'
    case 'error':
      return mode === 'video' ? 'не показан, зал видит фон' : 'не играет'
  }
}

/**
 * Ролик открыт на телефоне. Экран /tv/ роликов не показывает; рядом с
 * компьютером ролик идёт в его окне проектора, а телефон им управляет
 */
export function viewerText(atComputer: boolean, mode: VideoMode, started = false): string {
  if (!atComputer) {
    return 'На этом экране ролики YouTube не показываются. Откройте ролик на компьютере: bibleprojector.kz/app.'
  }
  if (started) {
    return mode === 'video'
      ? 'Ролик на экране проектора. Рекламу пропускают мышью там же.'
      : 'Музыка идёт с компьютера, на экране — ваши слайды.'
  }
  return mode === 'video'
    ? 'Ролик пойдёт на экране проектора, звук — с компьютера. Если начнётся реклама, «Пропустить» нажимают мышью на экране проектора.'
    : 'Музыка заиграет с компьютера, на экране останутся ваши слайды.'
}

interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** Куда вести мышь от монитора пульта к монитору проектора */
export function screenDirection(from: Rect | null, to: Rect | null): string | null {
  if (!from || !to) return null
  if (to.left >= from.left + from.width) return 'справа'
  if (to.left + to.width <= from.left) return 'слева'
  if (to.top + to.height <= from.top) return 'сверху'
  if (to.top >= from.top + from.height) return 'снизу'
  return null
}
