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
 * С появлением Worker'а (worker/) добавилось третье поведение времени запроса:
 * run_worker_first. Он решает, какие адреса тратят дневной лимит вызовов, а
 * какие отдаются как статика — бесплатно и без лимита. Тест проверяет и это, и
 * саму связь: экран открывает комнату, телефон входит по коду, слайд доходит.
 *
 * Тест поднимает `wrangler dev` на уже собранном dist/ и дёргает реальные
 * URL. Запускать после `npm run build`:
 *
 *     npm run build && npm run smoke
 *
 * Порт: SMOKE_PORT (по умолчанию 8790 — 8788 занят ручным preview).
 */

import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, startDevServer } from './dev-server.mjs';

const PORT = Number(process.env.SMOKE_PORT || 8790);
const BASE = `http://127.0.0.1:${PORT}`;

const REQUEST_TIMEOUT_MS = 20_000;

// Маркеры выбраны так, чтобы отличать лендинг от приложения по телу ответа.
// Лендинг: фраза из <p class="lead"> в site/index.html.
// Приложение: точка монтирования Svelte из v3/index.html.
const LANDING_MARKER = 'Бесплатный пульт для служения';
const APP_MARKER = '<div id="app">';
const NOT_FOUND_MARKER = 'Такой страницы здесь нет'; // из site/404.html
// Экран: шапка служебной панели из v3/src/tv/tv.html. Пульт: v3/src/phone/index.html.
const SCREEN_MARKER = 'id="qr"';
const PHONE_MARKER = 'Открываем пульт…';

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
  return {
    status: res.status,
    type: res.headers.get('content-type') || '',
    cache: res.headers.get('cache-control') || '',
    url: res.url,
    body: await res.text(),
  };
}

/**
 * @param {object} spec
 * @param {string} spec.path            запрашиваемый путь
 * @param {number} spec.status          ожидаемый HTTP-код
 * @param {string} [spec.type]          подстрока, которая должна быть в Content-Type
 * @param {string[]} [spec.contains]    подстроки, которые обязаны быть в теле
 * @param {string[]} [spec.notContains] подстроки, которых в теле быть не должно
 * @param {string} [spec.cache]         подстрока, которая должна быть в Cache-Control
 * @param {string} [spec.why]           что именно ломается, если проверка упала
 */
async function expect({ path, status, type, cache, contains = [], notContains = [], why }) {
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
  if (cache && !res.cache.includes(cache)) problems.push(`Cache-Control "${res.cache}", ожидался с "${cache}"`);
  for (const needle of contains) {
    if (!res.body.includes(needle)) problems.push(`в теле нет "${needle}"`);
  }
  for (const needle of notContains) {
    if (res.body.includes(needle)) problems.push(`в теле есть лишнее "${needle}"`);
  }

  if (problems.length) fail(name, problems.join('; ') + (why ? ` — ${why}` : ''));
  else pass(name, res.type.split(';')[0]);
}

/** Условие, которое не сводится к одному запросу */
function check(name, ok, detail) {
  if (ok) pass(name);
  else fail(name, detail);
}

const id = (bytes) => randomBytes(bytes).toString('base64url');

/** Соединение с комнатой: копит сообщения и отдаёт нужное по типу */
function joinRoom(room, auth) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/room/${room}`, ['bp1', auth]);
  const got = [];
  let wake = () => {};
  const closed = new Promise((resolve) => (ws.onclose = (e) => resolve(e.code)));
  ws.onmessage = (e) => {
    got.push(e.data);
    wake();
  };
  const next = async (type) => {
    const deadline = Date.now() + REQUEST_TIMEOUT_MS;
    for (;;) {
      const at = got.findIndex((d) => (type === 'P' ? d === 'P' : d !== 'P' && JSON.parse(d).t === type));
      if (at >= 0) {
        const [data] = got.splice(at, 1);
        return data === 'P' ? data : JSON.parse(data);
      }
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`не дождались сообщения «${type}»`);
      await Promise.race([
        new Promise((r) => (wake = r)),
        new Promise((r) => setTimeout(r, Math.min(left, 500))),
        closed.then((code) => {
          throw new Error(`соединение закрыто с кодом ${code}, ждали «${type}»`);
        }),
      ]);
    }
  };
  return { ws, next, closed, send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) };
}

/** Экран, телефон и чужой: весь путь слайда через настоящий Durable Object */
async function checkRoom() {
  const room = id(16);
  const screen = joinRoom(room, `s.${id(16)}`);
  const { code } = await screen.next('room');
  check('комната: экран получает код', /^[\w-]{8}$/.test(code), `код "${code}"`);

  const key = id(16);
  const phone = joinRoom(room, `j.${key}.${code}`);
  const hi = await phone.next('hi');
  check('комната: телефон входит по коду хозяином', hi.owner === true, JSON.stringify(hi));
  check('комната: код исчез с экрана', (await screen.next('code')).code === null, 'код остался');

  phone.send({ t: 'put', n: 1, air: { content: { kind: 'slide', text: 'Проверка' }, settings: null }, session: null });
  const air = await screen.next('air');
  check('комната: слайд дошёл до экрана', air.air?.content?.text === 'Проверка', JSON.stringify(air));

  phone.send('p');
  check('комната: на ping отвечает сама платформа', (await phone.next('P')) === 'P', 'нет ответа');

  const stranger = joinRoom(room, `j.${id(16)}.${code}`);
  await stranger.next('wait');
  check('комната: второй по тому же коду ждёт разрешения', true);

  const lost = joinRoom(id(16), `k.${id(16)}`);
  check('комната: в несуществующую не войти', (await lost.closed) === 4404, 'впустили');
  for (const c of [screen, phone, stranger]) c.ws.close();
}

/** Шесть цифр с экрана: ведут туда же, куда QR, а перебор упирается в предел */
async function checkShort() {
  const room = id(16);
  const screen = joinRoom(room, `s.${id(16)}`);
  const { code } = await screen.next('room');
  const { short } = await screen.next('short');
  check('короткий код: экран получает шесть цифр', /^\d{6}$/.test(short), `код "${short}"`);

  const ask = (body, headers = {}) =>
    fetch(`${BASE}/api/code`, { method: 'POST', body, headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const right = await ask(short);
  const found = await right.json();
  check('короткий код: ведёт в ту же комнату', found.room === room && found.code === code, JSON.stringify(found));
  check('короткий код: чужому сайту отказ', (await ask(short, { origin: 'https://example.com' })).status === 403, 'ответили');

  const wrong = String((Number(short) + 1) % 1_000_000).padStart(6, '0');
  const statuses = [];
  for (let i = 0; i < 9; i++) statuses.push((await ask(wrong)).status);
  check('короткий код: перебор упирается в предел', statuses.join() === `${'404,'.repeat(8)}423`, statuses.join());
  screen.ws.close();
}

async function main() {
  let server;
  try {
    server = await startDevServer({ port: PORT, name: 'smoke', fresh: true });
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

  // 8. Экран и пульт на телефоне. Короткий адрес набирают на пульте телевизора.
  await expect({
    path: '/tv',
    status: 200,
    type: 'text/html',
    contains: [SCREEN_MARKER, 'bpBooted'],
    notContains: [LANDING_MARKER, '/*SHELL*/', '/*SIMPLE*/'],
    why: 'bibleprojector.kz/tv не открывает экран',
  });
  await expect({
    path: '/p/',
    status: 200,
    type: 'text/html',
    contains: [PHONE_MARKER, '/p/assets/'],
    notContains: [LANDING_MARKER],
    why: 'ссылка из QR-кода не открывает пульт',
  });
  const { body: tv } = await get('/tv');
  for (const file of new Set(tv.match(/\/tv\/full-[\w-]+\.(?:js|css)/g) ?? ['/tv/full-НЕТ-В-СТРАНИЦЕ.js'])) {
    await expect({ path: file, status: 200, cache: 'immutable', why: 'полный экран не загрузится' });
  }

  // 9. Базы частями: список свежий, сами части кэшируются навсегда.
  await expect({ path: '/app/data/parts.json', status: 200, type: 'application/json' });
  const [part] = readdirSync(join(ROOT, 'dist/app/data/parts'));
  await expect({ path: `/app/data/parts/${part}`, status: 200, type: 'application/json', cache: 'immutable' });
  const { cache: listCache } = await get('/app/data/parts.json');
  check('/app/data/parts.json не кэшируется навсегда', !listCache.includes('immutable'), listCache);
  await expect({ path: '/_headers', status: 404, why: 'файл правил раздаётся наружу' });

  // 10. Worker отвечает на свои адреса и только на них.
  await expect({ path: '/api/health', status: 200, type: 'application/json', contains: ['"ok":true'] });
  await expect({ path: '/api/nope', status: 404, type: 'application/json' });
  await expect({ path: `/api/room/${id(16)}`, status: 426, why: 'комната открылась без WebSocket' });
  for (const path of ['/tv/', '/p/']) {
    await expect({ path: `${path}no-such-file.js`, status: 404, notContains: [LANDING_MARKER] });
  }
  // Потерянные файлы приложения не должны доходить до Worker'а: это вызовы из
  // дневного лимита. В ответе разницы не видно, поэтому сверяем правила.
  const rules = server.assets.run_worker_first ?? [];
  check(
    'run_worker_first: статика мимо Worker\'а',
    Array.isArray(rules) && ['/api/*', '!/app/*', '!/tv/*', '!/p/*'].every((r) => rules.includes(r)),
    JSON.stringify(rules),
  );

  // 11. Сама связь.
  try {
    await checkRoom();
  } catch (err) {
    fail('комната', err.message);
  }
  try {
    await checkShort();
  } catch (err) {
    fail('короткий код', err.message);
  }

  // 12. Пульт на телефоне не попадает под Service Worker приложения: тот
  //     подменил бы его старой оболочкой из кэша.
  const sw = readFileSync(join(ROOT, 'dist/app/sw.js'), 'utf8');
  check('Service Worker не знает про /p/ и /tv/', !/["']\/?(p|tv)\//.test(sw), 'страницы попали в precache');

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
