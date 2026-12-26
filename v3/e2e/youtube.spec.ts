import { expect, test, type Page } from '@playwright/test'
import { fakeYouTube, link, VIDEO, type FakeYouTube } from './fake-youtube'

/**
 * Ролики YouTube на подставном плеере: видео на экран зала и музыка в пульте
 * со слайдами песни. Настоящий YouTube эти тесты не проверяют.
 */
// Самое маленькое поддерживаемое окно: здесь плеерам теснее всего
test.use({ viewport: { width: 1280, height: 720 } })
test.setTimeout(60_000)

let yt: FakeYouTube

test.beforeEach(async ({ page, context }) => {
  yt = await fakeYouTube(context)
  await page.goto('/')
  await ready(page)
})

const ready = (page: Page) =>
  expect(page.getByText(/11 ?478 песен/)).toBeVisible({ timeout: 30_000 })
const search = (page: Page) => page.getByPlaceholder('Стих, песня или текст…')
const live = (page: Page) => page.getByRole('region', { name: 'Эфир' })
const preview = (page: Page) => page.getByRole('region', { name: 'Предпросмотр' })
const setlist = (page: Page) => page.getByRole('complementary', { name: 'Порядок служения' })
const bar = (page: Page) => page.getByRole('region', { name: 'Плеер', exact: true })
const checks = (page: Page) => page.getByRole('list', { name: 'Готовность ролика' })
const music = (page: Page) => page.getByRole('region', { name: 'Музыка с YouTube' })
const player = (page: Page) => page.locator('iframe[data-youtube-player]')
/** Видео внутри плеера */
const clip = (page: Page) => player(page).contentFrame().locator('video')
const screenOf = (display: Page) => display.getByRole('main', { name: 'Экран проектора' })

async function openDisplay(page: Page): Promise<Page> {
  const popup = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'Открыть экран' }).first().click()
  const display = await popup
  await expect(page.getByText('Проектор подключён', { exact: true })).toBeVisible({ timeout: 10_000 })
  return display
}

/** Ссылка в главном поле: Enter — видео в превью */
async function pasteLink(page: Page, id: string, start = 0) {
  await search(page).fill(link(id, start))
  await expect(page.getByRole('option', { name: /Видео на экран зала/ })).toBeVisible()
  await page.keyboard.press('Enter')
}

async function openSong(page: Page) {
  await search(page).fill('1000 рук')
  await page.getByRole('option', { name: /1000 рук\s+№ 579/ }).click()
  await expect(preview(page)).toContainText('Слышу пенье цветов')
}

async function openVerse(page: Page) {
  await search(page).fill('ин 3 16')
  await page.getByRole('option', { name: /От Иоанна 3:16\s+RST/ }).click()
}

const add = (page: Page) => setlist(page).getByRole('button', { name: 'Добавить' }).click()
const time = (page: Page) => clip(page).evaluate((v: HTMLVideoElement) => v.currentTime)
const playing = (page: Page) => clip(page).evaluate((v: HTMLVideoElement) => !v.paused && !v.muted)

/** Плеер на весь экран, и ни в одной точке поверх него ничего нет */
async function expectOnlyVideo(display: Page) {
  await expect(player(display)).toBeVisible()
  const covered = await display.evaluate(() => {
    const points: string[] = []
    for (const x of [0.02, 0.25, 0.5, 0.75, 0.98]) {
      for (const y of [0.02, 0.25, 0.5, 0.75, 0.94, 0.98]) {
        const el = document.elementFromPoint(innerWidth * x, innerHeight * y)
        if (!el?.matches('iframe[data-youtube-player]')) points.push(`${x},${y}: ${el?.tagName}`)
      }
    }
    return points
  })
  expect(covered).toEqual([])
}

test('видео: ссылка → проверка → GO → пауза, перемотка, громкость, стоп', async ({ page }) => {
  const display = await openDisplay(page)
  expect(yt.apiLoads).toBe(0)

  await pasteLink(page, VIDEO.ok, 5)
  await expect(page.getByText('Свидетельство Анны').first()).toBeVisible()
  await expect(checks(page)).toContainText('YouTube открыл ролик без ошибок')
  await expect(checks(page)).toContainText('Звук на экране разрешён')
  // До GO зал ролика не видит, хотя экран его уже загрузил
  await expect(player(display)).toBeHidden()

  await page.keyboard.press('Space')
  await expect(bar(page)).toContainText('идёт на экране')
  await expect.poll(() => playing(display)).toBe(true)
  await expectOnlyVideo(display)
  await expect(display.getByRole('button')).toHaveCount(0)
  expect(await time(display)).toBeGreaterThanOrEqual(5)
  await expect(live(page)).toContainText('ролик на экране зала')
  // Второго плеера со звуком в пульте нет
  await expect(player(page)).toHaveCount(0)

  // Space — пауза: плеер ушёл, под ним наш фон
  await page.keyboard.press('Space')
  await expect(bar(page)).toContainText('пауза, зал видит фон')
  await expect(player(display)).toBeHidden()
  const stopped = await time(display)
  await page.keyboard.press('Space')
  await expect.poll(() => playing(display)).toBe(true)
  await expectOnlyVideo(display)
  expect(await time(display)).toBeGreaterThanOrEqual(stopped)
  expect(await time(display)).toBeLessThan(stopped + 3)

  // Стрелки ведут ролик, а не слайды
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => time(display)).toBeLessThan(stopped)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect
    .poll(() => clip(display).evaluate((v: HTMLVideoElement) => v.volume))
    .toBeCloseTo(0.9, 2)
  await bar(page).getByRole('button', { name: 'Без звука' }).click()
  await expect.poll(() => clip(display).evaluate((v: HTMLVideoElement) => v.muted)).toBe(true)

  await bar(page).getByRole('button', { name: 'Стоп' }).click()
  await expect(player(display)).toBeHidden()
  await expect(live(page)).toContainText('пусто')
  await expect(bar(page)).toHaveCount(0)

  // YouTube получает адрес сайта и просьбу убрать всё лишнее
  const screenEmbed = yt.embeds.find((u) => u.searchParams.get('controls') === '0')!
  expect(Object.fromEntries(screenEmbed.searchParams)).toMatchObject({
    enablejsapi: '1',
    fs: '0',
    rel: '0',
    start: '5',
    origin: new URL(page.url()).origin,
  })
})

test('конец ролика: зал сразу видит фон, следующий пункт в одном GO', async ({ page }) => {
  const display = await openDisplay(page)
  await pasteLink(page, VIDEO.ok, 18)
  await expect(page.getByText('Свидетельство Анны').first()).toBeVisible()
  await add(page)
  await openVerse(page)
  await add(page)
  await setlist(page).getByRole('button', { name: /Свидетельство Анны\s+Видео с YouTube/ }).click()

  await page.keyboard.press('Space')
  await expect(bar(page).getByRole('button', { name: /Дальше: От Иоанна 3:16/ })).toBeVisible()
  await expect(player(display)).toBeVisible()
  await expect(bar(page)).toContainText('закончился, зал видит фон', { timeout: 10_000 })
  await expect(player(display)).toBeHidden()
  await expect(preview(page)).toContainText('Ибо так возлюбил Бог мир')

  await page.keyboard.press('Space')
  await expect(screenOf(display)).toContainText('Ибо так возлюбил Бог мир')
  await expect(player(display)).toHaveCount(0)
  await expect(bar(page)).toHaveCount(0)

  await page.getByRole('button', { name: 'История' }).click()
  await expect(
    page.getByRole('complementary', { name: 'Библиотека' }).getByRole('button', { name: /Свидетельство Анны/ }),
  ).toBeVisible()
})

test('ролик идёт, пока готовят следующее; уходит с экрана с их GO', async ({ page }) => {
  const display = await openDisplay(page)
  await pasteLink(page, VIDEO.ok)
  await page.keyboard.press('Space')
  await expect.poll(() => playing(display)).toBe(true)

  await openSong(page)
  await page.waitForTimeout(500)
  expect(await playing(display)).toBe(true)
  await expectOnlyVideo(display)
  // Управление роликом остаётся под рукой и с открытой песней
  await bar(page).getByRole('button', { name: 'Пауза' }).click()
  await expect(player(display)).toBeHidden()
  await bar(page).getByRole('button', { name: 'Продолжить' }).click()
  await expect(player(display)).toBeVisible()

  await page.keyboard.press('Space')
  await expect(screenOf(display)).toContainText('Слышу пенье цветов')
  await expect(player(display)).toHaveCount(0)
})

test('blackout и заставка убирают плеер и возвращают ролик на то же место', async ({ page }) => {
  const display = await openDisplay(page)
  await pasteLink(page, VIDEO.ok, 4)
  await page.keyboard.press('Space')
  await expect.poll(() => playing(display)).toBe(true)

  await page.keyboard.press('b')
  await expect(player(display)).toBeHidden()
  await expect(bar(page)).toContainText('чёрный экран, ролик на паузе')
  await expect.poll(() => playing(display)).toBe(false)
  const stopped = await time(display)
  await page.waitForTimeout(700)
  expect(await time(display)).toBeCloseTo(stopped, 1)
  // Space под чёрным экраном ролик не запускает
  await page.keyboard.press('Space')
  await expect(page.getByText(/Экран чёрный/)).toBeVisible()

  await page.keyboard.press('b')
  await expect.poll(() => playing(display)).toBe(true)
  await expectOnlyVideo(display)
  expect(await time(display)).toBeLessThan(stopped + 3)

  await page.getByRole('button', { name: 'Заставка' }).click()
  await page.getByRole('group', { name: 'Заставка' }).getByRole('button', { name: 'Ожидание' }).click()
  await expect(screenOf(display)).toContainText('Наша церковь')
  await expect(player(display)).toBeHidden()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await expect.poll(() => playing(display)).toBe(true)

  await page.keyboard.press('Escape')
  await expect(player(display)).toBeHidden()
  await expect(live(page)).toContainText('пусто')
})

for (const [name, id, message] of [
  ['100: удалён', VIDEO.removed, /Ролик удалён или закрыт автором/],
  ['150: на самом деле удалён', VIDEO.gone150, /Ролик удалён или закрыт автором/],
  ['101: встраивать нельзя', VIDEO.noEmbed101, /только на самом YouTube/],
  ['150: встраивать нельзя', VIDEO.noEmbed150, /только на самом YouTube/],
] as const) {
  test(`ошибка ${name} — понятна до GO, и GO экран не трогает`, async ({ page }) => {
    const display = await openDisplay(page)
    await openVerse(page)
    await page.keyboard.press('Space')
    await expect(screenOf(display)).toContainText('Ибо так возлюбил Бог мир')

    await pasteLink(page, id)
    await expect(checks(page)).toContainText(message)
    await page.keyboard.press('Space')
    await expect(page.getByRole('status').filter({ hasText: message })).toBeVisible()
    await page.waitForTimeout(500)
    await expect(screenOf(display)).toContainText('Ибо так возлюбил Бог мир')
    await expect(player(display)).toBeHidden()
  })
}

test('ошибка 153: расширение прячет адрес сайта', async ({ page }) => {
  yt.stripReferer = true
  await openDisplay(page)
  await pasteLink(page, VIDEO.ok)
  await expect(checks(page)).toContainText(/ошибка 153.*отключите расширения/)
})

test('адрес сайта доходит до YouTube — и из пульта, и с экрана', async ({ page }) => {
  const display = await openDisplay(page)
  await pasteLink(page, VIDEO.ok)
  await expect(checks(page)).toContainText('YouTube открыл ролик без ошибок')
  await page.keyboard.press('Space')
  // Подставной плеер без Referer ответил бы ошибкой 153, как настоящий
  await expect.poll(() => playing(display)).toBe(true)
})

test('экран перезагрузили: звук ждёт нажатия, потом ролик идёт с того же места', async ({ page }) => {
  const display = await openDisplay(page)
  await pasteLink(page, VIDEO.ok, 6)
  await page.keyboard.press('Space')
  // В окно экрана не заглядываем: для браузера это нажатие, и оно даёт звук
  await expect(bar(page)).toContainText('0:08')

  // Мгновенный плеер успевает запуститься, пока Chrome ещё помнит прежнюю
  // страницу, и звук то есть, то нет. У настоящего на дорогу уходит больше
  yt.delay = 600
  await display.reload()
  await expect(bar(page)).toContainText('браузер не дал включить звук на экране')
  await expect(player(display)).toBeHidden()
  await expect(display.getByRole('button', { name: /Нажмите пробел или щёлкните/ })).toBeVisible()
  await expect(checks(page)).toContainText('Браузер не даёт экрану звук')

  await bar(page).getByRole('button', { name: 'Включить звук' }).click()
  await expect(page.getByText(/нажмите пробел/)).toBeVisible()
  await display.keyboard.press('Space')
  await expect(bar(page)).toContainText('идёт на экране')
  await expect.poll(() => player(display).isVisible()).toBe(true)
  await expectOnlyVideo(display)
  await expect(checks(page)).toContainText('Звук на экране разрешён')
  expect(await time(display)).toBeGreaterThanOrEqual(8)
})

test('пульт перезагрузили посреди ролика: зал этого не замечает', async ({ page }) => {
  const display = await openDisplay(page)
  await pasteLink(page, VIDEO.ok, 2)
  await page.keyboard.press('Space')
  await expect.poll(() => playing(display)).toBe(true)
  await clip(display).evaluate((v: HTMLVideoElement) => {
    const w = window as unknown as { paused: number }
    w.paused = 0
    v.addEventListener('pause', () => w.paused++)
  })

  await page.reload()
  await ready(page)
  await expect(bar(page)).toContainText('идёт на экране')
  await expectOnlyVideo(display)
  expect(await clip(display).evaluate(() => (window as unknown as { paused: number }).paused)).toBe(0)
  // И управление на месте
  await bar(page).getByRole('button', { name: 'Пауза' }).click()
  await expect(player(display)).toBeHidden()

  // Остановленный ролик после перезагрузки сам не возвращается
  await bar(page).getByRole('button', { name: 'Стоп' }).click()
  await page.reload()
  await ready(page)
  await expect(bar(page)).toHaveCount(0)
})

test('звук заблокирован: можно начать без звука', async ({ page }) => {
  const display = await openDisplay(page)
  await pasteLink(page, VIDEO.ok)
  await display.reload()
  await expect(checks(page)).toContainText('Браузер не даёт экрану звук')
  await page.keyboard.press('Space')
  await bar(page).getByRole('button', { name: 'Играть без звука' }).click()
  await expect(bar(page)).toContainText('идёт на экране')
  await expectOnlyVideo(display)
})

test('реклама: пульт подсказывает, где её пропустить, нажатие уходит плееру', async ({ page }) => {
  const display = await openDisplay(page)
  await pasteLink(page, VIDEO.ad)
  await page.keyboard.press('Space')
  await expect(bar(page)).toContainText(/реклама или загрузка.*экране проектора/, { timeout: 8000 })
  await expectOnlyVideo(display)
  await player(display).contentFrame().getByRole('button', { name: 'Пропустить' }).click()
  await expect(bar(page)).toContainText('идёт на экране')
})

test('экран не открыт: GO объясняет, а не теряет ролик', async ({ page }) => {
  await pasteLink(page, VIDEO.ok)
  await expect(checks(page)).toContainText('Экран проектора не открыт')
  await page.keyboard.press('Space')
  await expect(page.getByText(/ролик негде показать\. Нажмите/)).toBeVisible()
  await expect(live(page)).toContainText('пусто')
  const popup = page.waitForEvent('popup')
  await checks(page).getByRole('button', { name: 'Открыть экран' }).click()
  await popup
  await expect(checks(page)).toContainText('Экран проектора подключён', { timeout: 10_000 })
})

test('без интернета: предупреждает заранее, песни и стихи работают', async ({ page, context }) => {
  const display = await openDisplay(page)
  await context.setOffline(true)
  yt.down = true
  await pasteLink(page, VIDEO.ok)
  await expect(checks(page)).toContainText(/Нет интернета: ролик не заиграет/)
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('пусто')

  await openVerse(page)
  await page.keyboard.press('Space')
  await expect(screenOf(display)).toContainText('Ибо так возлюбил Бог мир')

  await context.setOffline(false)
  yt.down = false
  await pasteLink(page, VIDEO.ok)
  await expect(checks(page)).toContainText('YouTube открыл ролик без ошибок')
})

test('офлайн-запуск как раньше, даже если первым в порядке стоит ролик', async ({ page, context }) => {
  await pasteLink(page, VIDEO.ok)
  await expect(page.getByText('Свидетельство Анны').first()).toBeVisible()
  await add(page)
  // Оболочка и базы уже в кэше — ждём, пока Service Worker возьмёт страницу
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  await context.setOffline(true)
  yt.down = true

  await page.reload()
  await ready(page)
  await expect(setlist(page).getByRole('button', { name: /Свидетельство Анны/ }).first()).toBeVisible()
  await expect(checks(page)).toContainText(/Нет интернета: ролик не заиграет/)
  await openVerse(page)
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('Ибо так возлюбил Бог мир')

  // Интернет вернулся — ролик проверяется сам, без перезагрузки
  await setlist(page).getByRole('button', { name: /Свидетельство Анны/ }).first().click()
  yt.down = false
  await context.setOffline(false)
  await expect(checks(page)).toContainText('YouTube открыл ролик без ошибок', { timeout: 15_000 })
})

test('YouTube закрыт в сети: пульт говорит об этом и даёт повторить', async ({ page }) => {
  await openDisplay(page)
  yt.down = true
  await pasteLink(page, VIDEO.ok)
  await expect(checks(page)).toContainText(/Плеер YouTube не загрузился/)
  yt.down = false
  await checks(page).getByRole('button', { name: 'Повторить' }).click()
  await expect(checks(page)).toContainText('YouTube открыл ролик без ошибок')
})

test('музыка: связана с песней, зал видит слайды, оператор листает как обычно', async ({ page }) => {
  const display = await openDisplay(page)
  await openSong(page)
  await page.getByRole('button', { name: 'Музыка с YouTube' }).click()
  await page.getByLabel('Ссылка на ролик YouTube').fill(link(VIDEO.second))
  await page.getByRole('button', { name: 'Связать с песней' }).click()
  await expect(music(page)).toBeVisible()
  await expect(bar(page)).toContainText('Минусовка для хора')
  await expect(clip(page)).toBeAttached()
  expect(await playing(page)).toBe(false)

  // Первый GO — музыка и первый слайд вместе
  await page.keyboard.press('Space')
  await expect(screenOf(display)).toContainText('Слышу пенье цветов')
  await expect.poll(() => playing(page)).toBe(true)
  await expect(player(display)).toHaveCount(0)
  // Плеер на виду и не меньше разрешённых 200×200
  const box = (await player(page).boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(200)

  await page.keyboard.press('Space')
  await expect(screenOf(display)).toContainText('Тысячи лиц, тысячи глаз')
  expect(await playing(page)).toBe(true)

  // Нажали на плеер — клавиши остались у пульта
  await player(page).contentFrame().locator('body').click({ position: { x: 20, y: 180 } })
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('BODY')
  await expect(bar(page)).toContainText('пауза')
  await bar(page).getByRole('button', { name: 'Продолжить' }).click()
  await page.keyboard.press('Space')
  await expect(screenOf(display)).toContainText('Счастья жаждет душа')

  // Проигрыш: Esc убирает текст, blackout гасит экран — музыка идёт
  await page.keyboard.press('Escape')
  await expect(screenOf(display)).not.toContainText('Счастья жаждет душа')
  await page.keyboard.press('b')
  expect(await playing(page)).toBe(true)
  await page.keyboard.press('b')

  // Библиотеку с плеером свернуть нельзя: он обязан быть виден
  await page.getByRole('button', { name: 'Свернуть библиотеку' }).click()
  await expect(player(page)).toBeVisible()

  // Стих поверх музыки её не обрывает; «Стоп» — плавно
  await openVerse(page)
  await page.keyboard.press('Space')
  await expect(screenOf(display)).toContainText('Ибо так возлюбил Бог мир')
  expect(await playing(page)).toBe(true)
  await bar(page).getByRole('button', { name: 'Стоп' }).click()
  await expect(bar(page)).toContainText('затихает')
  await expect(music(page)).toHaveCount(0, { timeout: 5000 })
  await expect(screenOf(display)).toContainText('Ибо так возлюбил Бог мир')

  // После перезагрузки песня открывается вместе со своей музыкой
  await page.reload()
  await ready(page)
  await openSong(page)
  await expect(bar(page)).toContainText('Минусовка для хора')
  await page.getByRole('button', { name: 'Минусовка для хора' }).click()
  await page.getByRole('button', { name: 'Убрать', exact: true }).click()
  await expect(music(page)).toHaveCount(0)
})

test('видео и музыка не звучат вместе', async ({ page }) => {
  const display = await openDisplay(page)
  await openSong(page)
  await search(page).fill(link(VIDEO.second))
  await page.getByRole('option', { name: /Музыка к песне «1000 рук»/ }).click()
  await page.keyboard.press('Space')
  await expect.poll(() => playing(page)).toBe(true)

  await pasteLink(page, VIDEO.ok)
  await expect(checks(page)).toContainText('YouTube открыл ролик без ошибок')
  await page.keyboard.press('Space')
  await expect.poll(() => playing(display)).toBe(true)
  await expect(music(page)).toHaveCount(0)

  await openSong(page)
  await expect(music(page)).toBeVisible()
  expect(await playing(display)).toBe(true)
  await page.keyboard.press('Space')
  await expect(player(display)).toHaveCount(0)
  await expect.poll(() => playing(page)).toBe(true)
})

test('порядок служения хранит ролики и музыку; старый файл открывается как раньше', async ({ page }) => {
  await pasteLink(page, VIDEO.ok, 12)
  await expect(page.getByText('Свидетельство Анны').first()).toBeVisible()
  await add(page)
  await openSong(page)
  await search(page).fill(link(VIDEO.second))
  await page.getByRole('option', { name: /Музыка к песне/ }).click()
  await add(page)

  const items = setlist(page).getByRole('listitem')
  await page.reload()
  await ready(page)
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText('Свидетельство Анны')
  await expect(items.nth(1)).toContainText('музыка с YouTube')

  const download = page.waitForEvent('download')
  await setlist(page).getByRole('button', { name: 'Экспортировать порядок' }).click()
  const stream = await (await download).createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  const file = Buffer.concat(chunks)
  expect(JSON.parse(file.toString())).toEqual({
    version: 1,
    items: [
      { kind: 'video', mode: 'video', videoId: VIDEO.ok, start: 12, title: 'Свидетельство Анны' },
      {
        kind: 'song',
        id: expect.any(Number),
        title: '1000 рук · № 579',
        music: { videoId: VIDEO.second, start: 0, title: 'Минусовка для хора' },
      },
    ],
  })

  // Другой компьютер: пустое хранилище, порядок приходит файлом
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await ready(page)
  const input = setlist(page).locator('input[type="file"]')
  await input.setInputFiles({ name: 'new.json', mimeType: 'application/json', buffer: file })
  await items.nth(1).getByRole('button').first().click()
  await expect(bar(page)).toContainText('Минусовка для хора')
  await items.nth(0).getByRole('button').first().click()
  await expect(page.getByLabel('С какого места начать')).toHaveValue('0:12')

  const old = { version: 1, items: [{ kind: 'song', id: 1, title: 'Старая песня' }, { kind: 'note', title: 'Объявления', text: 'Текст' }] }
  await input.setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) })
  await expect(items).toHaveCount(2)
  await items.nth(1).getByRole('button').first().click()
  await expect(preview(page)).toContainText('Текст')
})

test('кнопка в шапке: недавние ролики, плохая ссылка, плеер в превью не закрыт', async ({ page }) => {
  await pasteLink(page, VIDEO.ok)
  await expect(player(page)).toBeVisible()
  const box = (await player(page).boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(200)
  await page.getByRole('button', { name: 'YouTube', exact: true }).click()
  // Панель выпала поверх карточки — плеер уступил место картинке
  await expect(player(page)).toBeHidden()
  const field = page.getByLabel('Ссылка на ролик YouTube')
  await expect(page.getByRole('list', { name: 'Недавние ролики' })).toContainText('Свидетельство Анны')
  await field.fill('https://www.youtube.com/playlist?list=PLabc')
  await expect(page.getByRole('alert')).toContainText('плейлист')
  await field.fill('https://vimeo.com/1')
  await expect(page.getByRole('alert')).toContainText('не ссылка YouTube')
  await field.fill(link(VIDEO.second))
  await page.getByRole('button', { name: /Музыка, на экране наши слайды/ }).click()
  await expect(music(page)).toBeVisible()
  await page.keyboard.press('Space')
  await expect.poll(() => playing(page)).toBe(true)
  await page.keyboard.press('Space')
  await expect.poll(() => playing(page)).toBe(false)
})
