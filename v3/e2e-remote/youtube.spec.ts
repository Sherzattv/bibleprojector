import { expect, test, type Browser, type Page } from '@playwright/test'
import { fakeYouTube, link, VIDEO } from '../e2e/fake-youtube'
import { mainButton, onAir, openPhone, openScreen, ready, scan, searchAndShow, tab } from './helpers'

/**
 * Ролики YouTube и телефон. На экране /tv/ роликов нет — телефон говорит об
 * этом заранее. Рядом с компьютером ролик ведут с телефона: показывает его
 * компьютер, а телефон просит и видит, что получилось.
 */
test.setTimeout(60_000)
// Четыре пульта с полными базами разом роняют wrangler dev — идём по очереди
test.describe.configure({ mode: 'default' })

const item = { kind: 'video', mode: 'video', videoId: VIDEO.ok, start: 0, title: 'Свидетельство Анны' }
const player = (page: Page) => page.locator('iframe[data-youtube-player]')
const playing = (page: Page) =>
  player(page)
    .contentFrame()
    .locator('video')
    .evaluate((v: HTMLVideoElement) => !v.paused)

/** Пульт на компьютере, окно проектора и телефон, который он пустил */
async function desk(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await fakeYouTube(context)
  const page = await context.newPage()
  // Сколько раз компьютер написал в комнату: каждый — запись из дневного лимита
  const puts: string[] = []
  page.on('websocket', (ws) => ws.on('framesent', (f) => String(f.payload).includes('"t":"put"') && puts.push('')))
  await page.goto('/app/')
  await expect(page.getByText(/11 ?478 песен/)).toBeVisible({ timeout: 30_000 })
  const popup = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'Открыть экран' }).click()
  const hall = await popup
  await expect(page.getByText('Проектор подключён', { exact: true })).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Управлять с телефона' }).click()
  const phone = await openPhone(browser, await scan(page, '[data-url]'))
  // Телефону YouTube не нужен вовсе: ни плеер, ни справка, ни картинки
  const asked: string[] = []
  phone.page.on('request', (r) => {
    if (/youtube|ytimg/.test(r.url())) asked.push(r.url())
  })
  await ready(phone.page)
  await page.keyboard.press('Escape')
  return { page, hall, phone: phone.page, asked, puts, link: { cut: phone.cut, restore: phone.restore } }
}

const strip = (phone: Page) => phone.getByRole('region', { name: 'Плеер' })
const hallTime = (page: Page) =>
  player(page)
    .contentFrame()
    .locator('video')
    .evaluate((v: HTMLVideoElement) => v.currentTime)
const hallMuted = (page: Page) =>
  player(page)
    .contentFrame()
    .locator('video')
    .evaluate((v: HTMLVideoElement) => v.muted)
const hallVolume = (page: Page) =>
  player(page)
    .contentFrame()
    .locator('video')
    .evaluate((v: HTMLVideoElement) => v.volume)

test('ролик ведут с телефона: ссылка, показ, пауза, перемотка, громкость, стоп', async ({ browser }) => {
  const { page, hall, phone, asked, puts } = await desk(browser)

  // Вставили ссылку: вместо поиска — два способа показать ролик
  await tab(phone, 'Поиск')
  await phone.getByLabel('Стих, песня или текст').fill(link(VIDEO.ok))
  await expect(phone.getByRole('button', { name: /^Музыка, на экране слайды/ })).toBeVisible()
  await phone.getByRole('button', { name: /^Видео на экран/ }).tap()

  // Открытие — ещё не показ: на компьютере превью, в зале пусто
  await expect(mainButton(phone)).toContainText('Показать ролик')
  await expect(phone.getByRole('note')).toContainText('на экране проектора')
  await expect(player(page)).toBeVisible()
  await expect(player(hall)).toBeHidden()

  await mainButton(phone).tap()
  await expect.poll(() => playing(hall)).toBe(true)
  await expect(player(hall)).toBeVisible()
  await expect(onAir(phone)).toContainText('На экране ролик')
  await expect(strip(phone)).toContainText('Свидетельство Анны')
  await expect(strip(phone).getByLabel(/^Осталось \d/)).toBeVisible()

  // Название YouTube сообщает позже: оно доехало и до заголовка, и до порядка
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Свидетельство Анны')
  await phone.getByRole('button', { name: 'В порядок' }).tap()
  await expect(page.getByRole('complementary', { name: 'Порядок служения' })).toContainText('Свидетельство Анны')

  // Большая кнопка — пауза и продолжение
  await expect(mainButton(phone)).toContainText('Пауза')
  await mainButton(phone).tap()
  await expect.poll(() => playing(hall)).toBe(false)
  await expect(strip(phone)).toContainText('Ролик на паузе')
  await expect(onAir(phone)).toContainText('Ролик на паузе')
  const stopped = await hallTime(hall)
  await strip(phone).getByRole('button', { name: 'Вперёд на 10 секунд' }).tap()
  await expect.poll(() => hallTime(hall)).toBeGreaterThan(stopped + 9)
  await strip(phone).getByRole('button', { name: 'Назад на 10 секунд' }).tap()
  await expect.poll(() => hallTime(hall)).toBeLessThan(stopped + 1)
  expect(await playing(hall)).toBe(false)
  await expect(mainButton(phone)).toContainText('Продолжить')
  await mainButton(phone).tap()
  await expect.poll(() => playing(hall)).toBe(true)

  await strip(phone).getByRole('button', { name: 'Громкость ролика' }).tap()
  await strip(phone).getByLabel('Громкость', { exact: true }).fill('30')
  await expect.poll(() => hallVolume(hall)).toBeCloseTo(0.3)
  await strip(phone).getByRole('button', { name: 'Без звука' }).tap()
  await expect.poll(() => hallMuted(hall)).toBe(true)
  await strip(phone).getByRole('button', { name: 'Без звука' }).tap()
  await expect.poll(() => hallMuted(hall)).toBe(false)
  await strip(phone).getByRole('button', { name: 'Готово' }).tap()

  // Готовят стих и листают вкладки — ролик идёт, плеер под рукой
  await tab(phone, 'Поиск')
  await phone.getByLabel('Стих, песня или текст').fill('ин 3 16')
  await phone.getByRole('button', { name: /^От Иоанна 3:16/ }).first().tap()
  await expect(page.getByRole('region', { name: 'Предпросмотр' })).toContainText('Ибо так возлюбил')
  await page.waitForTimeout(600)
  expect(await playing(hall)).toBe(true)
  await expect(strip(phone)).toBeVisible()

  // Ролик просто идёт — компьютер молчит: время телефон считает сам
  const said = puts.length
  await page.waitForTimeout(3000)
  expect(puts.length).toBe(said)

  // Чёрный экран — общий: ролик ждёт и возвращается
  await phone.getByRole('button', { name: 'Чёрный', exact: true }).tap()
  await expect(player(hall)).toBeHidden()
  await phone.getByRole('button', { name: 'Чёрный', exact: true }).tap()
  await expect.poll(() => playing(hall)).toBe(true)

  // Пауза на компьютере видна на телефоне
  await page.getByRole('region', { name: 'Плеер', exact: true }).getByRole('button', { name: 'Пауза' }).click()
  await expect(onAir(phone)).toContainText('Ролик на паузе')
  await strip(phone).getByRole('button', { name: 'Играть ролик' }).tap()
  await expect.poll(() => playing(hall)).toBe(true)

  // «Стоп» посреди ролика: первое касание только предупреждает
  const stop = strip(phone).getByRole('button', { name: 'Остановить ролик' })
  await stop.tap()
  await expect(phone.getByText(/идёт ролик/)).toBeVisible()
  await phone.waitForTimeout(400)
  expect(await playing(hall)).toBe(true)
  await stop.tap()
  await expect(player(hall)).toBeHidden()
  await expect(onAir(phone)).toContainText('Экран свободен')
  await expect(strip(phone)).toHaveCount(0)
  expect(asked).toEqual([])
  test.info().annotations.push({ type: 'записей с компьютера', description: String(puts.length) })
  expect(puts.length).toBeLessThan(45)
})

test('ролик из порядка служения и слайд поверх него', async ({ browser }) => {
  const { page, hall, phone } = await desk(browser)
  await page.getByPlaceholder('Стих, песня или текст…').fill(link(VIDEO.ok))
  await page.keyboard.press('Enter')
  await expect(page.getByText('Свидетельство Анны').first()).toBeVisible()
  await page.getByRole('complementary', { name: 'Порядок служения' }).getByRole('button', { name: 'Добавить' }).click()

  await searchAndShow(phone, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(hall.getByRole('main')).toContainText('Ибо так возлюбил')
  await tab(phone, 'Порядок')
  await phone.getByRole('button', { name: 'Показать: Свидетельство Анны' }).tap()
  await expect.poll(() => playing(hall)).toBe(true)
  await expect(hall.getByRole('main')).not.toContainText('Ибо так возлюбил')

  // Случайное касание ролик не обрывает, второе нажатие — показывает стих
  await searchAndShow(phone, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(phone.getByText(/идёт ролик/)).toBeVisible()
  await phone.waitForTimeout(400)
  expect(await playing(hall)).toBe(true)
  await mainButton(phone).tap()
  await expect(hall.getByRole('main')).toContainText('Ибо так возлюбил')
  await expect(player(hall)).toHaveCount(0)
  await expect(strip(phone)).toHaveCount(0)
})

test('музыка песни включается вместе с первым слайдом с телефона', async ({ browser }) => {
  const { page, hall, phone } = await desk(browser)
  await tab(phone, 'Поиск')
  await phone.getByLabel('Стих, песня или текст').fill('579')
  await phone.getByRole('button', { name: /^1000 рук/ }).first().tap()
  await page.getByRole('button', { name: 'Музыка с YouTube' }).click()
  await page.getByLabel('Ссылка на ролик YouTube').fill(link(VIDEO.second))
  await page.getByRole('button', { name: 'Связать с песней' }).click()
  await expect(player(page)).toBeVisible()
  await expect(strip(phone)).toContainText('Минусовка для хора')
  expect(await playing(page)).toBe(false)

  await mainButton(phone).tap()
  await expect.poll(() => playing(page)).toBe(true)
  await expect(player(hall)).toHaveCount(0)
  const first = await hall.getByRole('main').innerText()

  // Листают слайды — музыка идёт
  await mainButton(phone).tap()
  await expect.poll(() => hall.getByRole('main').innerText()).not.toBe(first)
  expect(await playing(page)).toBe(true)
  await expect(strip(phone)).toContainText('Музыка играет')

  // Телефон лежит боком: виден и плеер, и слайд, который сейчас на экране
  await phone.setViewportSize({ width: 740, height: 360 })
  await expect(strip(phone).getByRole('button', { name: 'Пауза ролика' })).toBeInViewport()
  await expect(phone.getByRole('main').getByText('Тысячи лиц, тысячи глаз')).toBeInViewport()
  await strip(phone).getByRole('button', { name: 'Остановить ролик' }).tap()
  await expect.poll(() => playing(page)).toBe(false)
  await expect(hall.getByRole('main')).not.toBeEmpty()
})

test('музыка по ссылке с телефона: в зале остаётся стих', async ({ browser }) => {
  const { page, hall, phone } = await desk(browser)
  await searchAndShow(phone, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(hall.getByRole('main')).toContainText('Ибо так возлюбил')
  await searchAndShow(phone, link(VIDEO.second), /^Включить: Музыка/)
  await expect.poll(() => playing(page)).toBe(true)
  await expect(strip(phone)).toContainText('Музыка играет')
  await expect(phone.getByRole('note')).toContainText('Музыка идёт с компьютера')
  await expect(hall.getByRole('main')).toContainText('Ибо так возлюбил')
  await expect(player(hall)).toHaveCount(0)
})

test('показать нельзя: телефон говорит почему, а в зале ничего не меняется', async ({ browser }) => {
  const { hall, phone } = await desk(browser)
  await searchAndShow(phone, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(hall.getByRole('main')).toContainText('Ибо так возлюбил')
  await tab(phone, 'Поиск')
  await phone.getByLabel('Стих, песня или текст').fill(link(VIDEO.noEmbed150))
  await phone.getByRole('button', { name: /^Видео на экран/ }).tap()
  await expect(phone.getByRole('note')).toContainText(/только на самом YouTube/)
  await mainButton(phone).tap()
  // Причина уже в карточке, а нажали всё равно — она же приходит ответом
  await expect(phone.getByRole('status').filter({ hasText: /только на самом YouTube/ })).toBeVisible()
  await phone.waitForTimeout(500)
  await expect(hall.getByRole('main')).toContainText('Ибо так возлюбил')
})

test('нажали без связи — ролик не запустится сам, когда она вернётся', async ({ browser }) => {
  const { hall, phone, link: network } = await desk(browser)
  await tab(phone, 'Поиск')
  await phone.getByLabel('Стих, песня или текст').fill(link(VIDEO.ok))
  await phone.getByRole('button', { name: /^Видео на экран/ }).tap()
  await expect(mainButton(phone)).toContainText('Показать ролик')
  network.cut()
  await phone.waitForTimeout(1000)
  await mainButton(phone).tap()
  await expect(phone.getByText(/Компьютер не ответил/).first()).toBeVisible()
  network.restore()
  await expect(onAir(phone)).toBeVisible()
  await phone.waitForTimeout(6000)
  expect(await player(hall).isVisible()).toBe(false)
})

for (const view of ['#simple', '#full']) {
  test(`экран /tv/${view}: телефон заранее говорит, что роликов там нет`, async ({ browser }) => {
    const screen = await openScreen(browser, view)
    const url = await scan(screen)
    const phone = await openPhone(browser, 'about:blank')
    await phone.page.addInitScript((entry) => {
      localStorage.setItem('bp3-setlist-v1', JSON.stringify({ version: 1, items: [entry] }))
    }, item)
    await phone.page.goto(url)
    await ready(phone.page)

    // Ссылка в поиске: ни случайных песен, ни кнопки, которая ничего не покажет
    await tab(phone.page, 'Поиск')
    await phone.page.getByLabel('Стих, песня или текст').fill(link(VIDEO.ok))
    await expect(phone.page.getByRole('note')).toContainText('На этом экране ролики YouTube не показываются')
    await expect(phone.page.getByRole('list', { name: 'Результаты поиска' }).getByRole('button')).toHaveCount(0)
    await phone.page.getByRole('button', { name: 'Очистить поиск' }).tap()
    await tab(phone.page, 'Слайды')

    // Порядок начинается с ролика: вместо пустого слайда — объяснение
    await expect(phone.page.getByRole('note')).toContainText('На этом экране ролики YouTube не показываются')
    await expect(mainButton(phone.page)).toBeDisabled()

    await searchAndShow(phone.page, 'ин 3 16', /^Показать: От Иоанна 3:16/)
    await expect(screen.locator('body')).toContainText('Ибо так возлюбил')
    await tab(phone.page, 'Порядок')
    await phone.page.getByRole('button', { name: 'Показать: Свидетельство Анны' }).tap()
    await expect(phone.page.getByRole('note')).toContainText('На этом экране ролики YouTube не показываются')
    await phone.page.waitForTimeout(500)
    await expect(screen.locator('body')).toContainText('Ибо так возлюбил')
    await expect(onAir(phone.page)).toContainText('От Иоанна 3:16')
  })
}
