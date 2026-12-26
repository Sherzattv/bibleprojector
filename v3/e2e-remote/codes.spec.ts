import { expect, test, type Page } from '@playwright/test'
import { onAir, openPhone, openScreen, ready, scan, searchAndShow } from './helpers'

/** Вход без камеры: шесть цифр с экрана и ссылка, которую переслали */
test.setTimeout(60_000)

async function digitsOn(screen: Page): Promise<string> {
  await expect(screen.locator('#short')).toHaveText(/^\d{3}\s\d{3}$/)
  return (await screen.locator('#short').textContent())!.replace(/\D/g, '')
}
const field = (page: Page) => page.getByLabel(/шесть цифр/)

test('цифры с экрана вместо камеры: ошибся, исправился, подключился', async ({ browser }) => {
  const screen = await openScreen(browser)
  const digits = await digitsOn(screen)
  const { page } = await openPhone(browser, '/p/')

  const wrong = String((Number(digits) + 1) % 1_000_000).padStart(6, '0')
  await field(page).pressSequentially(wrong)
  await expect(page.getByRole('alert')).toContainText('Такого кода нет')
  // Поле очистилось: набирать заново, а не стирать
  await expect(field(page)).toHaveValue('')

  // Шестая цифра отправляет сама
  await field(page).pressSequentially(digits)
  await ready(page)
  await expect(screen.locator('#manual')).toBeHidden()
  await searchAndShow(page, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')
})

test('цифры дают не больше, чем QR: второму нужно разрешение', async ({ browser }) => {
  const screen = await openScreen(browser)
  const digits = await digitsOn(screen)
  const { page: owner } = await openPhone(browser, await scan(screen))
  await ready(owner)

  const { page: second } = await openPhone(browser, '/p/')
  await field(second).fill(`${digits.slice(0, 3)} ${digits.slice(3)}`)
  await expect(second.getByRole('heading')).toHaveText('Экран уже подключён к другому телефону')
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Пустить', exact: true }).tap()
  await ready(second)
})

test('отживший код не пускает, на его месте сразу можно набрать новый', async ({ browser }) => {
  const screen = await openScreen(browser)
  const old = await digitsOn(screen)
  const { page: owner } = await openPhone(browser, await scan(screen))
  await ready(owner)
  await owner.getByRole('button', { name: 'Экран и телефоны' }).tap()
  await owner.getByRole('button', { name: 'Отключить экран' }).tap()
  await owner.getByRole('button', { name: /^Точно/ }).tap()
  await expect(screen.locator('#title')).toHaveText('Наведите камеру телефона')
  const fresh = await digitsOn(screen)
  expect(fresh).not.toBe(old)

  const { page: late } = await openPhone(browser, '/p/')
  await field(late).fill(old)
  await expect(late.getByRole('heading')).toHaveText('Этот код уже не действует')
  await field(late).fill(fresh)
  await ready(late)
})

test('перебор цифр упирается в предел, а QR и другие телефоны работают', async ({ browser }) => {
  const screen = await openScreen(browser)
  const digits = await digitsOn(screen)
  const { page: guesser } = await openPhone(browser, '/p/')
  // Адрес гостя в бою ставит сам Cloudflare; здесь — чтобы не запереть соседние тесты
  await guesser.route('**/api/code', (route) =>
    route.continue({ headers: { ...route.request().headers(), 'cf-connecting-ip': '203.0.113.7' } }),
  )
  for (let i = 1; i <= 8; i++) {
    const answer = guesser.waitForResponse('**/api/code')
    await field(guesser).fill(String((Number(digits) + i) % 1_000_000).padStart(6, '0'))
    expect((await answer).status()).toBe(404)
    await expect(field(guesser)).toHaveValue('')
  }
  // Девятый раз не помогает и верный код
  await field(guesser).fill(digits)
  await expect(guesser.getByRole('alert')).toContainText('Слишком много попыток')

  // QR от предела не зависит, а цифры с другого адреса по-прежнему принимают
  await guesser.goto('about:blank')
  await guesser.goto(await scan(screen))
  await ready(guesser)
  const { page: other } = await openPhone(browser, '/p/')
  await field(other).fill(digits)
  await expect(other.getByRole('heading')).toHaveText('Экран уже подключён к другому телефону')
})

test('помощнику можно продиктовать цифры или переслать ссылку', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page: owner } = await openPhone(browser, await scan(screen))
  await ready(owner)
  await owner.getByRole('button', { name: 'Экран и телефоны' }).tap()
  await owner.getByRole('button', { name: 'Подключить ещё телефон' }).tap()
  await expect(owner.getByTestId('short')).toHaveText(/^\d{3}\s\d{3}$/)
  const digits = (await owner.getByTestId('short').textContent())!.replace(/\D/g, '')

  const { page: helper } = await openPhone(browser, '/p/')
  await field(helper).fill(digits)
  // Код выдал сам хозяин — спрашивать его ещё раз незачем
  await ready(helper)
  await expect(onAir(helper)).toContainText('Экран на связи')
})

test('с экрана на компьютере ссылку можно скопировать и отправить', async ({ browser }) => {
  const screen = await openScreen(browser)
  await screen.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await screen.getByRole('button', { name: 'Скопировать ссылку' }).click()
  await expect(screen.getByRole('button', { name: 'Ссылка скопирована' })).toBeVisible()
  const link = await screen.evaluate(() => navigator.clipboard.readText())
  expect(link).toBe(await scan(screen))
  const { page } = await openPhone(browser, link)
  await ready(page)
})
