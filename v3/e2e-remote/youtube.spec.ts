import { expect, test, type Browser, type Page } from '@playwright/test'
import { fakeYouTube, link, VIDEO } from '../e2e/fake-youtube'
import { mainButton, onAir, openPhone, openScreen, ready, scan, searchAndShow, tab } from './helpers'

/**
 * Ролики YouTube и телефон. На экране /tv/ роликов нет — телефон говорит об
 * этом заранее. Рядом с компьютером телефон видит ролик, но не запускает его и
 * не обрывает нечаянно.
 */
test.setTimeout(60_000)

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
  return { page, hall, phone: phone.page, asked }
}

test('рядом с компьютером: телефон видит ролик, не запускает и не обрывает его', async ({ browser }) => {
  const { page, hall, phone, asked } = await desk(browser)
  await page.getByPlaceholder('Стих, песня или текст…').fill(link(VIDEO.ok))
  await page.keyboard.press('Enter')
  await expect(page.getByText('Свидетельство Анны').first()).toBeVisible()
  await page.getByRole('complementary', { name: 'Порядок служения' }).getByRole('button', { name: 'Добавить' }).click()
  await page.keyboard.press('Space')
  await expect.poll(() => playing(hall)).toBe(true)

  // Телефон говорит, что в зале ролик, а не «экран свободен»
  await expect(onAir(phone)).toContainText('На экране ролик')
  await expect(onAir(phone)).toContainText('Свидетельство Анны')
  await expect(phone.getByRole('button', { name: 'Посмотреть экран крупно' })).toContainText('Ролик YouTube')

  // Готовит стих и смотрит порядок — ролик идёт
  await tab(phone, 'Поиск')
  await phone.getByLabel('Стих, песня или текст').fill('ин 3 16')
  await phone.getByRole('button', { name: /^От Иоанна 3:16/ }).first().tap()
  await expect(page.getByRole('region', { name: 'Предпросмотр' })).toContainText('Ибо так возлюбил')
  await page.waitForTimeout(600)
  expect(await playing(hall)).toBe(true)

  // Ролик из порядка: открывается, объясняет, где его запускать, и не прерывается
  await tab(phone, 'Порядок')
  await phone.getByRole('button', { name: 'Показать: Свидетельство Анны' }).tap()
  await expect(phone.getByRole('note')).toContainText('Запускают и останавливают его там')
  await page.waitForTimeout(600)
  expect(await playing(hall)).toBe(true)

  // Чёрный экран — общий: ролик ждёт и возвращается
  await phone.getByRole('button', { name: 'Чёрный', exact: true }).tap()
  await expect(player(hall)).toBeHidden()
  await phone.getByRole('button', { name: 'Чёрный', exact: true }).tap()
  await expect.poll(() => playing(hall)).toBe(true)

  // Пауза на компьютере видна на телефоне
  await page.getByRole('region', { name: 'Плеер', exact: true }).getByRole('button', { name: 'Пауза' }).click()
  await expect(onAir(phone)).toContainText('Ролик на паузе')

  // Показал стих — ролик уступил экран
  await searchAndShow(phone, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(hall.getByRole('main')).toContainText('Ибо так возлюбил')
  await expect(player(hall)).toHaveCount(0)

  // Ролик с телефона открывается только в превью компьютера; в зале прежний стих
  await tab(phone, 'Порядок')
  await phone.getByRole('button', { name: 'Показать: Свидетельство Анны' }).tap()
  await expect(player(page)).toBeVisible()
  await page.waitForTimeout(700)
  await expect(hall.getByRole('main')).toContainText('Ибо так возлюбил')
  await expect(player(hall)).toBeHidden()
  await page.keyboard.press('Space')
  await expect.poll(() => playing(hall)).toBe(true)

  await phone.getByRole('button', { name: 'Убрать', exact: true }).tap()
  await expect(player(hall)).toBeHidden()
  await expect(onAir(phone)).toContainText('Экран свободен')
  expect(asked).toEqual([])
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
