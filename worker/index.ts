/**
 * Worker сайта. Обслуживает только /api/* — связь телефона с экраном;
 * лендинг и приложение по-прежнему раздаёт Workers Static Assets.
 */
import {
  API_PREFIX,
  HEALTH_PATH,
  SHORT_PATH,
  PROTOCOL,
  isRoomId,
  parseCredentials,
} from '../v3/src/lib/remote/protocol'
import { isShort } from '../v3/src/lib/remote/lobby-core'
import { LOBBY_NAME, type Lobby } from './lobby'
import type { Room } from './room'

export { Lobby } from './lobby'
export { Room } from './room'

export interface Env {
  ROOMS: DurableObjectNamespace<Room>
  LOBBY: DurableObjectNamespace<Lobby>
  ASSETS: Fetcher
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

function roomFrom(pathname: string): string | null {
  const id = pathname.startsWith(`${API_PREFIX}room/`)
    ? pathname.slice(`${API_PREFIX}room/`.length)
    : ''
  return isRoomId(id) ? id : null
}

/** Адрес гостя храним только отпечатком: он нужен лишь для счёта попыток */
async function fingerprint(request: Request): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'local'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`bp:${ip}`))
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Чужой сайт не должен тратить наш дневной лимит из браузеров своих гостей */
function foreign(request: Request, host: string): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return false
  try {
    return new URL(origin).host !== host
  } catch {
    return true
  }
}

async function resolveShort(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'post expected' }, 405)
  const short = (await request.text()).slice(0, 16)
  if (!isShort(short)) return json({ error: 'wrong' }, 404)
  const found = await env.LOBBY.getByName(LOBBY_NAME).resolve(short, await fingerprint(request))
  if (found.status === 'ok') return json({ room: found.room, code: found.code })
  return found.status === 'limited' ? json({ error: 'limited' }, 423) : json({ error: 'wrong' }, 404)
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    // Сюда попадает только то, чего нет среди файлов: отвечает та же 404
    if (!url.pathname.startsWith(API_PREFIX)) return env.ASSETS.fetch(request)
    if (url.pathname === HEALTH_PATH) return json({ ok: true })
    if (foreign(request, url.host)) return json({ error: 'origin' }, 403)
    if (url.pathname === SHORT_PATH) return resolveShort(request, env)

    const room = roomFrom(url.pathname)
    if (!room) return json({ error: 'not found' }, 404)
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return json({ error: 'websocket expected' }, 426)
    }
    if (!parseCredentials(request.headers.get('sec-websocket-protocol'))) {
      return json({ error: `${PROTOCOL} expected` }, 400)
    }
    return env.ROOMS.getByName(room).fetch(request)
  },
} satisfies ExportedHandler<Env>
