/** Короткие коды всех экранов — один Durable Object. Правила — в LobbyCore */
import { DurableObject } from 'cloudflare:workers'
import { LobbyCore, TRY_WINDOW_MS, type Resolved } from '../v3/src/lib/remote/lobby-core'
import type { Env } from './index'

export const LOBBY_NAME = 'lobby'

export class Lobby extends DurableObject<Env> {
  private core: LobbyCore

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const { kv } = ctx.storage
    this.core = new LobbyCore({
      get: (key) => kv.get(key),
      put: (key, value) => kv.put(key, value),
      clear: () => void ctx.storage.deleteAll(),
    })
  }

  async issue(room: string, code: string, ms?: number): Promise<{ short: string; until: number }> {
    const issued = this.core.issue(room, code, ms)
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(issued.until + TRY_WINDOW_MS)
    }
    return issued
  }

  async resolve(short: string, address: string): Promise<Resolved> {
    return this.core.resolve(short, address)
  }

  async alarm(): Promise<void> {
    const next = this.core.sweep()
    if (next !== null) await this.ctx.storage.setAlarm(next + TRY_WINDOW_MS)
  }
}
