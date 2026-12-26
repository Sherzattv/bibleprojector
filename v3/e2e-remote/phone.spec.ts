import { expect, test } from '@playwright/test'
import { mainButton, onAir, openPhone, openScreen, ready, scan, searchAndShow, tab } from './helpers'

/**
 * Экран и телефон — два отдельных профиля браузера, между ними настоящий
 * Worker с Durable Object (wrangler dev). Общих хранилищ и BroadcastChannel
 * у них нет, как у телевизора и телефона.
 */
test.setTimeout(60_000)

test('код с экрана → пульт → стих и песня на экране', async ({ browser }) => {
  // Без «#simple»: на этом браузере должен открыться полный экран
  const screen = await openScreen(browser, '')
  const url = await scan(screen)
  expect(url).toBe(await screen.locator('#qr').getAttribute('data-url'))

  const { page } = await openPhone(browser, url, { fullSearch: true })
  await ready(page)
  // Подключился первый — код с экрана исчез и из адреса на телефоне тоже
  await expect(screen.locator('#qr svg')).toHaveCount(0)
  expect(new URL(page.url()).hash).toHaveLength(23)

  await searchAndShow(page, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  const main = screen.getByRole('main', { name: 'Экран проектора' })
  await expect(main).toContainText('Ибо так возлюбил Бог мир')
  await expect(screen.locator('#panel')).toBeHidden()
  await expect(onAir(page)).toContainText('От Иоанна 3:16')
  await expect(onAir(page)).toContainText('Экран на связи')

  await mainButton(page).tap()
  await expect(main).toContainText('Ибо не послал Бог Сына Своего')

  await searchAndShow(page, '1000 рук', /^Показать: 1000 рук/)
  await expect(main).toContainText('Льется в сердце нежный мотив')

  // Полная база докачалась в фоне — ищутся и слова посреди куплета
  await tab(page, 'Поиск')
  await expect(page.getByText('Поиск по словам ещё загружается')).toBeHidden({ timeout: 40_000 })
  await searchAndShow(page, 'солнце дарит вечный рассвет', /^Показать: 1000 рук/)
  await searchAndShow(page, 'возлюбил бог мир', /^Показать: От Иоанна 3:16/)
  await expect(main).toContainText('Ибо так возлюбил Бог мир')

  // Тексты теперь в телефоне: новой книге и песне сеть не нужна
  await page.route('**/app/data/**', (route) => route.abort())
  await searchAndShow(page, 'пс 22 1', /^Показать: Псал/)
  await expect(main).toContainText('Пастырь мой; я ни в чем не буду нуждаться')
  await searchAndShow(page, '3591', /^Показать: Ах ночь/)
  await expect(main).toContainText('Куплет 1')
})

test('песня: дальше, припев и возврат к нужному куплету', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page } = await openPhone(browser, await scan(screen))
  await ready(page)
  // Куплет, припев, куплет, куплет — припев в базе записан один раз
  await searchAndShow(page, '3591', /^Показать: Ах ночь/)
  await expect(screen.locator('#view')).toContainText('Куплет 1')
  await mainButton(page).tap()
  await mainButton(page).tap()
  await expect(screen.locator('#view .sv-slide').last()).toContainText('Куплет 2')

  await page.getByRole('button', { name: 'Припев', exact: true }).tap()
  await expect(screen.locator('#view .sv-slide').last()).toContainText('Припев 1')
  // После припева готов третий куплет, а не уже спетый второй
  await expect(mainButton(page)).toContainText('Куплет 3')
  await page.getByRole('button', { name: 'Назад' }).tap()
  await expect(screen.locator('#view .sv-slide').last()).toContainText('Куплет 2')
})

test('чёрный экран, очистка, заставка и смена перевода', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page } = await openPhone(browser, await scan(screen))
  await ready(page)

  await tab(page, 'Библия')
  await page.getByRole('button', { name: 'От Иоанна', exact: true }).tap()
  await page.getByRole('button', { name: 'Глава 3', exact: true }).tap()
  await page.getByRole('button', { name: 'Стих 16', exact: true }).tap()
  // Выбор стиха только готовит его: зал пока ничего не видит
  await expect(mainButton(page)).toContainText('Показать')
  await expect(screen.locator('#view')).not.toContainText('Ибо так')
  await mainButton(page).tap()
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')

  await page.getByRole('button', { name: 'Чёрный' }).tap()
  await expect(screen.locator('.sv-black')).toHaveCSS('opacity', '1')
  await mainButton(page).tap()
  await expect(screen.locator('.sv-black')).toHaveCSS('opacity', '0')
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')

  await page.getByRole('group', { name: 'Перевод' }).getByRole('button', { name: 'KTB' }).tap()
  await expect(screen.locator('#view')).toContainText('Жохан 3:16')

  await page.getByRole('button', { name: 'Стих №' }).tap()
  await page.getByRole('dialog').getByRole('button', { name: '20', exact: true }).tap()
  await expect(screen.locator('#view .sv-slide').last()).toContainText('3:20')

  await page.getByRole('button', { name: 'Заставка' }).tap()
  await page.getByRole('button', { name: 'Отсчёт 5 мин' }).tap()
  await expect(screen.locator('.sv-time')).toHaveText(/0[45]:\d\d/)

  await page.getByRole('button', { name: 'Убрать', exact: true }).tap()
  await expect(screen.locator('.sv-time')).toHaveCount(0)
  await expect(onAir(page)).toContainText('Экран свободен')
})

test('порядок служения: собрать, пройти по пунктам, дойти до следующего', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page } = await openPhone(browser, await scan(screen))
  await ready(page)

  await tab(page, 'Порядок')
  await page.getByRole('button', { name: 'Заметка' }).tap()
  await page.getByLabel('Заголовок заметки').fill('Объявление')
  await page.getByLabel('Текст заметки').fill('Собрание во вторник')
  await page.getByRole('button', { name: 'Добавить', exact: true }).tap()
  await expect(mainButton(page)).toContainText('Собрание во вторник')

  await searchAndShow(page, 'ин 3 16', /^От Иоанна 3:16/)
  await page.getByRole('button', { name: 'В порядок', exact: true }).tap()
  await expect(page.getByRole('button', { name: 'Добавлено' })).toBeVisible()

  await tab(page, 'Порядок')
  await page.getByRole('button', { name: /^Показать: Объявление/ }).tap()
  await expect(screen.locator('#view')).toContainText('Собрание во вторник')
  // Заметка — один слайд: дальше кнопка сама ведёт к следующему пункту
  await expect(mainButton(page)).toContainText('Открыть следующий пункт')
  await mainButton(page).tap()
  await expect(mainButton(page)).toContainText('Показать')
  await mainButton(page).tap()
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')

  // Порядок хранит сам телефон
  await page.reload()
  await ready(page)
  await tab(page, 'Порядок')
  await expect(page.getByRole('list', { name: 'Порядок служения' }).getByRole('listitem')).toHaveCount(2)
})

test('пропала связь: слайд держится, пульт догоняет сам', async ({ browser }) => {
  const screen = await openScreen(browser)
  const phone = await openPhone(browser, await scan(screen))
  const { page } = phone
  await ready(page)
  await searchAndShow(page, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')

  phone.cut()
  await expect(onAir(page)).toContainText('Нет сети')
  // Оператор продолжает: пульт не заблокирован, зал видит последний слайд
  await mainButton(page).tap()
  await mainButton(page).tap()
  await expect(onAir(page)).toContainText('3:18')
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')
  await expect(screen.locator('#panel')).toBeHidden()

  phone.restore()
  await expect(screen.locator('#view .sv-slide').last()).toContainText('3:18', { timeout: 15_000 })
  await expect(onAir(page)).toContainText('Экран на связи')
})

test('телефон перезагрузился — то же место; экран перезагрузился — тот же слайд', async ({ browser }) => {
  const screen = await openScreen(browser)
  const { page } = await openPhone(browser, await scan(screen))
  await ready(page)
  await searchAndShow(page, '579', /^Показать: 1000 рук/)
  await mainButton(page).tap()
  await expect(screen.locator('#view .sv-slide').last()).toContainText('Припев 1')

  await page.reload()
  await ready(page)
  await expect(page.locator('[data-slide="1"]')).toHaveAttribute('aria-current', 'true')
  await expect(mainButton(page)).toContainText('Куплет 2')

  await screen.reload()
  await expect(screen.locator('#view')).toContainText('Припев 1')
  await expect(screen.locator('#panel')).toBeHidden()
  await mainButton(page).tap()
  await expect(screen.locator('#view .sv-slide').last()).toContainText('Куплет 2')
})

for (const [name, viewport] of [
  ['маленький телефон', { width: 320, height: 504 }],
  ['обычный телефон с панелями браузера', { width: 390, height: 664 }],
  ['большой телефон', { width: 430, height: 860 }],
] as const) {
  test(`раскладка: ${name}`, async ({ browser }) => {
    const screen = await openScreen(browser)
    const { page } = await openPhone(browser, await scan(screen), { viewport })
    await ready(page)
    await searchAndShow(page, '579', /^1000 рук/)
    await mainButton(page).tap()
    for (const section of ['Слайды', 'Поиск', 'Библия', 'Песни', 'Порядок']) {
      await tab(page, section)
      const layout = await page.evaluate(() => {
        const tooSmall = [...document.querySelectorAll('button')]
          .filter((b) => b.offsetParent !== null)
          .map((b) => ({ text: b.innerText.trim() || b.ariaLabel, h: b.getBoundingClientRect() }))
          .filter(({ h }) => h.height < 40 || h.width < 40)
          .map(({ text }) => text)
        return { overflow: document.documentElement.scrollWidth - innerWidth, tooSmall }
      })
      expect(layout, section).toEqual({ overflow: 0, tooSmall: [] })
      // Главная кнопка целиком на экране и в нижней половине — под пальцем
      const box = (await mainButton(page).boundingBox())!
      expect(box.y).toBeGreaterThan(viewport.height / 2)
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
    }
    // Живой слайд на вкладке «Слайды» виден, а не ушёл за край
    await tab(page, 'Слайды')
    await expect(page.locator('[data-slide="0"]')).toBeInViewport({ ratio: 0.6 })
  })
}
