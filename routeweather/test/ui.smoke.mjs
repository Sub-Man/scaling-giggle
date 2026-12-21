// Playwright smoke test. Run: node routeweather/test/ui.smoke.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright'); // pre-installed globally; ESM import cannot resolve it
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}/index.html`;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const OSRM = { code: 'Ok', routes: [{ duration: 5400, distance: 100000, legs: [{ steps: [
  { duration: 2700, distance: 50000, geometry: { coordinates: [[-116.2, 43.6], [-116.6, 43.8], [-117.0, 44.0]] } },
  { duration: 2700, distance: 50000, geometry: { coordinates: [[-117.0, 44.0], [-117.2, 44.0], [-117.4, 44.0]] } },
] }] }] };

function openMeteo() {
  // 16+ days of hourly data in a UTC-8 zone, always snowing lightly, gusts 22.
  const offset = -28800;
  const start = Math.floor((Date.now() + offset * 1000) / 3600000) * 3600000 - 2 * 86400000;
  const time = [], n = 20 * 24;
  for (let i = 0; i < n; i++) time.push(new Date(start + i * 3600000).toISOString().slice(0, 16));
  const fill = (v) => Array(n).fill(v);
  return { timezone: 'America/Los_Angeles', utc_offset_seconds: offset, hourly: {
    time, temperature_2m: fill(24), precipitation_probability: fill(60), snowfall: fill(0.05),
    weather_code: fill(71), wind_speed_10m: fill(12), wind_gusts_10m: fill(22) } };
}
const ALERTS = { features: [{ properties: { event: 'Winter Storm Warning', headline: 'Winter Storm Warning',
  severity: 'Severe', effective: new Date(Date.now() - 86400000).toISOString(),
  ends: new Date(Date.now() + 30 * 86400000).toISOString() } }] };

const mocks = { osrm: 'ok', weather: 'ok', geo: 'ok' };
async function newPage(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route(/nominatim\.openstreetmap\.org\/search/, (r) => {
    const q = new URL(r.request().url()).searchParams.get('q').toLowerCase();
    if (mocks.geo === 'empty') return json(r, []);
    return json(r, [q.startsWith('boise')
      ? { display_name: 'Boise, Ada County, Idaho, United States', lat: '43.6', lon: '-116.2' }
      : { display_name: 'Ontario, Malheur County, Oregon, United States', lat: '44.0', lon: '-117.4' }]);
  });
  await page.route(/nominatim\.openstreetmap\.org\/reverse/, (r) =>
    json(r, { address: { town: 'Midway', 'ISO3166-2-lvl4': 'US-OR' } }));
  await page.route(/router\.project-osrm\.org/, (r) =>
    mocks.osrm === 'noroute' ? json(r, { code: 'NoRoute', routes: [] }) : json(r, OSRM));
  await page.route(/api\.open-meteo\.com/, (r) =>
    mocks.weather === '429' ? json(r, { error: true }, 429) : json(r, openMeteo()));
  await page.route(/api\.weather\.gov/, (r) => json(r, ALERTS));
  page.on('pageerror', (e) => { throw e; });
  return page;
}

async function pick(page, id, text) {
  await page.fill(`#${id}`, text);
  await page.locator(`#${id}-sugg li`).first().click({ timeout: 8000 });
}
const depart = (daysAhead) => {
  const d = new Date(Date.now() + daysAhead * 86400000);
  d.setHours(8, 0, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const browser = await chromium.launch();
let failed = false;
try {
  // --- plan a trip end to end ---
  const page = await newPage(browser);
  await page.goto(BASE);
  await pick(page, 'from', 'Boise');
  await pick(page, 'to', 'Ontario');
  await page.fill('#depart', depart(2));
  await page.click('#go');
  await page.locator('#results .stop').nth(2).waitFor({ timeout: 20000 });
  await page.locator('#results .stop .temp').first().waitFor({ timeout: 10000 });
  const rows = await page.locator('#results .stop').count();
  assert.equal(rows, 3);
  const ms = await page.locator('#results .stop').evaluateAll((els) => els.map((e) => Number(e.dataset.arrivalMs)));
  assert.deepEqual([...ms].sort((a, b) => a - b), ms);
  assert.equal(new Set(ms).size, 3);
  for (const t of await page.locator('#results .conf').allTextContents()) assert.match(t, /firm|likely|rough|unavailable/);
  assert.match(await page.locator('#results .flag').first().textContent(), /Snow/);
  assert.match(await page.locator('#results').textContent(), /Winter Storm Warning/);
  assert.match(await page.locator('#results').textContent(), /estimated/i);
  assert.equal(await page.locator('[data-source=roads]').count(), 0);
  assert.ok(await page.locator('[data-source=route]').count() === 1);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  console.log('PASS: plan a trip end to end');
} catch (e) {
  failed = true;
  console.error('FAIL:', e.message);
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
