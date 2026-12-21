import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { alertsUrl, alertsActiveAt, fetchAlerts } from '../lib/alerts.js';

const feed = JSON.parse(readFileSync(new URL('./fixtures/nws-alerts.json', import.meta.url)));

test('alertsUrl targets the NWS active alerts endpoint for a point', () => {
  assert.equal(alertsUrl(45.32, -118.09), 'https://api.weather.gov/alerts/active?point=45.32,-118.09');
});

test('alertsUrl rounds the point to 4 decimals', () => {
  assert.equal(alertsUrl(45.123456789, -118.987654321), 'https://api.weather.gov/alerts/active?point=45.1235,-118.9877');
});

test('alertsActiveAt keeps road-relevant alerts whose window contains the arrival', () => {
  const inside = alertsActiveAt(feed, Date.UTC(2026, 11, 27, 20, 0));
  assert.deepEqual(inside.map((a) => a.event).sort(), ['Wind Advisory', 'Winter Storm Warning']);
  assert.equal(inside.find((a) => a.event === 'Winter Storm Warning').severity, 'Severe');
});

test('alertsActiveAt excludes alerts that have not started or already ended', () => {
  assert.deepEqual(alertsActiveAt(feed, Date.UTC(2026, 11, 25, 12, 0)), []);
  assert.deepEqual(alertsActiveAt(feed, Date.UTC(2026, 11, 30, 12, 0)), []);
});

test('fetchAlerts returns an empty collection for 404 only and throws on other errors', async () => {
  const res = (status) => async () => ({ ok: status < 400, status, json: async () => feed });
  assert.deepEqual((await fetchAlerts({ lat: 1, lon: 2 }, res(404))).features, []);
  await assert.rejects(() => fetchAlerts({ lat: 1, lon: 2 }, res(400)), /400/);
  assert.equal((await fetchAlerts({ lat: 1, lon: 2 }, res(200))).features.length, 4);
  await assert.rejects(() => fetchAlerts({ lat: 1, lon: 2 }, res(503)), /503/);
});
