/**
 * Страница экрана (/tv/): открывает комнату, показывает QR-код и принимает
 * слайды от телефона. Собирается отдельно и под старые браузеры: сама она и
 * простой экран работают на телевизорах с 2018 года, а полный экран — тот же,
 * что у проектора, — подгружается поверх только там, где он потянет.
 *
 * Правило: в зале никогда не видно служебных сообщений поверх слайда. Пропала
 * связь — остаётся последний слайд, переподключаемся молча.
 */
import './polyfills'
import { encode } from 'uqr'
import { isAnimated } from '../lib/backgrounds/settings'
import { normalizeProjectionSettings, type ProjectionContent } from '../lib/projection/content'
import { withoutVideo } from './no-video'
import type { Channel } from '../lib/projector/link.svelte'
import { clockOffset, shiftClock } from '../lib/remote/clock'
import {
  credentialProtocols,
  isKey,
  isRoomId,
  newKey,
  newRoomId,
  pairingUrl,
  roomSocketUrl,
  type Air,
  type SimpleReason,
} from '../lib/remote/protocol'
import { RoomSocket, type Trouble } from '../lib/remote/socket'
import { canRunFull, chooseMode, isTv } from './capability'
import { SimpleView } from './simple-view'

/** Имена файлов полного экрана подставляет сборка (scripts/build-remote.mjs) */
declare const __FULL_JS__: string
declare const __FULL_CSS__: string

const IDENTITY_KEY = 'bp-tv'
/** До какого времени не пробовать полный вид: в прошлый раз экран не потянул */
const SLOW_KEY = 'bp-tv-slow'
const SLOW_MS = 7 * 24 * 3600_000
/** Цифры под QR продлеваем с запасом до конца их срока */
const SHORT_RENEW_MS = 60_000
/** Сколько видно «Телефон подключён» */
const LINKED_MS = 4000
/** Панель кнопок сама прячется: зал не должен её рассматривать */
const BAR_MS = 5000
/** Код для другого телефона показываем поверх слайда не дольше этого */
const TAKEOVER_MS = 120_000
const FULL_LOAD_MS = 20_000
const RETRY_FULL_MS = 30_000

const byId = (id: string) => document.getElementById(id) as HTMLElement
const panel = byId('panel')
const view = byId('view')
const bar = byId('bar')

// ── Кто этот экран ─────────────────────────────────────

interface Identity {
  room: string
  key: string
}

function readIdentity(): Identity | null {
  try {
    const v = JSON.parse(localStorage.getItem(IDENTITY_KEY) || 'null') as Partial<Identity> | null
    return v && isRoomId(v.room) && isKey(v.key) ? { room: v.room, key: v.key } : null
  } catch {
    return null
  }
}

function newIdentity(): Identity {
  const id = { room: newRoomId(), key: newKey() }
  try {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(id))
  } catch {
    // Память закрыта — экран просто начнёт с нового кода после перезагрузки
  }
  return id
}

// ── Что показываем ─────────────────────────────────────

let air: Air | null = null
let rev = 0
let offset = 0
let socket: RoomSocket
let me: Identity
/** Полный экран, если он открылся; до этого слайды рисует простой */
let full: Channel | null = null
let simple: SimpleView | null = new SimpleView(view)
/** Почему вид упрощённый — пульт говорит об этом оператору */
let why: SimpleReason | undefined

const EMPTY: ProjectionContent = { kind: 'empty' }

function render(): void {
  const content = air ? withoutVideo(shiftClock(air.content, -offset)) : EMPTY
  const settings = air ? air.settings : null
  if (full) full.onmessage?.({ type: 'state', content, settings })
  else simple?.show(content as ProjectionContent, normalizeProjectionSettings(settings))
  confirm(rev)
}

/** «Показано» — только когда браузер действительно нарисовал кадр */
function confirm(shown: number): void {
  if (!shown || document.visibilityState === 'hidden') return
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (shown === rev) socket.send({ t: 'seen', rev: shown })
    }),
  )
}

// ── Служебная панель ───────────────────────────────────

type PanelState = 'none' | 'text' | 'code' | 'takeover'
let state: PanelState = 'text'
let linkedTimer: ReturnType<typeof setTimeout> | undefined
let takeoverTimer: ReturnType<typeof setTimeout> | undefined
let shortTimer: ReturnType<typeof setTimeout> | undefined

function setPanel(next: PanelState, title = '', text = ''): void {
  state = next
  clearTimeout(linkedTimer)
  panel.className = next === 'none' ? 'hidden' : next
  byId('title').textContent = title
  byId('text').textContent = text
  byId('cancel').style.display = next === 'takeover' ? '' : 'none'
  syncFullscreen()
}

/** Код, который сейчас на экране, и ссылка с ним же */
let shownCode = ''
let link = ''

function drawCode(code: string): void {
  const url = pairingUrl(location.origin, me.room, code)
  if (code !== shownCode) byId('short').textContent = ''
  shownCode = code
  link = url
  const qr = encode(url, { ecc: 'M', border: 0 })
  let path = ''
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) if (qr.data[y][x]) path += `M${x} ${y}h1v1h-1z`
  }
  byId('qr').innerHTML =
    `<svg viewBox="0 0 ${qr.size} ${qr.size}" shape-rendering="crispEdges" role="img"` +
    ` aria-label="QR-код для телефона"><path d="${path}"/></svg>`
  // Для автотестов и для тех, у кого камера не читает код
  byId('qr').setAttribute('data-url', url)
}

/** Цифры для тех, у кого камера не читает код: bibleprojector.kz/p */
function showShort(code: string, short: string, until: number): void {
  if (code !== shownCode) return
  byId('short').textContent = `${short.slice(0, 3)}\u00a0${short.slice(3)}`
  byId('manual').style.display = ''
  clearTimeout(shortTimer)
  shortTimer = setTimeout(
    () => socket.send({ t: 'short' }),
    Math.max(SHORT_RENEW_MS, until - offset - Date.now() - SHORT_RENEW_MS),
  )
}

function clearCode(): void {
  clearTimeout(shortTimer)
  shownCode = link = ''
  byId('manual').style.display = 'none'
  byId('qr').innerHTML = ''
  byId('qr').removeAttribute('data-url')
}

function showCode(code: string | null, paired: boolean, name?: string): void {
  clearTimeout(takeoverTimer)
  if (code && !paired) {
    drawCode(code)
    setPanel(
      'code',
      'Наведите камеру телефона',
      'Телефон станет пультом для этого экрана. Устанавливать ничего не нужно.',
    )
  } else if (code) {
    drawCode(code)
    setPanel('takeover', 'Подключить другой телефон', 'Прежний телефон отключится, слайд останется.')
    takeoverTimer = setTimeout(cancelTakeover, TAKEOVER_MS)
  } else {
    clearCode()
    if (!name) return setPanel('none')
    setPanel('text', 'Телефон подключён', name)
    linkedTimer = setTimeout(() => setPanel('none'), LINKED_MS)
  }
}

function cancelTakeover(): void {
  socket.send({ t: 'code', on: false })
  if (state === 'takeover') showCode(null, true)
}

function onTrouble(trouble: Trouble): void {
  // Поверх слайда — ничего: зал не виноват
  if (state !== 'text' || air) return
  if (trouble === 'limit') {
    setPanel(
      'text',
      'Сервис связи на сегодня исчерпан',
      'Бесплатный лимит обновится ночью. Сейчас слайды можно показать с компьютера: bibleprojector.kz/app',
    )
  } else setPanel('text', 'Нет интернета', 'Проверьте сеть. Экран подключится сам.')
}

// ── Связь ──────────────────────────────────────────────

function connect(fresh: boolean): void {
  me = (fresh ? null : readIdentity()) || newIdentity()
  socket = new RoomSocket({
    url: roomSocketUrl(location.origin, me.room),
    protocols: () => credentialProtocols({ role: 'screen', key: me.key }),
    onStatus: () => {},
    // Комната истекла или занята другим экраном — открываем новую
    onRefused: () => {
      air = null
      rev = 0
      render()
      connect(true)
    },
    onTrouble,
    onMessage(m) {
      if (m.t === 'room') {
        offset = clockOffset(m.now)
        sendMode()
        accept(m)
        showCode((m.code as string) || null, m.paired === true)
      } else if (m.t === 'air') accept(m)
      else if (m.t === 'short') showShort(m.code as string, m.short as string, Number(m.until))
      else if (m.t === 'full') retryFull()
      else if (m.t === 'code') {
        showCode((m.code as string) || null, m.paired === true, m.name as string | undefined)
      }
    },
  })
  socket.start()
}

function accept(m: { [k: string]: unknown }): void {
  air = (m.air as Air | null) || null
  rev = Number(m.rev) || 0
  render()
  // Слайд важнее приветствия
  if (air && state === 'text' && (air.content as { kind?: string }).kind !== 'empty') setPanel('none')
}

// ── Кнопки у экрана: мышь, пульт телевизора ────────────

let barTimer: ReturnType<typeof setTimeout> | undefined

function fullscreenApi(): (() => unknown) | null {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void }
  const fn = root.requestFullscreen || root.webkitRequestFullscreen
  return fn ? () => fn.call(root) : null
}
function isFullscreen(): boolean {
  const doc = document as Document & { webkitFullscreenElement?: Element }
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement)
}
function enterFullscreen(): void {
  try {
    const result = fullscreenApi()?.() as Promise<void> | undefined
    result?.catch?.(() => {})
  } catch {
    // Браузер не разрешил — кнопка останется на месте
  }
}

function syncFullscreen(): void {
  const useful = fullscreenApi() !== null && !isFullscreen()
  const shown = (on: boolean) => (on ? '' : 'none')
  byId('expand').style.display = shown(useful && state !== 'none')
  byId('bar-expand').style.display = shown(useful)
}

function showBar(): void {
  if (state !== 'none') return
  bar.className = ''
  document.body.className = ''
  clearTimeout(barTimer)
  barTimer = setTimeout(hideBar, BAR_MS)
}
function hideBar(): void {
  clearTimeout(barTimer)
  bar.className = 'hidden'
  document.body.className = 'quiet'
}

/** Пульт телевизора: стрелки ходят по кнопкам, OK нажимает */
function onKey(e: KeyboardEvent): void {
  const code = e.keyCode
  const back = code === 27 || code === 8 || code === 461 || code === 10009
  if (back && state === 'takeover') {
    e.preventDefault()
    return cancelTakeover()
  }
  const arrow = code >= 37 && code <= 40
  if (!arrow && code !== 13) return
  const wasHidden = bar.className === 'hidden'
  showBar()
  const box = state === 'none' ? bar : panel
  const buttons: HTMLButtonElement[] = []
  const all = box.querySelectorAll('button')
  for (let i = 0; i < all.length; i++) if (all[i].style.display !== 'none') buttons.push(all[i])
  if (!buttons.length) return
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (arrow) {
    e.preventDefault()
    const step = code === 37 || code === 38 ? -1 : 1
    buttons[(at + step + buttons.length) % buttons.length].focus()
  } else if (at < 0 || (state === 'none' && wasHidden)) {
    // Первое OK только открывает кнопки: случайное нажатие ничего не меняет
    e.preventDefault()
    buttons[0].focus()
  }
}

function listen(): void {
  let lastX = -1
  let lastY = -1
  document.addEventListener('mousemove', (e) => {
    // Браузеры шлют mousemove и без движения, когда меняется картинка под курсором
    if (e.screenX === lastX && e.screenY === lastY) return
    const first = lastX < 0
    lastX = e.screenX
    lastY = e.screenY
    if (!first) showBar()
  })
  document.addEventListener('click', showBar)
  document.addEventListener('keydown', onKey)
  document.addEventListener('dblclick', () => {
    if (!isFullscreen()) enterFullscreen()
  })
  document.addEventListener('fullscreenchange', syncFullscreen)
  document.addEventListener('webkitfullscreenchange', syncFullscreen)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') confirm(rev)
  })
  byId('expand').onclick = enterFullscreen
  byId('bar-expand').onclick = enterFullscreen
  byId('cancel').onclick = cancelTakeover
  const copy = byId('copy')
  // Ссылку отправляют себе или помощнику в любой мессенджер
  if (navigator.clipboard && !isTv(navigator.userAgent)) {
    copy.onclick = () => {
      navigator.clipboard.writeText(link).then(
        () => (copy.textContent = 'Ссылка скопирована'),
        () => (copy.textContent = 'Не вышло скопировать'),
      )
      setTimeout(() => (copy.textContent = 'Скопировать ссылку'), 3000)
    }
  } else copy.parentNode!.removeChild(copy)
  byId('bar-phone').onclick = () => {
    hideBar()
    socket.send({ t: 'code', on: true })
  }
}

/** Экран не должен гаснуть во время проповеди; блокировку снимает сам браузер */
function keepAwake(): void {
  const ask = () => {
    if (document.visibilityState === 'hidden') return
    navigator.wakeLock?.request('screen').catch(() => {})
  }
  ask()
  document.addEventListener('visibilitychange', ask)
}

// ── Полный экран поверх простого ───────────────────────

interface FullScreen {
  mount(target: HTMLElement, channel: Channel): () => void
}
const fullApi = () => (window as unknown as { bpFullScreen?: FullScreen }).bpFullScreen
let loading = false

function sendMode(): void {
  socket.send(full ? { t: 'mode', mode: 'full' } : { t: 'mode', mode: 'simple', why })
}

function remember(slow: boolean): void {
  try {
    if (slow) localStorage.setItem(SLOW_KEY, String(Date.now() + SLOW_MS))
    else localStorage.removeItem(SLOW_KEY)
  } catch {
    // Память закрыта — в следующий раз попробуем полный вид снова
  }
}
function wasSlow(): boolean {
  try {
    return Number(localStorage.getItem(SLOW_KEY)) > Date.now()
  } catch {
    return false
  }
}

function openFull(): void {
  if (full || loading) return
  if (fullApi()) return mountFull()
  loading = true
  const css = document.createElement('link')
  css.rel = 'stylesheet'
  css.href = __FULL_CSS__
  const script = document.createElement('script')
  script.type = 'module'
  script.src = __FULL_JS__
  const timer = setTimeout(() => finish(), FULL_LOAD_MS)
  const finish = () => {
    clearTimeout(timer)
    if (!loading) return
    loading = false
    if (fullApi() && css.sheet) mountFull()
    else {
      // Файлы не доехали: сеть плохая, а не экран слабый. Слайды уже идут на
      // простом экране, полный попробуем позже
      setTimeout(openFull, RETRY_FULL_MS)
    }
  }
  const step = () => {
    if (fullApi() && css.sheet) finish()
  }
  css.onload = step
  script.onload = step
  script.onerror = finish
  css.onerror = finish
  document.head.appendChild(css)
  document.head.appendChild(script)
}

function mountFull(): void {
  const channel: Channel = {
    onmessage: null,
    post(msg) {
      // Экран поздоровался — отдаём, что сейчас в эфире
      if ((msg as { type?: string }).type === 'hello') setTimeout(render, 0)
    },
  }
  const target = byId('full')
  try {
    target.style.display = 'block'
    const unmount = fullApi()!.mount(target, channel)
    full = channel
    why = undefined
    simple?.destroy()
    simple = null
    sendMode()
    // Полный вид выбрали сами — не спорим, даже если медленно
    if (location.hash === '#full') return
    watchSpeed(() => {
      unmount()
      target.style.display = 'none'
      full = null
      simple = new SimpleView(view)
      why = 'slow'
      remember(true)
      sendMode()
      render()
    })
  } catch {
    target.style.display = 'none'
    full = null
  }
}

/** Оператор просит попробовать ещё раз: другой фон или другой день */
function retryFull(): void {
  if (full || !canRunFull(supports)) return sendMode()
  remember(false)
  openFull()
}

/**
 * Живой фон экрану не по силам — видно по частоте кадров. Тогда возвращаемся к
 * неподвижному: он лучше рывков. Меряем, только пока фон действительно живой,
 * и решаем по двум замерам подряд: один провал — это загрузка.
 */
function watchSpeed(tooSlow: () => void): void {
  const FRAMES = 24
  /** Реже 15 кадров в секунду движение рвётся */
  const LIMIT_MS = 66
  let slowRuns = 0
  let frames = 0
  let startedAt = 0
  const again = (ms: number) => setTimeout(() => requestAnimationFrame(tick), ms)
  const tick = (now: number) => {
    if (!full) return
    const animated = isAnimated(normalizeProjectionSettings(air && air.settings).background)
    if (document.visibilityState === 'hidden' || !animated) {
      frames = slowRuns = 0
      again(1000)
      return
    }
    if (frames === 0) startedAt = now
    if (++frames <= FRAMES) {
      requestAnimationFrame(tick)
      return
    }
    slowRuns = (now - startedAt) / FRAMES > LIMIT_MS ? slowRuns + 1 : 0
    frames = 0
    if (slowRuns >= 2) tooSlow()
    else again(slowRuns ? 1500 : 10_000)
  }
  again(1000)
}

// ── Старт ──────────────────────────────────────────────

const supports = (property: string, value: string) =>
  typeof CSS !== 'undefined' && Boolean(CSS.supports) && CSS.supports(property, value)

setPanel('text', 'Подключаемся…')
listen()
keepAwake()
connect(false)
const choice = chooseMode(location.hash, supports, wasSlow())
if (choice.mode === 'full') openFull()
else why = choice.why
;(window as unknown as { bpBooted?: boolean }).bpBooted = true
