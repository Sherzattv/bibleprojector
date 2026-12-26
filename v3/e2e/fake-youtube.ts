import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { BrowserContext } from '@playwright/test'

/**
 * Подставной YouTube: те же адреса и тот же API, но отвечает локальный ролик.
 * Плеер живёт в настоящем чужом iframe и играет настоящее видео со звуком,
 * поэтому запреты браузера на автозапуск в тестах — не выдуманные.
 *
 * Чем он НЕ является: проверкой настоящего YouTube. Реклама, вход, Premium и
 * вид самого плеера проверяются руками — список в README.
 */
export const VIDEO = {
  ok: 'okvideo0001',
  second: 'okvideo0002',
  ad: 'withad00001',
  removed: 'removed0100',
  /** Настоящий YouTube и на удалённый ролик отвечает 150, а справочная — 400 */
  gone150: 'gone0000150',
  noEmbed101: 'noembed0101',
  noEmbed150: 'noembed0150',
  noReferer: 'noreferr153',
} as const

export const TITLES: Record<string, string> = {
  [VIDEO.ok]: 'Свидетельство Анны',
  [VIDEO.second]: 'Минусовка для хора',
  [VIDEO.ad]: 'Ролик с рекламой',
}

export const link = (id: string, start = 0) => `https://youtu.be/${id}${start ? `?t=${start}` : ''}`

const clip = readFileSync(fileURLToPath(new URL('./fixtures/clip.webm', import.meta.url)))

/** Скрипт youtube.com/iframe_api: разговаривает со своим iframe сообщениями */
const API = `
window.YT = { Player: class {
  constructor(frame, { events }) {
    this.frame = frame; this.info = { time: 0, duration: 0, title: '' }
    this.onMessage = (e) => {
      if (e.source !== frame.contentWindow || !e.data || !e.data.fake) return
      const { event, data, info } = e.data
      if (info) this.info = info
      if (event) events[event]?.({ target: this, data })
    }
    window.addEventListener('message', this.onMessage)
    this.timer = setInterval(() => this.send('listening'), 100)
  }
  send(cmd, ...args) { this.frame.contentWindow?.postMessage({ cmd, args }, '*') }
  playVideo() { this.send('play') }
  pauseVideo() { this.send('pause') }
  seekTo(to) { this.info.time = to; this.send('seek', to) }
  cueVideoById({ videoId, startSeconds }) { this.info = { time: startSeconds, duration: 0, title: '' }; this.send('cue', videoId, startSeconds) }
  setVolume(v) { this.send('volume', v) }
  mute() { this.send('mute', true) }
  unMute() { this.send('mute', false) }
  getCurrentTime() { return this.info.time }
  getDuration() { return this.info.duration }
  getVideoData() { return { title: this.info.title } }
  destroy() { clearInterval(this.timer); window.removeEventListener('message', this.onMessage); this.frame.remove() }
} }
setTimeout(() => window.onYouTubeIframeAPIReady?.(), 0)
`

/** Страница плеера. Как у настоящего, без показа на ней название канала */
const EMBED = `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;height:100%;background:#000;color:#fff;font:16px sans-serif;overflow:hidden}
video{width:100%;height:100%}#title{position:fixed;top:0;left:0;right:0;padding:12px;background:#000a}
#ad{position:fixed;inset:0;background:#653;display:none;place-items:center}#skip{font-size:18px;padding:10px}</style>
<video id="v" src="/fake/clip.webm" playsinline></video><div id="title"></div>
<div id="ad"><button id="skip">Пропустить</button></div>
<script>
const TITLES = ${JSON.stringify(TITLES)}
const REFERER = '__REFERER__'
const q = new URLSearchParams(location.search)
let id = location.pathname.split('/').pop(), start = Number(q.get('start') || 0), linked = false, started = false, wantSeek = start
const say = (m) => parent.postMessage({ fake: true, info: info(), ...m }, '*')
const info = () => ({ time: started ? v.currentTime : start, duration: started ? v.duration || 0 : 0, title: TITLES[id] || '' })
const state = (data) => say({ event: 'onStateChange', data })
const bar = () => { title.textContent = 'Канал YouTube · ' + (TITLES[id] || id); title.hidden = !v.paused }
const failure = () => ({ removed0100: 100, gone0000150: 150, noembed0101: 101, noembed0150: 150, noreferr153: 153 })[id] || (REFERER ? 0 : 153)
const begin = () => { started = true; v.play().then(bar, () => { started = false; say({ event: 'onAutoplayBlocked' }) }) }
const commands = {
  listening() { if (linked) return; linked = true; say({ event: 'onReady' }); if (failure()) say({ event: 'onError', data: failure() }) },
  play() {
    if (failure()) return say({ event: 'onError', data: failure() })
    if (id === 'withad00001' && !started && ad.style.display !== 'grid') { state(-1); ad.style.display = 'grid'; return }
    if (ad.style.display !== 'grid') begin()
  },
  pause() { v.pause() },
  seek(to) { v.currentTime = to },
  cue(next, at) { id = next; start = at; started = false; v.pause(); v.currentTime = at; bar(); if (failure()) say({ event: 'onError', data: failure() }); else setTimeout(() => state(5), 30) },
  volume(x) { v.volume = x / 100 },
  mute(on) { v.muted = on },
}
skip.onclick = () => { ad.style.display = 'none'; begin() }
v.onclick = () => v.paused ? commands.play() : v.pause()
v.onloadedmetadata = () => { if (wantSeek) v.currentTime = wantSeek }
v.onplaying = () => { bar(); state(1) }
v.onpause = () => { bar(); if (started && !v.ended) state(2) }
v.onwaiting = () => state(3)
v.onended = () => { bar(); state(0) }
setInterval(() => linked && say({}), 100)
addEventListener('message', (e) => commands[e.data.cmd]?.(...(e.data.args || [])))
bar()
</script>`

export interface FakeYouTube {
  /** Сколько раз загружали скрипт YouTube */
  apiLoads: number
  /** Адреса открытых плееров */
  embeds: URL[]
  /** YouTube недоступен: закрыт в сети или нет интернета */
  down: boolean
  /** Вырезать Referer, как это делают некоторые расширения */
  stripReferer: boolean
  /** Скрипт YouTube едет по сети столько миллисекунд: настоящий мгновенным не бывает */
  delay: number
}

export async function fakeYouTube(context: BrowserContext): Promise<FakeYouTube> {
  const fake: FakeYouTube = { apiLoads: 0, embeds: [], down: false, stripReferer: false, delay: 0 }
  await context.route(/^https:\/\/i\.ytimg\.com\//, (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#e7a35c"/><path d="M0 130 80 60l60 60 70-70 110 90v40H0z" fill="#6b3a4a"/></svg>',
    }),
  )
  await context.route(/^https:\/\/www\.youtube\.com\//, async (route) => {
    const url = new URL(route.request().url())
    if (fake.down) return route.abort('internetdisconnected')
    if (url.pathname === '/iframe_api') {
      fake.apiLoads++
      if (fake.delay) await new Promise((r) => setTimeout(r, fake.delay))
      return route.fulfill({ contentType: 'text/javascript', body: API })
    }
    if (url.pathname === '/fake/clip.webm') {
      // Перемотке нужны куски файла — отвечаем на Range, как настоящий сервер
      const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? '')
      const from = range ? Number(range[1]) : 0
      const to = range?.[2] ? Number(range[2]) : clip.length - 1
      return route.fulfill({
        status: range ? 206 : 200,
        contentType: 'video/webm',
        headers: {
          'accept-ranges': 'bytes',
          ...(range ? { 'content-range': `bytes ${from}-${to}/${clip.length}` } : {}),
        },
        body: clip.subarray(from, to + 1),
      })
    }
    if (url.pathname === '/oembed') {
      const id = new URL(url.searchParams.get('url')!).searchParams.get('v')!
      const cors = { 'access-control-allow-origin': '*' }
      const status = id === VIDEO.removed ? 404 : id === VIDEO.gone150 ? 400 : 200
      return route.fulfill({
        status,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify({ title: TITLES[id] ?? 'Без названия', author_name: 'Канал' }),
      })
    }
    if (url.pathname.startsWith('/embed/')) {
      fake.embeds.push(url)
      const referer = fake.stripReferer ? '' : ((await route.request().headerValue('referer')) ?? '')
      return route.fulfill({
        contentType: 'text/html',
        body: EMBED.replace('__REFERER__', referer),
      })
    }
    return route.abort()
  })
  return fake
}
