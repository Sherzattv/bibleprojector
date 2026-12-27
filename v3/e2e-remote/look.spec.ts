import { expect, test, type Page } from '@playwright/test'
import { BACKGROUNDS, PALETTES } from '../src/lib/backgrounds/catalog'
import { mainButton, openPhone, ready, scan, searchAndShow } from './helpers'

/** Всё оформление с телефона: живые фоны, палитры и переходы на полном экране */
test.setTimeout(120_000)

interface Got {
  background: { preset: string; palette: string }
  layout: string
  transition: string
  transitionMs: number
}

/** Полный экран; маленькое окно, чтобы программный WebGL успевал рисовать */
async function openFullScreen(page: Page): Promise<() => Got | undefined> {
  let settings: Got | undefined
  page.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      const text = payload.toString()
      if (text[0] === '{') settings = JSON.parse(text).air?.settings ?? settings
    }),
  )
  await page.goto('/tv/#full')
  await expect(page.getByRole('main', { name: 'Экран проектора' })).toBeAttached({ timeout: 20_000 })
  await expect(page.locator('#qr')).toHaveAttribute('data-url', /\/p\/#/)
  return () => settings
}

/** Средний цвет экрана проектора: по картинке, а не по коду */
async function average(page: Page): Promise<number[]> {
  const shot = (await page.screenshot()).toString('base64')
  return page.evaluate(async (data) => {
    const img = new Image()
    img.src = `data:image/png;base64,${data}`
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, 1, 1)
    return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
  }, shot)
}

test('все живые фоны, палитры и переходы выбираются с телефона и доходят до экрана', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 } })
  const screen = await context.newPage()
  const errors: string[] = []
  screen.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  const settings = await openFullScreen(screen)
  const { page } = await openPhone(browser, await scan(screen))
  await ready(page)
  await searchAndShow(page, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await expect(screen.getByRole('main')).toContainText('Ибо так возлюбил')

  await page.getByRole('button', { name: 'Вид', exact: true }).tap()
  const look = page.getByRole('dialog', { name: 'Вид экрана' })
  // Экран полный — жаловаться не на что
  await expect(look).not.toContainText('неподвижный')

  // Место текста: сверху его не закроют головы
  const verse = screen.locator('main .text-balance')
  await look.getByRole('button', { name: 'Сверху широко' }).tap()
  await expect.poll(() => settings()?.layout).toBe('top')
  await expect.poll(async () => (await verse.boundingBox())!.y).toBeLessThan(36)
  await look.getByRole('button', { name: 'По центру' }).tap()
  await expect.poll(() => settings()?.layout).toBe('full')

  const live = BACKGROUNDS.filter((b) => b.kind === 'shader' || b.kind === 'particles')
  expect(live).toHaveLength(16)
  for (const b of live) {
    await look.getByRole('button', { name: b.name, exact: true }).tap()
    await expect.poll(() => settings()?.background.preset, { message: b.name }).toBe(b.id)
    const canvas = screen.locator('main canvas').nth(b.kind === 'shader' ? 0 : 1)
    await expect(canvas, b.name).toBeVisible()
    // Фон действительно нарисован: шейдер, который не собрался, дал бы чёрное поле
    await expect
      .poll(
        () =>
          canvas.evaluate((el: HTMLCanvasElement) => {
            // Кадр WebGL читается только сразу после отрисовки
            return new Promise<number>((resolve) =>
              requestAnimationFrame(() => {
                const probe = document.createElement('canvas')
                probe.width = 32
                probe.height = 18
                const ctx = probe.getContext('2d')!
                ctx.drawImage(el, 0, 0, 32, 18)
                const px = ctx.getImageData(0, 0, 32, 18).data
                resolve(Math.max(...px.filter((_, i) => i % 4 !== 3)))
              }),
            )
          }),
        { message: `${b.name}: фон нарисован`, timeout: 10_000 },
      )
      .toBeGreaterThan(12)
  }

  // Палитры: у каждой свой цвет на экране
  await look.getByRole('button', { name: 'Mesh-градиент', exact: true }).tap()
  const seen: string[] = []
  for (const p of PALETTES) {
    await look.getByRole('button', { name: `Цвета: ${p.name}` }).tap()
    await expect.poll(() => settings()?.background.palette).toBe(p.id)
    // Палитра перетекает плавно
    await screen.waitForTimeout(1500)
    seen.push((await average(screen)).map((c) => Math.round(c / 3)).join())
  }
  expect(new Set(seen).size, seen.join(' | ')).toBe(PALETTES.length)

  // Переходы: на экране играет именно выбранный
  await look.getByRole('button', { name: 'Чёрный', exact: true }).tap()
  await look.getByLabel('Длительность').fill('1600')
  const close = () => page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).tap()
  for (const [name, id, sign] of [
    ['Плавно', 'fade', 'opacity'],
    ['Из размытия', 'blur', 'filter'],
    ['По строкам', 'lines', 'transform'],
    ['Подъём', 'rise', 'transform'],
    ['Резко', 'cut', null],
  ] as const) {
    await look.getByRole('button', { name, exact: true }).tap()
    await expect.poll(() => settings()?.transition).toBe(id)
    await close()
    await screen.evaluate(() => {
      const w = window as unknown as { __played: string[] }
      w.__played = []
      const look = () => {
        for (const a of document.querySelector('main')!.getAnimations({ subtree: true })) {
          for (const k of (a.effect as KeyframeEffect).getKeyframes()) w.__played.push(...Object.keys(k))
        }
      }
      new MutationObserver(() => requestAnimationFrame(look)).observe(document.querySelector('main')!, {
        childList: true,
        subtree: true,
      })
    })
    const before = await screen.getByRole('main').textContent()
    await mainButton(page).tap()
    await expect(screen.getByRole('main')).not.toHaveText(before!)
    if (sign) {
      expect(settings()?.transitionMs).toBe(1600)
      await expect.poll(() => screen.evaluate(() => (window as unknown as { __played: string[] }).__played)).toContain(sign)
    } else {
      await screen.waitForTimeout(300)
      const played = await screen.evaluate(() => (window as unknown as { __played: string[] }).__played)
      expect(played.filter((k) => k === 'filter' || k === 'transform')).toEqual([])
    }
    await screen.waitForTimeout(sign ? 1900 : 0)
    await page.getByRole('button', { name: 'Вид', exact: true }).tap()
  }
  expect(errors).toEqual([])
})

test('экран не тянет живой фон — фон замирает, а телефон говорит почему', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 } })
  const screen = await context.newPage()
  // Слабый телевизор: кадр раз в 120 мс, пока рисуется полный экран
  await screen.addInitScript(() => {
    const w = window as unknown as { __weak: boolean }
    w.__weak = true
    const real = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (cb) =>
      w.__weak ? (setTimeout(() => cb(performance.now()), 120) as unknown as number) : real(cb)
  })
  await screen.goto('/tv/')
  await expect(screen.getByRole('main', { name: 'Экран проектора' })).toBeAttached({ timeout: 20_000 })
  await expect(screen.locator('#qr')).toHaveAttribute('data-url', /\/p\/#/)
  const { page } = await openPhone(browser, await scan(screen))
  await ready(page)
  await searchAndShow(page, 'ин 3 16', /^Показать: От Иоанна 3:16/)
  await page.getByRole('button', { name: 'Вид', exact: true }).tap()
  const look = page.getByRole('dialog', { name: 'Вид экрана' })
  await look.getByRole('button', { name: 'Шёлк', exact: true }).tap()

  // Слайд при этом не пропадает
  await expect(look).toContainText('Экран не тянет живой фон', { timeout: 30_000 })
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')
  await expect(screen.locator('main')).toHaveCount(0)

  // Экран запомнил это и после перезагрузки сразу открывается простым
  await screen.reload()
  await expect(screen.locator('#view')).toContainText('Ибо так возлюбил')
  await expect(look).toContainText('Экран не тянет живой фон')

  // Оператор просит попробовать ещё раз
  await screen.evaluate(() => ((window as unknown as { __weak: boolean }).__weak = false))
  await look.getByRole('button', { name: 'Попробовать живой фон' }).tap()
  await expect(screen.getByRole('main', { name: 'Экран проектора' })).toContainText('Ибо так возлюбил', { timeout: 20_000 })
  await expect(look).not.toContainText('неподвижный')
})
