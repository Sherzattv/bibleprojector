import { defineConfig, devices } from '@playwright/test'

const port = 4176
const baseURL = `http://127.0.0.1:${port}`
/** Телефон и экран связывает Worker — для них поднимаем настоящий wrangler dev */
const remotePort = 8792
const remoteURL = `http://127.0.0.1:${remotePort}`

export default defineConfig({
  outputDir: 'test-results/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    // Браузер уже есть на машине (контейнер, CI без `playwright install`)
    launchOptions: { executablePath: process.env.PW_CHROMIUM || undefined },
  },
  projects: [
    {
      name: 'chromium',
      testDir: './e2e',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'remote',
      testDir: './e2e-remote',
      use: { ...devices['Desktop Chrome'], baseURL: remoteURL },
    },
  ],
  webServer: [
    {
      command: `npm run preview -- --host 127.0.0.1 --port ${port}`,
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `node ../scripts/dev-server.mjs ${remotePort} --fresh`,
      url: `${remoteURL}/api/health`,
      reuseExistingServer: !process.env.CI,
      // Иначе Playwright убивает обёртку мгновенно, а wrangler остаётся жить
      gracefulShutdown: { signal: 'SIGTERM', timeout: 4000 },
      timeout: 120_000,
    },
  ],
})
