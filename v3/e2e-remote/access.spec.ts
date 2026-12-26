import { expect, test } from '@playwright/test'
import { mainButton, onAir, openPhone, openScreen, ready, scan, searchAndShow, tab } from './helpers'

/** Кого пускают к экрану: код видит весь зал, поэтому правила строгие */
test.setTimeout(60_000)

test('второй телефон ждёт разрешения: отказ не пускает, согласие — пускает', async ({ browser }) => {
  const screen = await openScreen(browser)
  const url = await scan(screen)
  const { page: owner } = await openPhone(browser, url)
  await ready(owner)
  await searchAndShow(owner, 'ин 3 16', /^Показать: От Иоанна 3:16/)

  // Кто-то успел сфотографировать код
  const { page: stranger } = await openPhone(browser, url)
  await expect(stranger.getByRole('heading')).toHaveText('Экран уже подключён к другому телефону')
  const question = owner.getByRole('alertdialog')
  await expect(question).toContainText('Пустить второй телефон?')
  await question.getByRole('button', { name: 'Отказать' }).tap()
  await expect(stranger.getByRole('heading')).toHaveText('Вам отказали')
  await expect(question).toBeHidden()
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')

  // Помощник, которого ждали
  const { page: helper } = await openPhone(browser, url)
  await question.getByRole('button', { name: 'Пустить', exact: true }).tap()
  await ready(helper)
  // Он видит то же самое и продолжает с того же места
  await expect(onAir(helper)).toContainText('От Иоанна 3:16')
  await mainButton(helper).tap()
  await expect(screen.locator('#view .sv-slide').last()).toContainText('3:17')
  await expect(onAir(owner)).toContainText('От Иоанна 3:17')
})

test('код с телефона хозяина пускает помощника сразу; хозяин может отключить', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page: owner } = await openPhone(browser, await scan(screen))
  await ready(owner)
  await owner.getByRole('button', { name: 'Экран и телефоны' }).tap()
  await owner.getByRole('button', { name: 'Подключить ещё телефон' }).tap()
  // У помощника в телефоне свой порядок, собранный дома
  const { page: helper } = await openPhone(browser, 'about:blank')
  await helper.goto('/p/')
  await helper.evaluate(() =>
    localStorage.setItem(
      'bp3-setlist-v1',
      JSON.stringify({ version: 1, items: [{ kind: 'note', title: 'Моё', text: 'Моё' }] }),
    ),
  )
  const link = await scan(owner, '[data-url]')
  await helper.goto('about:blank')
  await helper.goto(link)
  await ready(helper)
  // Работает он с порядком хозяина, а свой остаётся нетронутым
  await tab(helper, 'Порядок')
  await expect(helper.getByText('Порядок пуст')).toBeVisible()
  expect(await helper.evaluate(() => localStorage.getItem('bp3-setlist-v1'))).toContain('Моё')

  // Код использован и пропал с экрана хозяина, помощник в списке
  await expect(owner.locator('[data-url]')).toHaveCount(0)
  await owner.getByRole('dialog').getByRole('button', { name: 'Отключить', exact: true }).tap()
  await expect(helper.getByRole('heading')).toHaveText('Телефон отключён от экрана')
})

test('у экрана можно забрать управление новым кодом, слайд не гаснет', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page: lost } = await openPhone(browser, await scan(screen))
  await ready(lost)
  await searchAndShow(lost, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(screen.locator('#panel')).toBeHidden()

  // Пульт телевизора: первое OK открывает кнопки, второе — нажимает
  await screen.keyboard.press('Enter')
  await expect(screen.locator('#bar-phone')).toBeFocused()
  await screen.keyboard.press('Enter')
  await expect(screen.locator('#title')).toHaveText('Подключить другой телефон')
  await expect(onAir(lost)).toContainText('Экран на связи')

  const { page: next } = await openPhone(browser, await scan(screen))
  await ready(next)
  await expect(lost.getByRole('heading')).toHaveText('Телефон отключён от экрана')
  await expect(onAir(next)).toContainText('От Иоанна 3:16')
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')
})

test('хозяин отключил экран — экран снова ждёт код, старый не действует', async ({ browser }) => {
  const screen = await openScreen(browser)
  const url = await scan(screen)
  const { page: owner } = await openPhone(browser, url)
  await ready(owner)
  await owner.getByRole('button', { name: 'Экран и телефоны' }).tap()
  await owner.getByRole('button', { name: 'Отключить экран' }).tap()
  await owner.getByRole('button', { name: /^Точно/ }).tap()
  await expect(screen.locator('#title')).toHaveText('Наведите камеру телефона')
  await expect(screen.locator('#qr')).not.toHaveAttribute('data-url', url)

  const { page: late } = await openPhone(browser, url)
  await expect(late.getByRole('heading')).toHaveText('Этот код уже не действует')
})

test('телефон рядом с пультом на компьютере: видят и делают одно и то же', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const desk = await context.newPage()
  await desk.goto('/app/')
  await expect(desk.getByText(/11 ?478 песен/)).toBeVisible({ timeout: 30_000 })
  // Экран проектора — обычное окно компьютера, про телефон оно не знает
  const projector = await context.newPage()
  await projector.goto('/app/#display')

  await desk.getByRole('button', { name: 'Управлять с телефона' }).click()
  const { page } = await openPhone(browser, await scan(desk, '[data-url]'))
  await ready(page)
  await expect(onAir(page)).toContainText('Вместе с компьютером')

  await searchAndShow(page, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(projector.getByRole('main')).toContainText('Ибо так возлюбил')
  await expect(desk.getByRole('region', { name: 'Эфир' })).toContainText('От Иоанна 3:16')

  await desk.getByRole('button', { name: /GO\s+Space/ }).click()
  await expect(projector.getByRole('main')).toContainText('3:17')
  await expect(onAir(page)).toContainText('От Иоанна 3:17')

  // Пульт перезагрузили — телефон остаётся подключён
  await desk.reload()
  await expect(desk.getByText(/11 ?478 песен/)).toBeVisible({ timeout: 30_000 })
  await expect(onAir(page)).toContainText('Вместе с компьютером')
  await tab(page, 'Слайды')
  await mainButton(page).tap()
  await expect(projector.getByRole('main')).toContainText('3:18')
})
