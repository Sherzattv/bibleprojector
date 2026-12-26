import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import type { Plugin } from 'vite'

/**
 * demo-data.json создаёт сборка, в чистой копии репозитория его нет. Тестам он
 * не нужен, но в окружении jsdom Vite ищет файл ещё при разборе импорта.
 * Подменяем всегда, а не только когда файла нет: иначе тесты проходят на
 * машине, где проект уже собирали, и падают в CI.
 */
function demoDataStub(): Plugin {
  const resolved = '\0demo-data-stub'
  return {
    name: 'bp3-demo-data-stub',
    enforce: 'pre',
    resolveId: (source) => (source.endsWith('/demo-data.json') ? resolved : null),
    load: (source) => (source === resolved ? 'export default {}' : null),
  }
}

// Отдельный конфиг: svelte-плагин нужен, чтобы runes ($state)
// работали в .svelte.ts-модулях; tailwind и singlefile в тестах не нужны.
export default defineConfig({
  // Те же константы, что подставляет сборка: без них любой тест,
  // затянувший компонент с версией в шапке, падал бы на ReferenceError
  define: {
    __APP_VERSION__: JSON.stringify('0.0.0-test'),
    __BUILD_COMMIT__: JSON.stringify('test'),
  },
  plugins: [demoDataStub(), svelte()],
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
  resolve: {
    conditions: ['browser'],
  },
})
