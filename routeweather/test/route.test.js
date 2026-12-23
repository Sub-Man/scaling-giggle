import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { geocode, osrmUrl, parseOsrm, fetchRoute, nameStop, RouteError } from '../lib/route.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const okJson = (body) => async () => ({ ok: true, status: 200, json: async () => body });
const sleeps = [];
const opts = { sleep: async (ms) => { sleeps.push(ms); }, now: () => 1e12 };

test('osrmUrl uses lon,lat order with full geojson geometry and steps', () => {
  const u = osrmUrl({ lat: 43.6, lon: -116.2 }, { lat: 47.7, lon: -117.4 });
  assert.equal(u.startsWith('https://router.project-osrm.org/route/v1/driving/-116.2,43.6;-117.4,47.7?'), true);
  assert.match(u, /overview=full/);
  assert.match(u, /geometries=geojson/);
  assert.match(u, /steps=true/);
});

test('parseOsrm builds parallel monotonic arrays ending at the route totals', () => {
  const r = parseOsrm(fx('osrm.json'));
  assert.equal(r.coords.length, r.cumSeconds.length);
  assert.equal(r.coords.length, r.cumMeters.length);
  assert.equal(r.cumSeconds[0], 0);
  assert.equal(r.cumSeconds.at(-1), 3600);
  assert.equal(r.cumMeters.at(-1), 80000);
  assert.deepEqual(r.coords[0], [-116.2, 43.6]);
  assert.deepEqual(r.coords.at(-1), [-118.0, 44.5]);
  for (let i = 1; i < r.cumSeconds.length; i++) assert.ok(r.cumSeconds[i] >= r.cumSeconds[i - 1]);
  assert.equal(r.coords.length, 5); // shared step-boundary coord not duplicated
});

test('parseOsrm throws RouteError when there is no route', () => {
  assert.throws(() => parseOsrm({ code: 'NoRoute', routes: [] }), (e) => e instanceof RouteError && /No route found/.test(e.message));
});

test('fetchRoute throws RouteError on HTTP failure', async () => {
  const bad = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(() => fetchRoute({ lat: 1, lon: 2 }, { lat: 3, lon: 4 }, bad), RouteError);
});

test('geocode maps results to Place and returns [] for no matches', async () => {
  const places = await geocode('Boise', okJson(fx('nominatim-search.json')), opts);
  assert.equal(places.length, 2);
  assert.deepEqual(places[0], { name: 'Boise, Ada County, Idaho, United States', lat: 43.6135, lon: -116.2025 });
  assert.deepEqual(await geocode('zzzzqqq', okJson([]), opts), []);
});

test('nameStop returns "Town, ST" and falls back to coordinates on failure', async () => {
  assert.equal(await nameStop(44.03, -116.96, okJson(fx('nominatim-reverse.json')), opts), 'Ontario, OR');
  const boom = async () => { throw new Error('network'); };
  assert.equal(await nameStop(43.6, -116.2, boom, opts), '43.60, -116.20');
});

test('Nominatim calls are spaced at least 1100 ms apart', async () => {
  let t = 2e12;
  const spaced = { sleep: async (ms) => { sleeps.push(ms); }, now: () => t };
  sleeps.length = 0;
  await nameStop(1, 2, okJson(fx('nominatim-reverse.json')), spaced);
  assert.deepEqual(sleeps, []);
  t += 300;
  await nameStop(1, 2, okJson(fx('nominatim-reverse.json')), spaced);
  assert.deepEqual(sleeps, [800]);
});

test('throttle keeps a steady 1100 ms cadence even when requests take time', async () => {
  let t = 5e12;
  const starts = [];
  const slow = async () => { starts.push(t); t += 300; return { ok: true, json: async () => fx('nominatim-reverse.json') }; };
  const clock = { sleep: async (ms) => { t += ms; }, now: () => t };
  const t0 = t;
  for (let i = 0; i < 4; i++) await nameStop(1, 2, slow, clock);
  assert.deepEqual(starts.map((x) => x - t0), [0, 1100, 2200, 3300]);
});

test('fetchRoute turns an HTTP 400 NoRoute body into "No route found"', async () => {
  const noRoute = async () => ({ ok: false, status: 400, json: async () => ({ code: 'NoRoute', routes: [] }) });
  await assert.rejects(() => fetchRoute({ lat: 1, lon: 2 }, { lat: 3, lon: 4 }, noRoute), (e) => e instanceof RouteError && /No route found/.test(e.message));
});
