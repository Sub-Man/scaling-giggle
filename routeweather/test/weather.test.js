import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { confidenceLabel, weatherUrl, pickHour, warningFlags, fetchStopWeather } from '../lib/weather.js';

const forecast = JSON.parse(readFileSync(new URL('./fixtures/openmeteo.json', import.meta.url)));
const DAY = 86400000;

test('confidenceLabel: firm ≤3d, likely ≤7d, rough ≤16d, else unavailable', () => {
  assert.equal(confidenceLabel(2 * DAY, 0), 'firm');
  assert.equal(confidenceLabel(3 * DAY, 0), 'firm');
  assert.equal(confidenceLabel(5 * DAY, 0), 'likely');
  assert.equal(confidenceLabel(10 * DAY, 0), 'rough');
  assert.equal(confidenceLabel(17 * DAY, 0), 'unavailable');
});

test('confidenceLabel: arrival more than 1 hour in the past is unavailable', () => {
  assert.equal(confidenceLabel(-2 * 3600000, 0), 'unavailable');
  assert.equal(confidenceLabel(-30 * 60000, 0), 'firm');
});

test('weatherUrl requests imperial units, 16 days and local time zone', () => {
  const u = new URL(weatherUrl(45.32, -118.09));
  assert.equal(u.hostname, 'api.open-meteo.com');
  assert.equal(u.searchParams.get('forecast_days'), '16');
  assert.equal(u.searchParams.get('temperature_unit'), 'fahrenheit');
  assert.equal(u.searchParams.get('wind_speed_unit'), 'mph');
  assert.equal(u.searchParams.get('precipitation_unit'), 'inch');
  assert.equal(u.searchParams.get('timezone'), 'auto');
  assert.match(u.searchParams.get('hourly'), /wind_gusts_10m/);
});

test('pickHour converts arrival to stop-local time and picks the nearest hour', () => {
  // 17:40 UTC = 09:40 PST -> nearest hour is 10:00
  const r = pickHour(forecast, Date.UTC(2026, 11, 27, 17, 40));
  assert.equal(r.localTime, '2026-12-27T10:00');
  assert.equal(r.tempF, 24);
  assert.equal(r.snowIn, 0.05);
  assert.equal(r.gustMph, 22);
  assert.equal(r.summary, 'Light snow');
  // 21:10 UTC = 13:10 PST -> 13:00
  assert.equal(pickHour(forecast, Date.UTC(2026, 11, 27, 21, 10)).tempF, 28);
});

test('pickHour returns null when arrival is outside the forecast range', () => {
  assert.equal(pickHour(forecast, Date.UTC(2026, 11, 28, 5, 0)), null);
  assert.equal(pickHour(forecast, Date.UTC(2026, 11, 26, 0, 0)), null);
});

test('warningFlags thresholds', () => {
  const base = { tempF: 40, precipProb: 0, snowIn: 0, windMph: 5, gustMph: 10, code: 0 };
  assert.equal(warningFlags(base).level, 0);
  assert.deepEqual(warningFlags(base).reasons, []);
  assert.equal(warningFlags({ ...base, gustMph: 29 }).level, 0);
  assert.equal(warningFlags({ ...base, gustMph: 30 }).level, 1);
  assert.equal(warningFlags({ ...base, gustMph: 45 }).level, 2);
  assert.equal(warningFlags({ ...base, code: 73 }).level, 1);
  assert.equal(warningFlags({ ...base, snowIn: 0.2 }).level, 2);
  assert.equal(warningFlags({ ...base, code: 66 }).level, 2);
  assert.equal(warningFlags({ ...base, tempF: 32, precipProb: 40 }).level, 1);
  assert.equal(warningFlags({ ...base, tempF: 33, precipProb: 90 }).level, 0);
  assert.ok(warningFlags({ ...base, gustMph: 31 }).reasons.length > 0);
});

test('fetchStopWeather returns parsed JSON and throws on a non-OK response', async () => {
  const ok = async () => ({ ok: true, json: async () => forecast });
  assert.deepEqual(await fetchStopWeather({ lat: 1, lon: 2 }, ok), forecast);
  const bad = async () => ({ ok: false, status: 429, json: async () => ({}) });
  await assert.rejects(() => fetchStopWeather({ lat: 1, lon: 2 }, bad), /429/);
});
