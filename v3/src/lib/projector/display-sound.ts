/**
 * Разрешит ли браузер экрану проектора звук. Chrome пускает звук в окно, где
 * уже нажимали, — и в окно, которое пульт открыл по нажатию оператора: это
 * право переходит к нему само (проверено на локальном видео в iframe). Но
 * после F5 на самом экране право пропадает до первого нажатия в этом окне.
 *
 * Узнать об этом заранее можно только пробой: AudioContext подчиняется той
 * же политике, что и видео, и запускается лишь там, где звук разрешён.
 */

const PROBE_MS = 150

export async function probeSound(): Promise<boolean> {
  if (typeof AudioContext !== 'function') return true
  try {
    const context = new AudioContext()
    if (context.state !== 'running') await new Promise((r) => setTimeout(r, PROBE_MS))
    const allowed = context.state === 'running'
    void context.close()
    return allowed
  } catch {
    // Звуковой карты нет или браузер не ответил — не пугаем зря, правду
    // скажет сам плеер
    return true
  }
}

/** Следить за правом на звук: проба на старте и после нажатия в окне. Возвращает отмену */
export function watchSound(onChange: (allowed: boolean) => void): () => void {
  let gone = false
  let allowed: boolean | null = null
  const check = () =>
    void probeSound().then((now) => {
      if (gone || now === allowed) return
      allowed = now
      onChange(now)
    })
  const onGesture = () => {
    if (allowed !== true) check()
  }
  check()
  window.addEventListener('pointerup', onGesture, true)
  window.addEventListener('keydown', onGesture, true)
  return () => {
    gone = true
    window.removeEventListener('pointerup', onGesture, true)
    window.removeEventListener('keydown', onGesture, true)
  }
}
