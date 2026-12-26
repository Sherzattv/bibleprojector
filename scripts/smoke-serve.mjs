#!/usr/bin/env node
/**
 * Дымовой тест раздачи собранного dist/ через настоящий edge-роутер.
 *
 * Зачем отдельный тест: `wrangler deploy --dry-run` в CI не обслуживает ни
 * одного HTTP-запроса — он валидирует конфиг и выходит. А html_handling и
 * not_found_handling это поведение роутера ВО ВРЕМЯ запроса: статически они
 * не проверяются никак. Именно поэтому баг с html_handling:"none" (когда
 * "/app/" не находил dist/app/index.html и уходил в not_found_handling,
 * отдавая лендинг вместо приложения) спокойно прошёл CI.
 *
 * Тест поднимает `wrangler dev` на уже собранном dist/ и дёргает реальные
 * URL. Запускать после `npm run build`:
 *
 *     npm run build && npm run smoke
 *
 * Порт: SMOKE_PORT (по умолчанию 8790 — 8788 занят ручным preview).
 */

import { startDevServer } from './dev-server.mjs';

const PORT = Number(process.env.SMOKE_PORT || 8790);
const BASE = `http://127.0.0.1:${PORT}`;

const REQUEST_TIMEOUT_MS = 20_000;

// Маркеры выбраны так, чтобы отличать лендинг от приложения по телу ответа.
// Лендинг: фраза из <p class="lead"> в site/index.html.
// Приложение: точка монтирования Svelte из v3/index.html.
const LANDING_MARKER = 'Бесплатный пульт для служения';
const APP_MARKER = '<div id="app">';
const NOT_FOUND_MARKER = 'Такой страницы здесь нет'; // из site/404.html

const failures = [];
const passes = [];

function fail(name, detail) {
  failures.push(`${name}\n      ${detail}`);
  console.log(`  FAIL  ${name}`);
  console.log(`        ${detail}`);
}

function pass(name, detail) {
  passes.push(name);
  console.log(`  ok    ${name}${detail ? `  (${detail})` : ''}`);
}

async function get(path) {
  const res = await fetch(BASE + path, {
    redirect: 'follow',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return { status: res.status, type: res.headers.get('content-type') || '', body: await res.text() };
}

/**
 * @param {object} spec
 * @param {string} spec.path            запрашиваемый путь
 * @param {number} spec.status          ожидаемый HTTP-код
 * @param {string} [spec.type]          подстрока, которая должна быть в Content-Type
 * @param {string[]} [spec.contains]    подстроки, которые обязаны быть в теле
 * @param {string[]} [spec.notContains] подстроки, которых в теле быть не должно
 * @param {string} [spec.why]           что именно ломается, если проверка упала
 */
async function expect({ path, status, type, contains = [], notContains = [], why }) {
  const name = `${path} → ${status}`;
  let res;
  try {
    res = await get(path);
  } catch (err) {
    fail(name, `запрос не выполнился: ${err.message}`);
    return;
  }

  const problems = [];
  if (res.status !== status) problems.push(`код ${res.status}, ожидался ${status}`);
  if (type && !res.type.includes(type)) problems.push(`Content-Type "${res.type}", ожидался с "${type}"`);
  for (const needle of contains) {
    if (!res.body.includes(needle)) problems.push(`в теле нет "${needle}"`);
  }
  for (const needle of notContains) {
    if (res.body.includes(needle)) problems.push(`в теле есть лишнее "${needle}"`);
  }

  if (problems.length) fail(name, problems.join('; ') + (why ? ` — ${why}` : ''));
  else pass(name, res.type.split(';')[0]);
}

async function main() {
  let server;
  try {
    server = await startDevServer({ port: PORT, name: 'smoke' });
  } catch (err) {
    console.error(`Не удалось поднять wrangler dev: ${err.message}`);
    process.exit(1);
  }
  const { stop } = server;
  console.log(`Конфиг раздачи под тестом: ${JSON.stringify(server.assets, null, 2)}`);

  console.log(`\nДымовой тест раздачи на ${BASE}\n`);

  // 1. Лендинг в корне.
  await expect({
    path: '/',
    status: 200,
    type: 'text/html',
    contains: [LANDING_MARKER],
  });

  // 2. Приложение по /app/ — и это НЕ лендинг.
  //    Падает при html_handling:"none": каталог не резолвится в index.html,
  //    запрос уходит в not_found_handling и возвращает корневую страницу.
  await expect({
    path: '/app/',
    status: 200,
    type: 'text/html',
    contains: [APP_MARKER, '/app/assets/'],
    notContains: [LANDING_MARKER],
    why: 'по /app/ отдаётся лендинг вместо приложения (проверьте html_handling)',
  });

  // 3. Данные приложения отдаются как JSON, а не как HTML.
  await expect({
    path: '/app/data/manifest.json',
    status: 200,
    type: 'application/json',
    notContains: [LANDING_MARKER],
  });

  // 4. Отсутствующие пути — честный 404 с нашей страницей.
  //    Падает при not_found_handling:"single-page-application": там 200 + HTML.
  for (const missing of [
    '/no-such-page-smoke-test',
    '/app/data/no-such-file.json', // 200+HTML тут отравлял бы клиентский кэш
    '/app/assets/no-such-chunk.js', // 200+HTML тут ломал бы strict-MIME → белый экран
  ]) {
    await expect({
      path: missing,
      status: 404,
      notContains: [LANDING_MARKER],
      why: 'несуществующий путь отдаётся как 200 (проверьте not_found_handling)',
    });
  }

  // 5. Кастомная страница 404 реально доезжает в dist/ и используется.
  await expect({
    path: '/no-such-page-smoke-test',
    status: 404,
    type: 'text/html',
    contains: [NOT_FOUND_MARKER],
    why: 'site/404.html не попал в dist/ или not_found_handling ≠ "404-page"',
  });

  // 6. Служебные файлы лендинга не должны были пострадать от смены роутинга.
  await expect({ path: '/robots.txt', status: 200, type: 'text/plain' });
  await expect({ path: '/sitemap.xml', status: 200, type: 'xml' });
  await expect({ path: '/llms.txt', status: 200, type: 'text/plain' });

  // 7. Превью для соцсетей: файл на месте и с правильным типом.
  await expect({ path: '/og-image.png', status: 200, type: 'image/png' });

  stop();

  console.log('');
  if (failures.length) {
    console.error(`Провалено ${failures.length} из ${failures.length + passes.length}:`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`Все ${passes.length} проверок пройдены.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
