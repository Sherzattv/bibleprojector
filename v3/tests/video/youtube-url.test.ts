import { describe, expect, it } from 'vitest'
import { formatTime, parseTime, parseYouTubeLink } from '../../src/lib/video/youtube-url'

const ID = 'M7lc1UVf-VE'
const video = (start = 0) => ({ kind: 'video', videoId: ID, start })

describe('parseYouTubeLink: ролики', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, 0],
    [`http://youtube.com/watch?v=${ID}`, 0],
    [`youtube.com/watch?v=${ID}`, 0],
    [`https://m.youtube.com/watch?v=${ID}&feature=share`, 0],
    [`https://music.youtube.com/watch?v=${ID}&list=RDAMVM`, 0],
    [`https://www.youtube.com/watch?list=PLabc&index=3&v=${ID}`, 0],
    [`https://youtu.be/${ID}`, 0],
    [`youtu.be/${ID}?si=AbCdEfGh123`, 0],
    [`https://www.youtube.com/shorts/${ID}`, 0],
    [`https://youtube.com/shorts/${ID}?feature=share`, 0],
    [`https://www.youtube.com/live/${ID}?si=x`, 0],
    [`https://www.youtube.com/embed/${ID}`, 0],
    [`https://www.youtube-nocookie.com/embed/${ID}?rel=0`, 0],
    [`  https://youtu.be/${ID}  `, 0],
    [`Смотри: https://youtu.be/${ID}.`, 0],
    [`<iframe src="https://www.youtube.com/embed/${ID}?start=15&amp;rel=0"></iframe>`, 15],
  ])('%s', (link, start) => {
    expect(parseYouTubeLink(link)).toEqual(video(start))
  })

  it.each([
    [`https://youtu.be/${ID}?t=90`, 90],
    [`https://youtu.be/${ID}?t=90s`, 90],
    [`https://youtu.be/${ID}?si=abc&t=75`, 75],
    [`https://www.youtube.com/watch?v=${ID}&t=1m30s`, 90],
    [`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`, 3723],
    [`https://www.youtube.com/watch?v=${ID}#t=45`, 45],
    [`https://www.youtube.com/embed/${ID}?start=30`, 30],
    [`https://www.youtube.com/watch?v=${ID}&t=мусор`, 0],
    [`https://www.youtube.com/watch?v=${ID}&t=999999999`, 86400],
  ])('время начала: %s', (link, start) => {
    expect(parseYouTubeLink(link)).toEqual(video(start))
  })
})

describe('parseYouTubeLink: не ролики', () => {
  it.each([
    ['https://www.youtube.com/playlist?list=PLabc', /плейлист/],
    ['https://www.youtube.com/watch?list=PLabc', /плейлист/],
    ['https://www.youtube.com/@church', /канал/],
    ['https://www.youtube.com/channel/UCabc', /канал/],
    ['https://www.youtube.com/clip/Ugkxabc', /клип/],
    ['https://www.youtube.com/watch?v=short', /нет ролика/],
    ['https://www.youtube.com', /нет ролика/],
    ['youtu.be', /нет ролика/],
  ])('%s — объясняем', (link, reason) => {
    const result = parseYouTubeLink(link)
    expect(result?.kind).toBe('unsupported')
    expect(result?.kind === 'unsupported' && result.reason).toMatch(reason)
  })

  it.each(['', 'ин 3 16', 'благодать', '579', ID, 'https://vimeo.com/123', 'https://notyoutube.com/watch?v=M7lc1UVf-VE'])(
    '«%s» — обычный запрос',
    (text) => {
      expect(parseYouTubeLink(text)).toBeNull()
    },
  )
})

describe('время', () => {
  it('читает то, что вводит оператор', () => {
    expect(parseTime('1:30')).toBe(90)
    expect(parseTime('1:02:03')).toBe(3723)
    expect(parseTime('45')).toBe(45)
    expect(parseTime('2m')).toBe(120)
    expect(parseTime('abc')).toBeNull()
    expect(parseTime('')).toBeNull()
  })
  it('пишет коротко', () => {
    expect(formatTime(5)).toBe('0:05')
    expect(formatTime(245.9)).toBe('4:05')
    expect(formatTime(3723)).toBe('1:02:03')
    expect(formatTime(NaN)).toBe('0:00')
  })
})
