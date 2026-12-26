/**
 * Время отсчёта: общее для пульта, экрана и простого экрана телевизора.
 * Чистый модуль — покрыт tests/projection/service-screen.test.ts.
 */

/** 04:59; остаток округляется вверх — «00:00» только когда время вышло */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Остаток отсчёта на момент now */
export function countdownLeft(c: { endsAt: number | null; leftMs: number }, now: number): number {
  return c.endsAt === null ? Math.max(0, c.leftMs) : Math.max(0, c.endsAt - now)
}
