import { describe, expect, it } from 'vitest'
import { withoutVideo } from '../../src/tv/no-video'

describe('экран /tv/ и ролик YouTube', () => {
  it('вместо чёрного экрана — причина', () => {
    expect(withoutVideo({ kind: 'video', videoId: 'M7lc1UVf-VE', title: 'Ролик' })).toEqual({
      kind: 'note',
      title: 'Ролик YouTube',
      text: '«Ролик»\nНа этом экране ролики не показываются',
    })
    expect(withoutVideo({ kind: 'video', videoId: 'M7lc1UVf-VE' })).toMatchObject({ kind: 'note' })
  })
  it('остальное проходит как есть', () => {
    const slide = { kind: 'slide', text: 'а', reference: 'б' }
    expect(withoutVideo(slide)).toBe(slide)
    expect(withoutVideo(null)).toBeNull()
  })
})
