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
const counts = { meteo: 0, osrm: 0, search: 0 };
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
  page.on('request', (rq) => {
    if (/api\.open-meteo\.com/.test(rq.url())) counts.meteo++;
    if (/router\.project-osrm\.org/.test(rq.url())) counts.osrm++;
    if (/nominatim\.openstreetmap\.org\/search/.test(rq.url())) counts.search++;
  });
  page.on('pageerror', (e) => { throw e; });
  return page;
}

async function pick(page, id, text) {
  await page.fill(`#${id}`, text);
  await page.press(`#${id}`, 'Enter');
  await page.locator(`#${id}-sugg li`).first().click({ timeout: 8000 });
}
const depart = (daysAhead) => {
  const d = new Date(Date.now() + daysAhead * 86400000);
  d.setHours(8, 0, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};


async function planTrip(page, daysAhead = 2) {
  await pick(page, 'from', 'Boise');
  await pick(page, 'to', 'Ontario');
  await page.fill('#depart', depart(daysAhead));
  await page.click('#go');
}
const arrivals = (page) => page.locator('#results .stop').evaluateAll((els) => els.map((e) => Number(e.dataset.arrivalMs)));

const tests = {
  async 'typing alone does not query Nominatim'(page) {
    await page.goto(BASE);
    await page.fill('#from', 'Boise, Idaho');
    await page.waitForTimeout(1500);
    assert.equal(counts.search, 0);
  },

  async 'a saved departure in the past is not restored'(page) {
    await page.addInitScript(() => localStorage.setItem('routeweather:last', JSON.stringify({
      from: { name: 'Boise, Ada County, Idaho, United States', lat: 43.6, lon: -116.2 },
      to: { name: 'Ontario, Malheur County, Oregon, United States', lat: 44.0, lon: -117.4 },
      depart: '2020-01-01T08:00' })));
    await page.goto(BASE);
    assert.match(await page.inputValue('#from'), /^Boise/);
    const v = await page.inputValue('#depart');
    assert.notEqual(v, '2020-01-01T08:00');
    assert.ok(new Date(v).getTime() > Date.now());
  },

  async 'plan a trip end to end'(page) {
    await page.goto(BASE);
    await planTrip(page);
    await page.locator('#results .stop').nth(2).waitFor({ timeout: 20000 });
    await page.locator('#results .stop .temp').first().waitFor({ timeout: 10000 });
    assert.equal(await page.locator('#results .stop').count(), 3);
    const ms = await arrivals(page);
    assert.deepEqual([...ms].sort((a, b) => a - b), ms);
    assert.equal(new Set(ms).size, 3);
    for (const t of await page.locator('#results .conf').allTextContents()) assert.match(t, /firm|likely|rough|unavailable/);
    assert.match(await page.locator('#results .flag').first().textContent(), /Snow/);
    assert.match(await page.locator('#results').textContent(), /Winter Storm Warning/);
    assert.match(await page.locator('#results').textContent(), /estimated/i);
    assert.equal(await page.locator('[data-source=roads]').count(), 0);
    assert.equal(await page.locator('[data-source=route]').count(), 1);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  },

  async 'shifting departure re-times stops without new requests'(page) {
    await page.goto(BASE);
    await planTrip(page);
    await page.locator('#results .stop .temp').first().waitFor({ timeout: 20000 });
    const before = await arrivals(page);
    const { meteo, osrm } = counts;
    await page.locator('#shift').evaluate((el) => { el.value = '72'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(500);
    const after = await arrivals(page);
    assert.equal(after[0] - before[0], 72 * 3600000);
    assert.deepEqual([counts.meteo, counts.osrm], [meteo, osrm]);
    assert.match((await page.locator('#results .conf').first().textContent()), /likely/); // 2 d + 72 h = 5 d
  },

  async 'reload restores the last trip'(page) {
    await page.goto(BASE);
    await planTrip(page);
    await page.locator('#results .stop .temp').first().waitFor({ timeout: 20000 });
    const departValue = await page.inputValue('#depart');
    await page.reload();
    assert.match(await page.inputValue('#from'), /^Boise/);
    assert.match(await page.inputValue('#to'), /^Ontario/);
    assert.equal(await page.inputValue('#depart'), departValue);
  },

  async 'weather outage still shows times and places'(page) {
    mocks.weather = '429';
    await page.goto(BASE);
    await planTrip(page);
    await page.locator('#results .stop').nth(2).waitFor({ timeout: 20000 });
    assert.match(await page.locator('#results .stop .summary').first().textContent(), /Forecast unavailable/);
    assert.match(await page.locator('[data-source=weather]').textContent(), /failed/);
    assert.match(await page.locator('#results .place').first().textContent(), /Boise/);
    assert.match(await page.locator('[data-source=alerts]').textContent(), /ok/);
  },

  async 'no driving route shows a clear message'(page) {
    mocks.osrm = 'noroute';
    await page.goto(BASE);
    await planTrip(page);
    await page.waitForFunction(() => /No driving route found/.test(document.querySelector('#msg').textContent), null, { timeout: 15000 });
    assert.equal(await page.locator('#results .stop').count(), 0);
  },

  async 'departure beyond 16 days is forecast unavailable'(page) {
    await page.goto(BASE);
    await planTrip(page, 20);
    await page.locator('#results .stop').nth(2).waitFor({ timeout: 20000 });
    for (const t of await page.locator('#results .conf').allTextContents()) assert.equal(t, 'unavailable');
    for (const t of await page.locator('#results .summary').allTextContents()) assert.match(t, /Forecast unavailable/);
  },

  async 'place search with no matches says so'(page) {
    mocks.geo = 'empty';
    await page.goto(BASE);
    await page.fill('#from', 'Zzzzqq');
    await page.press('#from', 'Enter');
    await page.waitForFunction(() => /No matches/.test(document.querySelector('#from-sugg').textContent), null, { timeout: 8000 });
  },
};

const browser = await chromium.launch();
let failed = false;
for (const [name, fn] of Object.entries(tests)) {
  Object.assign(mocks, { osrm: 'ok', weather: 'ok', geo: 'ok' });
  counts.search = 0;
  const page = await newPage(browser);
  try {
    await fn(page);
    console.log('PASS:', name);
  } catch (e) {
    failed = true;
    console.error('FAIL:', name, '-', e.message.split('\n')[0]);
  }
  await page.close();
}
await browser.close();
server.kill();
process.exit(failed ? 1 : 0);
