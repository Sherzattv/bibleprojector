/**
 * Комната как Durable Object: один экран и его телефоны. Все решения — в
 * RoomCore, здесь только сокеты, хранилище и срок жизни.
 *
 * WebSocket Hibernation: между сообщениями комната спит и не тратит дневной
 * лимит, соединения при этом остаются. Поэтому в полях объекта нет ничего,
 * чего нельзя восстановить из хранилища и из самих сокетов.
 */
import { DurableObject } from 'cloudflare:workers'
import {
  MAX_MESSAGE,
  PING,
  PONG,
  PROTOCOL,
  deviceName,
  parseCredentials,
} from '../v3/src/lib/remote/protocol'
import { ROOM_TTL_MS, RoomCore, type Peer, type PeerInfo } from '../v3/src/lib/remote/room-core'
import type { Env } from './index'
import { LOBBY_NAME } from './lobby'

/** Срок двигаем не чаще раза в час: каждая запись считается в лимит */
const TTL_STEP_MS = 3600_000

export class Room extends DurableObject<Env> {
  private core: RoomCore

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
    const { kv } = ctx.storage
    this.core = new RoomCore(
      {
        get: (key) => kv.get(key),
        put: (key, value) => kv.put(key, value),
        clear: () => {
          void ctx.storage.deleteAlarm()
          void ctx.storage.deleteAll()
        },
      },
      () =>
        ctx
          .getWebSockets()
          .filter((ws) => ws.readyState === WebSocket.OPEN)
          .map((ws) => this.peer(ws)),
      undefined,
      (code, ms) => ctx.waitUntil(this.issueShort(code, ms)),
    )
  }

  /** Цифры к коду. Не вышло — остаётся QR: он от них не зависит */
  private async issueShort(code: string, ms?: number): Promise<void> {
    const room = this.ctx.storage.kv.get<string>('name')
    if (!room) return
    try {
      const { short, until } = await this.env.LOBBY.getByName(LOBBY_NAME).issue(room, code, ms)
      this.core.short(code, short, until)
    } catch (e) {
      console.error('Короткий код не выдан', e)
    }
  }

  /** Обёртки пересоздаются на каждый вызов, а сравнивать надо соединения */
  private wrapped = new WeakMap<WebSocket, Peer>()
  private peer(ws: WebSocket): Peer {
    let peer = this.wrapped.get(ws)
    if (!peer) {
      const openedAt = Date.now()
      peer = {
        get info() {
          return (ws.deserializeAttachment() as PeerInfo | null) ?? null
        },
        setInfo: (info) => ws.serializeAttachment(info),
        send: (data) => {
          try {
            ws.send(data)
          } catch {
            // Соединение закрывается прямо сейчас — уборка будет в webSocketClose
          }
        },
        close: (code, reason) => {
          try {
            ws.close(code, reason)
          } catch {
            // Уже закрыто
          }
        },
        lastSeen: () => this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? openedAt,
      }
      this.wrapped.set(ws, peer)
    }
    return peer
  }

  async fetch(request: Request): Promise<Response> {
    const who = parseCredentials(request.headers.get('sec-websocket-protocol'))
    if (!who) return new Response(null, { status: 400 })
    const pair = new WebSocketPair()
    const [client, server] = [pair[0], pair[1]]
    this.ctx.acceptWebSocket(server)
    // Своё имя комната узнаёт только из адреса; в пустую комнату не пишем
    const name = new URL(request.url).pathname.split('/').pop()!
    if (who.role === 'screen' || who.role === 'host') this.ctx.storage.kv.put('name', name)
    this.core.connect(this.peer(server), who, deviceName(request.headers.get('user-agent')))
    await this.prolong()
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'sec-websocket-protocol': PROTOCOL },
    })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) {
      ws.close(1009, 'too big')
      return
    }
    this.core.message(this.peer(ws), message)
    await this.prolong()
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    const { info } = this.peer(ws)
    try {
      // 1005/1006 приходят от браузера, но отправлять их нельзя
      ws.close(code === 1005 || code === 1006 ? 1000 : code)
    } catch {
      // Уже закрыто
    }
    this.core.disconnected(info)
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.core.disconnected(this.peer(ws).info)
  }

  async alarm(): Promise<void> {
    this.core.expire()
  }

  private async prolong(): Promise<void> {
    if (!this.core.exists) return
    const until = Date.now() + ROOM_TTL_MS
    const alarm = await this.ctx.storage.getAlarm()
    if (alarm === null || until - alarm > TTL_STEP_MS) await this.ctx.storage.setAlarm(until)
  }
}
