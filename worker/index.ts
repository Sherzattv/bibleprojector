/**
 * Worker сайта. Обслуживает только /api/* — связь телефона с экраном;
 * лендинг и приложение по-прежнему раздаёт Workers Static Assets.
 */
import {
  API_PREFIX,
  HEALTH_PATH,
  PROTOCOL,
  isRoomId,
  parseCredentials,
} from '../v3/src/lib/remote/protocol'
import type { Room } from './room'

export { Room } from './room'

export interface Env {
  ROOMS: DurableObjectNamespace<Room>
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

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    // Сюда попадает только то, чего нет среди файлов: отвечает та же 404
    if (!url.pathname.startsWith(API_PREFIX)) return env.ASSETS.fetch(request)
    if (url.pathname === HEALTH_PATH) return json({ ok: true })

    const room = roomFrom(url.pathname)
    if (!room) return json({ error: 'not found' }, 404)
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return json({ error: 'websocket expected' }, 426)
    }
    // Чужой сайт не должен тратить наш дневной лимит из браузеров своих гостей
    const origin = request.headers.get('origin')
    if (origin && new URL(origin).host !== url.host) return json({ error: 'origin' }, 403)
    if (!parseCredentials(request.headers.get('sec-websocket-protocol'))) {
      return json({ error: `${PROTOCOL} expected` }, 400)
    }
    return env.ROOMS.getByName(room).fetch(request)
  },
} satisfies ExportedHandler<Env>
