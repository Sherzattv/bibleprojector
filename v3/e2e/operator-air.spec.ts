import { expect, test, type Page } from '@playwright/test'

/**
 * Эфир и клавиши оператора: подготовка следующего не трогает экран зала,
 * Space после поиска и клика мышью — это GO, песни в поиске выше стихов.
 */
test.use({ viewport: { width: 1366, height: 768 } })
test.setTimeout(60_000)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(/11 ?478 песен/)).toBeVisible({ timeout: 30_000 })
})

const live = (page: Page) => page.getByRole('region', { name: 'Эфир' })
const preview = (page: Page) => page.getByRole('region', { name: 'Предпросмотр' })
const setlist = (page: Page) => page.getByRole('complementary', { name: 'Порядок служения' })
const goButton = (page: Page) => page.getByRole('button', { name: /GO\s+Space/ })
const search = (page: Page) => page.getByPlaceholder('Стих, песня или текст…')

async function openVerse(page: Page, query: string) {
  await page.keyboard.press('Control+k')
  await page.keyboard.type(query)
  await expect(page.getByRole('option').first()).toContainText('От Иоанна')
  await page.keyboard.press('Enter')
}

async function openSong(page: Page) {
  await search(page).fill('1000 рук')
  await page.getByRole('option', { name: /1000 рук\s+№ 579/ }).click()
  await expect(preview(page)).toContainText('Слышу пенье цветов')
}

async function openDisplay(page: Page) {
  const popup = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'Открыть экран' }).click()
  const display = await popup
  await expect(page.getByText('Проектор подключён')).toBeVisible({ timeout: 10_000 })
  return display.getByRole('main', { name: 'Экран проектора' })
}

test('экран зала держит слайд, пока оператор готовит следующее', async ({ page }) => {
  const screen = await openDisplay(page)
  await openVerse(page, 'ин 3 18')
  await setlist(page).getByRole('button', { name: 'Добавить' }).click()
  await openSong(page)
  await goButton(page).click()
  await expect(screen).toContainText('Слышу пенье цветов')

  /** Ждём, чтобы изменение, если оно случилось, успело дойти до экрана */
  const stillSong = async () => {
    await page.waitForTimeout(700)
    await expect(screen).toContainText('Слышу пенье цветов')
    await expect(live(page)).toContainText('Слышу пенье цветов')
    await expect(page.getByText('ЭФИР', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Очистить\s+Esc/ })).toBeEnabled()
  }

  await openVerse(page, 'ин 3 16')
  await expect(preview(page)).toContainText('Ибо так возлюбил Бог мир')
  await stillSong()

  const library = page.getByRole('complementary', { name: 'Библиотека' })
  await library.getByPlaceholder('Название, номер или строчка…').fill('великий бог')
  await library.getByRole('button', { name: /Великий Бог/i }).first().click()
  await stillSong()

  await setlist(page).getByRole('button', { name: /От Иоанна 3:18\s+Библия/ }).click()
  await expect(preview(page)).toContainText('От Иоанна 3:18')
  await stillSong()

  // Перевод меняется у того, что готовят, а не у зала
  await page.getByRole('combobox', { name: /Перевод: RST/ }).click()
  await page.getByRole('option', { name: /NRT/ }).click()
  await stillSong()

  await page.keyboard.press('Space')
  await expect(screen).not.toContainText('Слышу пенье цветов')
  await expect(screen).toContainText('3:18')
  await expect(page.getByText('ЭФИР', { exact: true })).toHaveCount(1)

  // «Очистить» работает и когда открыт уже другой элемент
  await openSong(page)
  await expect(screen).toContainText('3:18')
  await page.keyboard.press('Escape')
  await expect(screen).not.toContainText('3:18')
})

test('после Enter в поиске следующий Space отправляет превью в эфир', async ({ page }) => {
  await openVerse(page, 'ин 3 16')
  await expect(preview(page)).toContainText('От Иоанна 3:16')
  await expect(search(page)).not.toBeFocused()
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('От Иоанна 3:16')
  await expect(search(page)).toHaveValue('')

  // Результат, выбранный мышью, ведёт себя так же
  await openSong(page)
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('Слышу пенье цветов')
})

test('после клика мышью Space — GO, стрелки листают слайды', async ({ page }) => {
  await openSong(page)
  const items = setlist(page).getByRole('listitem')

  await setlist(page).getByRole('button', { name: 'Добавить' }).click()
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('Куплет 1')
  await expect(items).toHaveCount(1)

  await setlist(page).getByRole('button', { name: /1000 рук · № 579 Песня/ }).click()
  await expect(preview(page)).toContainText('Куплет 1')
  await page.keyboard.press('ArrowRight')
  await expect(preview(page)).toContainText('Припев 1')
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('Припев 1')

  // Кнопка GO: клик и Space — ровно по одному слайду
  await setlist(page).getByRole('button', { name: /1000 рук · № 579 Песня/ }).click()
  await goButton(page).click()
  await expect(live(page)).toContainText('Куплет 1')
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('Припев 1')

  // «Очистить» после клика гаснет — клавиши не должны пропасть вместе с ней
  await page.getByRole('button', { name: /Очистить\s+Esc/ }).click()
  await expect(live(page)).toContainText('пусто')
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('идёт показ')

  // Перевод, выбранный мышью, тоже не держит клавиши
  await page.keyboard.press('Escape')
  await page.getByRole('combobox', { name: /Перевод: RST/ }).click()
  await page.getByRole('option', { name: /NRT/ }).click()
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('идёт показ')

  // Разделитель панелей после перетаскивания — тоже
  await setlist(page).getByRole('button', { name: /1000 рук · № 579 Песня/ }).click()
  await page.getByRole('separator', { name: 'Ширина библиотеки' }).click()
  await page.keyboard.press('ArrowRight')
  await expect(preview(page)).toContainText('Припев 1')
})

test('Tab, панели, ползунки и диалог не отправляют слайд в эфир', async ({ page }) => {
  await openVerse(page, 'ин 3 16')
  const nothingOnAir = async () => {
    await page.waitForTimeout(200)
    await expect(live(page)).toContainText('пусто')
    await expect(preview(page)).toContainText('От Иоанна 3:16')
  }

  // Кнопка, на которую пришли с клавиатуры: Space нажимает её саму
  await setlist(page).getByTitle('Добавить текущий материал').focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(setlist(page).getByRole('button', { name: 'Добавить' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(setlist(page).getByRole('listitem')).toHaveCount(1)
  await nothingOnAir()

  // Разделитель с клавиатуры: стрелка меняет ширину, а не слайд
  const separator = page.getByRole('separator', { name: 'Ширина библиотеки' })
  await separator.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(separator).toBeFocused()
  const before = await separator.getAttribute('aria-valuenow')
  await page.keyboard.press('ArrowLeft')
  await expect(separator).not.toHaveAttribute('aria-valuenow', before!)
  await nothingOnAir()

  // Панель открыта мышью: клавиши остаются у неё, Esc её закрывает
  await page.getByRole('button', { name: 'Настройки проекции' }).click()
  const settings = page.getByRole('group', { name: 'Настройки проекции' })
  await page.keyboard.press('ArrowRight')
  await nothingOnAir()
  const slider = settings.getByRole('slider', { name: 'Масштаб шрифта' })
  await slider.click()
  const scale = await slider.inputValue()
  await page.keyboard.press('ArrowRight')
  await expect(slider).not.toHaveValue(scale)
  await page.keyboard.press('Space')
  await nothingOnAir()
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)

  // Список переводов, открытый мышью, выбирается стрелками
  await page.getByRole('combobox', { name: /Перевод: RST/ }).click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  await expect(page.getByRole('listbox', { name: 'Перевод' })).toHaveCount(0)
  await nothingOnAir()

  // Диалог заметки: клавиши не доходят до эфира и без фокуса в поле
  await setlist(page).getByRole('button', { name: 'Создать заметку' }).click()
  const dialog = page.getByRole('dialog', { name: 'Новая заметка' })
  await page.keyboard.press('Space')
  await dialog.getByText('Новая заметка').click()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowRight')
  await dialog.getByLabel('Текст').click()
  await page.keyboard.type('два слова')
  await expect(dialog.getByLabel('Текст')).toHaveValue('два слова')
  await nothingOnAir()
  await dialog.getByRole('button', { name: 'Отмена' }).click()

  // Забытая панель закрывается уходом в поиск и не держит Space
  await page.getByRole('button', { name: 'Настройки проекции' }).click()
  await openVerse(page, 'ин 3 18')
  await expect(settings).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(live(page)).toContainText('От Иоанна 3:18')
})

test('песни по названию выше стихов, Enter открывает первую', async ({ page }) => {
  await search(page).fill('великий бог')
  const listbox = page.getByRole('listbox', { name: 'Результаты поиска' })
  const options = listbox.getByRole('option')
  await expect(listbox).toContainText('Найдено в Библии', { timeout: 30_000 })
  await expect(options.first()).toContainText(/великий бог/i)
  await expect(options.first()).toBeInViewport()

  // Не больше трёх песен, сразу под ними без прокрутки — стихи
  await expect(options.nth(2)).toContainText('№')
  await expect(options.nth(3)).toContainText('Псалтирь 94:3')
  await expect(options.nth(3)).toBeInViewport({ ratio: 1 })
  await expect(listbox).toContainText('Ещё песни')

  // Порядок на экране и номера для ARIA совпадают
  const ids = await options.evaluateAll((els) => els.map((el) => el.id))
  expect(ids).toEqual(ids.map((_, i) => `omni-opt-${i}`))
  await page.keyboard.press('ArrowDown')
  await expect(search(page)).toHaveAttribute('aria-activedescendant', 'omni-opt-0')
  await expect(options.first()).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowUp') // с первой — по кругу на последнюю
  await expect(options.last()).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowDown')

  // Ctrl+Enter песню в эфир не отправляет — только открывает
  await page.keyboard.press('Control+Enter')
  await expect(preview(page)).toContainText(/великий бог/i)
  await expect(page.getByText(/· \d+ слайдов/)).toBeVisible()
  await expect(live(page)).toContainText('пусто')

  await search(page).fill('великий бог')
  await expect(options.first()).toContainText(/великий бог/i)
  await page.keyboard.press('Enter')
  await expect(preview(page)).toContainText(/великий бог/i)
  await expect(preview(page)).not.toContainText('Псал')

  // Точная ссылка по-прежнему первая и уходит в эфир по Ctrl+Enter
  await search(page).fill('ин 3 16')
  await expect(options.first()).toContainText('От Иоанна 3:16')
  await page.keyboard.press('Control+Enter')
  await expect(live(page)).toContainText('От Иоанна 3:16')
})

test('стих по тексту виден сразу, даже если так же названа песня', async ({ page }) => {
  await search(page).fill('ибо так возлюбил')
  const options = page.getByRole('listbox', { name: 'Результаты поиска' }).getByRole('option')
  const verse = options.filter({ hasText: 'От Иоанна 3:16' })
  await expect(verse).toBeInViewport({ ratio: 1, timeout: 30_000 })
  await expect(options.first()).toContainText('Ибо так возлюбил Бог этот мир')
  await expect(options.first()).toBeInViewport({ ratio: 1 })
  await verse.click()
  await expect(preview(page)).toContainText('От Иоанна 3:16')
})
