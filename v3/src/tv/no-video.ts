/**
 * Экран /tv/ роликов YouTube не показывает: управлять ими с телефона нечем, а
 * старые телевизоры плеер не тянут. Телефон говорит об этом до показа и ролик
 * сюда не отправляет; если он всё-таки пришёл (другая версия пульта), в зале
 * должна быть причина, а не молчаливый чёрный экран.
 */
export function withoutVideo(content: unknown): unknown {
  const c = content as { kind?: unknown; title?: unknown } | null
  if (!c || c.kind !== 'video') return content
  const title = typeof c.title === 'string' && c.title ? `«${c.title}»\n` : ''
  return {
    kind: 'note',
    title: 'Ролик YouTube',
    text: `${title}На этом экране ролики не показываются`,
  }
}
