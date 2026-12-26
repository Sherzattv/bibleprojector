/**
 * Хранилище и сеть для кэша данных (cache.ts) в браузере. Отдельно от
 * DataStore: этим же пользуется поисковый воркер телефона.
 */
import type { FetchText, KVStore } from './cache'

/**
 * KV поверх Cache Storage (переживает перезапуски — офлайн-старт);
 * вне браузера / без caches — эфемерная Map (тесты, file://).
 */
export function createKV(): KVStore {
  if (typeof caches === 'undefined') {
    const mem = new Map<string, string>()
    return {
      get: async (k) => mem.get(k) ?? null,
      set: async (k, v) => {
        mem.set(k, v)
      },
      delete: async (k) => {
        mem.delete(k)
      },
    }
  }
  const CACHE_NAME = 'bp3-data-v1'
  const keyUrl = (k: string) => `/__bp3-data/${encodeURIComponent(k)}`
  // caches.open умеет бросать (SecurityError в приватном окне Firefox,
  // отозванное хранилище): тогда кэша просто нет, данные едут из сети
  const open = async (): Promise<Cache | null> => {
    try {
      return await caches.open(CACHE_NAME)
    } catch {
      return null
    }
  }
  return {
    async get(k) {
      const cache = await open()
      const hit = await cache?.match(keyUrl(k))
      return hit ? hit.text() : null
    },
    async set(k, v) {
      const cache = await open()
      await cache?.put(keyUrl(k), new Response(v))
    },
    async delete(k) {
      const cache = await open()
      await cache?.delete(keyUrl(k))
    },
  }
}

/**
 * Стартовая пара rst+songs — это ~21 МБ JSON (~5.5 МБ сжатыми), на медленном
 * мобильном канале это под минуту. Берём с двойным запасом: подождать долго
 * лучше, чем висеть вечно — без AbortSignal промис зависшего соединения не
 * разрешается никогда, и пользователь смотрит на бесконечный спиннер.
 */
const FETCH_TIMEOUT_MS = 120_000

/**
 * timeoutMs — только ради тестов; приложение использует FETCH_TIMEOUT_MS.
 * priority: 'low' — фоновая загрузка уступает сеть тому, что нажал оператор
 */
export function createFetchText(
  timeoutMs: number = FETCH_TIMEOUT_MS,
  priority?: RequestPriority,
): FetchText {
  return async (url) => {
    // AbortSignal.timeout есть не во всех webview — без него просто без таймаута
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(timeoutMs)
        : undefined
    const r = await fetch(url, priority ? { signal, priority } : { signal })
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${url}`)
    // Отсутствующий путь на Cloudflare отдаётся как 200 + лендинг: HTML нельзя
    // принимать за данные. headers нет у тестовых моков — там проверку пропускаем
    const type = r.headers?.get('content-type') ?? ''
    if (type && !type.includes('json')) {
      throw new Error(`Ожидался JSON, получен «${type}»: ${url}`)
    }
    // Совместимость с тестовыми моками, отдающими только json()
    return typeof r.text === 'function' ? r.text() : JSON.stringify(await r.json())
  }
}
