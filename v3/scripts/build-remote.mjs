/**
 * Сборка страниц для телефона и экрана поверх собранного приложения:
 *   dist/p/   — пульт на телефоне (Svelte)
 *   dist/tv/  — экран: один HTML с оболочкой под старые браузеры внутри и
 *               полный экран отдельными файлами рядом
 *
 * Это отдельные сборки, а не страницы приложения: Service Worker приложения
 * отвечает за всё внутри /app/, и телефон, на котором когда-то открывали
 * обычный пульт, получил бы по ссылке из QR-кода старую оболочку из кэша.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { build } from 'vite'

const v3 = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(v3, process.argv[2] ?? '../dist')
const { version } = JSON.parse(readFileSync(join(v3, 'package.json'), 'utf8'))

/** Движок LG webOS 4 (2018); у Samsung 2018 года — 56. Ниже ES2015 не опускаемся */
const OLD_TV = ['es2015', 'chrome53']

function commit() {
  const fromCI = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA
  if (fromCI) return fromCI.slice(0, 7)
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      cwd: v3,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return 'dev'
  }
}

const define = {
  __APP_VERSION__: JSON.stringify(version),
  __BUILD_COMMIT__: JSON.stringify(commit()),
}
const svelteApp = [svelte({ configFile: false, preprocess: vitePreprocess({ script: true }) }), tailwindcss()]
const common = { configFile: false, publicDir: false, logLevel: 'warn', define }

/** Имя собранного файла по расширению */
const fileOf = (result, ext) => {
  const { output } = Array.isArray(result) ? result[0] : result
  const file = output.find((f) => f.fileName.endsWith(ext) && (ext !== '.js' || f.isEntry))
  if (!file) throw new Error(`В сборке нет файла ${ext}`)
  return file
}

rmSync(join(dist, 'p'), { recursive: true, force: true })
rmSync(join(dist, 'tv'), { recursive: true, force: true })

// ── Телефон ──
await build({
  ...common,
  root: join(v3, 'src/phone'),
  base: '/p/',
  plugins: svelteApp,
  worker: { format: 'es' },
  build: { outDir: join(dist, 'p'), emptyOutDir: true, rolldownOptions: { checks: { pluginTimings: false } } },
})

// ── Полный экран ──
const full = await build({
  ...common,
  root: v3,
  base: '/tv/',
  plugins: svelteApp,
  build: {
    outDir: join(dist, 'tv'),
    emptyOutDir: true,
    rolldownOptions: {
      input: join(v3, 'src/tv/full.ts'),
      output: { entryFileNames: 'full-[hash].js', assetFileNames: 'full-[hash][extname]' },
    },
  },
})

// ── Оболочка и простой экран: один файл внутри HTML ──
const shell = await build({
  ...common,
  root: v3,
  plugins: [],
  define: {
    ...define,
    __FULL_JS__: JSON.stringify(`/tv/${fileOf(full, '.js').fileName}`),
    __FULL_CSS__: JSON.stringify(`/tv/${fileOf(full, '.css').fileName}`),
  },
  build: {
    write: false,
    target: OLD_TV,
    lib: { entry: join(v3, 'src/tv/shell.ts'), formats: ['iife'], name: 'bpScreen' },
  },
})
const code = fileOf(shell, '.js').code.replace(/<\/script/gi, '<\\/script')
const html = readFileSync(join(v3, 'src/tv/tv.html'), 'utf8')
mkdirSync(join(dist, 'tv'), { recursive: true })
const css = readFileSync(join(v3, 'src/tv/simple-view.css'), 'utf8')
writeFileSync(
  join(dist, 'tv/index.html'),
  html.replace('/*SIMPLE*/', () => css).replace('/*SHELL*/', () => code),
)
console.log(`Экран: ${Math.round((html.length + code.length) / 1024)} КБ, телефон и полный экран собраны`)
