import { expect, test, type Page } from '@playwright/test'
import { mainButton, openPhone, openScreen, ready, scan, tab } from './helpers'

/**
 * Скорость: касание, вкладка, открытие, поиск — до 100 мс на среднем Android.
 * Процессор замедлен в 4 раза (так средний телефон изображает и Lighthouse).
 * Считаем от события ввода до кадра, где виден результат, а не до обработчика.
 * Замедление касается страницы; воркер поиска CDP не тормозит, его доля
 * измерена отдельно и описана в docs/PHONE-REMOTE.md.
 */
const CPU = 4
const LIMIT_MS = 100
const REPEATS = 7

test.setTimeout(120_000)
// Соседние тесты отнимают процессор и портят цифры
test.describe.configure({ mode: 'default' })

/** Ждать в странице, пока выполнится условие, и вернуть время от события до кадра */
async function timed(
  page: Page,
  event: 'click' | 'input',
  condition: string,
  act: () => Promise<unknown>,
): Promise<number> {
  await page.evaluate(
    ([name, source]) => {
      const done = new Function(`return (${source})`) as () => unknown
      const w = window as unknown as { __timed: Promise<number> }
      w.__timed = new Promise((resolve) => {
        let from = 0
        const check = () => {
          if (!from || !done()) return
          observer.disconnect()
          // Кадр с результатом нарисован, когда начался следующий такт после него
          requestAnimationFrame(() => {
            const port = new MessageChannel()
            port.port1.onmessage = () => resolve(performance.now() - from)
            port.port2.postMessage(0)
          })
        }
        const observer = new MutationObserver(check)
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
        addEventListener(name, (e) => { from = e.timeStamp; queueMicrotask(check) }, { capture: true, once: true })
      })
    },
    [event, condition] as const,
  )
  await act()
  return page.evaluate(() => (window as unknown as { __timed: Promise<number> }).__timed)
}

interface Row {
  name: string
  times: number[]
}
const median = (t: number[]) => [...t].sort((a, b) => a - b)[Math.floor(t.length / 2)]

function report(rows: Row[]) {
  const text = rows
    .map(({ name, times }) => `${name.padEnd(44)} ${median(times).toFixed(0).padStart(4)} мс, худшее ${Math.max(...times).toFixed(0)}`)
    .join('\n')
  console.log(`\n${text}\n`)
  test.info().annotations.push({ type: 'скорость', description: text })
}

test('на телефоне всё отвечает быстрее 100 мс', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page } = await openPhone(browser, await scan(screen), { fullSearch: true })
  await ready(page)
  await tab(page, 'Поиск')
  await expect(page.getByText('Поиск по словам ещё загружается')).toBeHidden({ timeout: 60_000 })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })

  const rows: Row[] = []
  const measure = async (name: string, once: (i: number) => Promise<number>) => {
    const times: number[] = []
    for (let i = 0; i < REPEATS; i++) times.push(await once(i))
    rows.push({ name, times })
  }
  const input = page.getByLabel('Стих, песня или текст')
  const list = `document.querySelector('[aria-label="Результаты поиска"]')?.textContent ?? ''`
  const title = `document.querySelector('h1')?.textContent ?? ''`

  // ── Поиск: по букве, как печатает человек ──
  const words = ['благодат', 'великий бо', 'иисус тебя люби', 'возлюбил бог ми', 'солнце дарит вечны', 'славьте господ', 'тихая ноч']
  const last = ['ь', 'г', 'т', 'р', 'й', 'а', 'ь']
  await measure('Поиск: буква → новая выдача', async (i) => {
    await input.fill('')
    await input.pressSequentially(words[i].slice(0, 3))
    await input.fill(words[i])
    await page.waitForTimeout(400)
    await page.evaluate(`window.__was = ${list}`)
    // Последняя буква может не изменить выдачу — тогда ждём её обновления
    return timed(page, 'input', `document.querySelector('[data-answer]')?.dataset.answer === ${JSON.stringify(words[i] + last[i])}`, () =>
      page.keyboard.insertText(last[i]),
    )
  })
  await measure('Поиск: ссылка → строка стиха', async (i) => {
    await input.fill('пс 2')
    await page.waitForTimeout(100)
    return timed(page, 'input', `(${list}).includes('2${i + 1}:1')`, () => page.keyboard.insertText(String(i + 1)))
  })

  // ── Открыть ──
  const songs = ['1449', '3591', '5362', '3968', '4435', '1912', '3696']
  await measure('Открыть песню из поиска', async (i) => {
    await tab(page, 'Поиск')
    await input.fill(songs[i])
    const row = page.getByRole('list', { name: 'Результаты поиска' }).getByRole('button').first()
    await expect(row).toContainText(`№ ${songs[i]}`)
    const name = (await row.locator('span').first().textContent())!
    return timed(page, 'click', `(${title}) === ${JSON.stringify(name)} && document.querySelector('[data-slide]')`, () => row.tap())
  })
  const books: Array<[string, number]> = [['От Матфея', 5], ['От Марка', 4], ['От Луки', 2], ['Деяния', 2], ['Римлянам', 8], ['Галатам', 5], ['Откровение', 3]]
  await measure('Открыть главу (книги в телефоне ещё нет)', async (i) => {
    await tab(page, 'Библия')
    const back = page.getByRole('button', { name: /выберите (главу|стих)/ })
    while (await back.isVisible()) await back.tap()
    const [book, chapter] = books[i]
    await page.getByRole('button', { name: book, exact: true }).tap()
    await page.getByRole('button', { name: `Глава ${chapter}`, exact: true }).tap()
    return timed(page, 'click', `(${title}).endsWith(' ${chapter}') && document.querySelector('[data-slide]')`, () =>
      page.getByRole('button', { name: 'Стих 3', exact: true }).tap(),
    )
  })

  // ── Показать ──
  const live = (i: number) => `document.querySelector('[data-slide="${i}"]')?.ariaCurrent === 'true'`
  await mainButton(page).tap()
  await measure('Касание «Дальше» → слайд помечен', (i) =>
    timed(page, 'click', live(i + 3), () => mainButton(page).tap()),
  )
  await measure('Касание слайда', (i) =>
    timed(page, 'click', live(i + 2), () => page.locator(`[data-slide="${i + 2}"]`).tap()),
  )
  await measure('Чёрный экран', (i) =>
    timed(page, 'click', `(document.querySelector('[data-testid="main-action"]').textContent.includes('Вернуть')) === ${i % 2 === 0}`, () =>
      page.getByRole('button', { name: 'Чёрный', exact: true }).tap(),
    ),
  )
  await page.getByRole('button', { name: 'Чёрный', exact: true }).tap()

  // ── Вкладки и листы ──
  const sections = { Песни: `document.querySelectorAll('main .scroll > button').length > 50`, Библия: `document.querySelector('[aria-label="Завет"], [aria-label^="Глава"]')`, Порядок: `document.querySelector('[aria-label="Порядок служения"]')`, Поиск: `document.querySelector('[aria-label="Результаты поиска"]')`, Слайды: `document.querySelector('[data-slide]')` }
  for (const [name, seen] of Object.entries(sections)) {
    await measure(`Вкладка «${name}»`, async () => {
      await tab(page, name === 'Слайды' ? 'Поиск' : 'Слайды')
      return timed(page, 'click', seen, () => tab(page, name))
    })
  }
  await tab(page, 'Слайды')
  await measure('Лист «Вид»', async () => {
    const time = await timed(page, 'click', `document.querySelector('[role="dialog"]')`, () =>
      page.getByRole('button', { name: 'Вид', exact: true }).tap(),
    )
    await page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).tap()
    return time
  })

  report(rows)
  for (const { name, times } of rows) expect.soft(median(times), name).toBeLessThanOrEqual(LIMIT_MS)
})

test('от касания до смены на экране: наша доля — до 100 мс', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page } = await openPhone(browser, await scan(screen))
  await ready(page)
  await tab(page, 'Библия')
  await page.getByRole('button', { name: 'От Иоанна', exact: true }).tap()
  await page.getByRole('button', { name: 'Глава 3', exact: true }).tap()
  await page.getByRole('button', { name: 'Стих 1', exact: true }).tap()
  await mainButton(page).tap()
  await expect(screen.locator('#view')).toContainText('3:1')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })

  // Обе страницы на одной машине: часы общие, сеть между ними — почти ноль.
  // Получается доля телефона, комнаты и экрана без дороги до сервера
  await screen.evaluate(() => {
    const w = window as unknown as { __shown: number[] }
    w.__shown = []
    new MutationObserver((list) => {
      if (list.some((m) => m.addedNodes.length)) w.__shown.push(Date.now())
    }).observe(document.querySelector('.sv-stage')!, { childList: true })
  })
  await page.evaluate(() => {
    const w = window as unknown as { __tapped: number[] }
    w.__tapped = []
    addEventListener('click', (e) => w.__tapped.push(performance.timeOrigin + e.timeStamp), true)
  })
  for (let i = 0; i < 12; i++) {
    await mainButton(page).tap()
    await page.waitForTimeout(250)
  }
  const tapped = await page.evaluate(() => (window as unknown as { __tapped: number[] }).__tapped)
  const shown = await screen.evaluate(() => (window as unknown as { __shown: number[] }).__shown)
  expect(shown).toHaveLength(tapped.length)
  const times = shown.map((t, i) => t - tapped[i])
  report([{ name: 'Касание → слайд начал меняться на экране', times }])
  expect(median(times)).toBeLessThanOrEqual(LIMIT_MS)
})
