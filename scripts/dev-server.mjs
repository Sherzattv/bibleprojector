/**
 * wrangler dev на уже собранном dist/ — общий для дымового теста
 * (smoke-serve.mjs), браузерных тестов телефона (v3/e2e-remote) и ручной
 * проверки. Аккаунт Cloudflare не нужен: всё работает локально.
 *
 * Запуск руками: `node scripts/dev-server.mjs [порт] [--lan] [--fresh]`. С --lan
 * сервер виден в локальной сети: экран открывают на компьютере, пульт — на
 * телефоне. С --fresh забывает комнаты прошлых запусков.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Старт wrangler dev тянет за собой скачивание/запуск workerd, на холодной
// CI-машине это заметно дольше локального запуска.
const READY_TIMEOUT_MS = 120_000;
const READY_POLL_MS = 250;

/** Убирает //- и /* *\/-комментарии, не трогая их внутри строковых литералов. */
function stripJsoncComments(input) {
  let out = '';
  let inString = false;
  let inLine = false;
  let inBlock = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    const n = input[i + 1];
    if (inLine) {
      if (c === '\n') {
        inLine = false;
        out += c;
      }
      continue;
    }
    if (inBlock) {
      if (c === '*' && n === '/') {
        inBlock = false;
        i++;
      }
      continue;
    }
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }
    if (c === '/' && n === '/') {
      inLine = true;
      i++;
      continue;
    }
    if (c === '/' && n === '*') {
      inBlock = true;
      i++;
      continue;
    }
    out += c;
  }
  return out;
}

/**
 * Готовит конфиг для dev-сервера на основе настоящего wrangler.jsonc.
 *
 * Единственное отличие от боевого конфига — выброшенная секция "build":
 * `wrangler dev` выполняет build.command сам, а там `npm run build`, который
 * сносит dist/, делает `npm ci --prefix v3` и пересобирает приложение. В CI
 * сборка уже прошла шагом раньше, повторять её незачем (плюс watcher wrangler
 * перезапускал бы её на каждое изменение файлов). Секция "assets" —
 * html_handling, not_found_handling и run_worker_first, ради которых всё и
 * затевалось, — копируется как есть, поэтому тестируется именно боевая
 * конфигурация.
 *
 * Файл перезаписывается на каждом запуске. Руками его переиспользовать не
 * стоит: `wrangler dev -c .wrangler/<имя>.config.json` поднимет конфиг от
 * прошлого прогона (например, от намеренно сломанного при проверке самого
 * теста) и покажет поведение, которого в wrangler.jsonc нет.
 */
function writeDevConfig(name) {
  const src = join(ROOT, 'wrangler.jsonc');
  const cfg = JSON.parse(stripJsoncComments(readFileSync(src, 'utf8')));
  delete cfg.build;
  delete cfg.$schema; // путь относительный, а конфиг переезжает в .wrangler/
  // Конфиг лежит не в корне, поэтому относительные пути разворачиваем
  if (cfg.main) cfg.main = resolve(ROOT, cfg.main);
  if (cfg.assets?.directory) cfg.assets.directory = resolve(ROOT, cfg.assets.directory);
  const dest = join(ROOT, '.wrangler', `${name}.config.json`);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, JSON.stringify(cfg, null, 2));
  return { dest, assets: cfg.assets };
}

async function waitForServer(child, base, port) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`wrangler dev завершился с кодом ${child.exitCode} ещё до готовности порта`);
    }
    try {
      // Сам код ответа не важен: важно, что порт принимает соединения.
      await fetch(base + '/', { signal: AbortSignal.timeout(2_000) });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, READY_POLL_MS));
    }
  }
  throw new Error(`порт ${port} не ответил за ${READY_TIMEOUT_MS / 1000} с`);
}

/**
 * Поднять сервер и дождаться, пока он отвечает. name — имя временного конфига;
 * fresh — начать с пустого хранилища: счётчик неверных кодов от прошлого
 * прогона иначе запрёт и этот.
 */
export async function startDevServer({ port, name, ip = '127.0.0.1', fresh = false, onLog = () => {} }) {
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/index.html не найден — сначала выполните `npm run build`.');
  }
  const { dest: configPath, assets } = writeDevConfig(name);
  // Комнаты в своей папке: прогоны не видят чужих комнат
  const state = join(ROOT, '.wrangler', `${name}-state`);
  if (fresh) rmSync(state, { recursive: true, force: true });
  const child = spawn(
    'npx',
    [
      'wrangler',
      'dev',
      '--config',
      configPath,
      '--ip',
      ip,
      '--port',
      String(port),
      // Свой порт отладчика: иначе два сервера рядом дерутся за 9229
      '--inspector-port',
      String(port + 1000),
      '--persist-to',
      state,
      // Никаких обращений к аккаунту Cloudflare: тест должен идти на форке и без секретов.
      '--local',
      '--show-interactive-dev-session=false',
    ],
    {
      cwd: ROOT,
      // Своя группа процессов: wrangler порождает workerd, и убивать надо всё
      // дерево, иначе порт остаётся занятым и следующий прогон падает.
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
    },
  );
  const log = [];
  const take = (b) => {
    log.push(b.toString());
    onLog(b.toString());
  };
  child.stdout.on('data', take);
  child.stderr.on('data', take);

  const kill = (signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      /* уже мёртв */
    }
  };
  // workerd на SIGTERM отвечает не всегда, а оставшись, держит порт: следующий
  // прогон молча попал бы в полумёртвый сервер. На выходе добиваем наверняка.
  const stop = () => kill('SIGTERM');
  process.on('exit', () => kill('SIGKILL'));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      stop();
      setTimeout(() => process.exit(130), 1000);
    });
  }

  const base = `http://127.0.0.1:${port}`;
  try {
    await waitForServer(child, base, port);
  } catch (err) {
    stop();
    throw new Error(`${err.message}\n--- вывод wrangler ---\n${log.join('').slice(-4000)}`);
  }
  return { base, assets, stop, log };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lan = process.argv.includes('--lan');
  const port = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 8791);
  startDevServer({
    port,
    name: `dev-${port}`,
    ip: lan ? '0.0.0.0' : '127.0.0.1',
    fresh: process.argv.includes('--fresh'),
    onLog: (text) => process.stdout.write(text),
  }).then(
    ({ base }) => console.log(`\nЭкран: ${base}/tv\n`),
    (err) => {
      console.error(err.message);
      process.exit(1);
    },
  );
}
