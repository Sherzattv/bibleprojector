/**
 * Отсчёт едет на экран моментом окончания. На одном компьютере часы общие, а
 * у телефона и телевизора они расходятся — иногда на часы. Поэтому по сети
 * время едет по часам сервера: пульт переводит своё в серверное, экран —
 * серверное в своё. Покрыто tests/remote/clock.test.ts.
 */

/** На сколько часы сервера впереди наших */
export function clockOffset(serverNow: unknown, now: number = Date.now()): number {
  return typeof serverNow === 'number' && Number.isFinite(serverNow) ? serverNow - now : 0
}

/** Сдвинуть момент окончания отсчёта; остальное содержимое не трогаем */
export function shiftClock<T>(content: T, ms: number): T {
  if (!content || typeof content !== 'object') return content
  const { endsAt } = content as { endsAt?: unknown }
  return typeof endsAt === 'number' ? { ...content, endsAt: endsAt + ms } : content
}
