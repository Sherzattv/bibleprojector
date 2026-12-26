import { devices, expect, type Browser, type Page, type ViewportSize, type WebSocketRoute } from '@playwright/test'
import jsQR from 'jsqr'

/** Экран: своё окно, свой профиль — как отдельный телевизор */
export async function openScreen(browser: Browser, hash = '#simple'): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  await page.goto(`/tv/${hash}`)
  await expect(page.locator('#qr')).toHaveAttribute('data-url', /\/p\/#/)
  return page
}

/** Прочитать QR-код с картинки — ровно так, как его видит камера */
export async function scan(page: Page, selector = '#qr'): Promise<string> {
  const shot = (await page.locator(selector).screenshot()).toString('base64')
  const image = await page.evaluate(async (data) => {
    const img = new Image()
    img.src = `data:image/png;base64,${data}`
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const { data: pixels } = ctx.getImageData(0, 0, img.width, img.height)
    return { pixels: Array.from(pixels), width: img.width, height: img.height }
  }, shot)
  // jsQR вытянет и чёрное на тёмном, а камера — нет: подложка обязана быть белой
  // Точка чуть внутри поля: сам край снимка бывает дробным
  const margin = (6 * image.width + 6) * 4
  expect(Math.min(...image.pixels.slice(margin, margin + 3)), 'QR-код на белом поле').toBeGreaterThan(240)
  const code = jsQR(new Uint8ClampedArray(image.pixels), image.width, image.height)
  expect(code, 'QR-код должен читаться').not.toBeNull()
  return code!.data
}

export interface Phone {
  page: Page
  /** Оборвать связь: сокет рвётся, новые не открываются */
  cut: () => void
  restore: () => void
}

/**
 * Телефон: чистый профиль, касания, размер телефона.
 * fullSearch — разрешить фоновую загрузку полных баз (сотни мегабайт памяти на
 * каждый телефон). Нужна там, где проверяется поиск по словам; всё остальное
 * обязано работать и без неё.
 */
export async function openPhone(
  browser: Browser,
  url: string,
  { viewport, fullSearch = false }: { viewport?: ViewportSize; fullSearch?: boolean } = {},
): Promise<Phone> {
  const { defaultBrowserType: _, ...pixel } = devices['Pixel 7']
  const context = await browser.newContext({ ...pixel, ...(viewport ? { viewport } : {}) })
  const page = await context.newPage()
  if (!fullSearch) {
    await page.route(/\/app\/data\/(songs|rst|nrt|ktb|kyb)[a-z_]*\.json$/, (route) => route.abort())
  }
  const live = new Set<WebSocketRoute>()
  let down = false
  await page.routeWebSocket(/\/api\/room\//, (ws) => {
    if (down) return void ws.close({ code: 3000 })
    ws.connectToServer()
    live.add(ws)
  })
  await page.goto(url)
  return {
    page,
    cut() {
      down = true
      for (const ws of live) void ws.close({ code: 3000 })
      live.clear()
    },
    restore() {
      down = false
    },
  }
}

export const ready = (page: Page) =>
  expect(page.getByRole('navigation', { name: 'Разделы' })).toBeVisible({ timeout: 15_000 })

export const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Разделы' }).getByRole('button', { name }).tap()

/** Большая кнопка внизу: «Показать», «Дальше», «Вернуть картинку»… */
export const mainButton = (page: Page) => page.getByTestId('main-action')

export const onAir = (page: Page) => page.getByRole('status', { name: 'Что на экране' })

/** Найти и сразу вывести на экран: набрать и одно касание */
export async function searchAndShow(page: Page, query: string, result: RegExp) {
  await tab(page, 'Поиск')
  await page.getByLabel('Стих, песня или текст').fill(query)
  await page.getByRole('button', { name: result }).first().tap()
}
