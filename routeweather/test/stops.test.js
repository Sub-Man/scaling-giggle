import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleStops } from '../lib/stops.js';

// Straight west→east line: lon -116 → -113, lat 43 → 46, one coord per hour.
const hourly = (hours) => ({
  coords: Array.from({ length: hours + 1 }, (_, i) => [-116 + (3 * i) / hours, 43 + (3 * i) / hours]),
  cumSeconds: Array.from({ length: hours + 1 }, (_, i) => i * 3600),
  cumMeters: Array.from({ length: hours + 1 }, (_, i) => i * 100000),
});

test('3-hour route samples start, every spacing, and end with arrival times', () => {
  const dep = Date.UTC(2026, 11, 27, 15, 0);
  const stops = sampleStops(hourly(3), dep, 3000);
  assert.deepEqual(stops.map((s) => s.secondsFromStart), [0, 3000, 6000, 9000, 10800]);
  for (const s of stops) assert.equal(s.arrivalMs, dep + s.secondsFromStart * 1000);
  assert.equal(stops[0].lat, 43);
  assert.equal(stops[0].lon, -116);
  assert.ok(Math.abs(stops[1].lon - (-116 + 3000 / 3600)) < 1e-9);
  assert.equal(stops.at(-1).lon, -113);
  assert.ok(Math.abs(stops[4].milesFromStart - 300000 / 1609.344) < 1e-6);
});

test('20-hour route is capped at 12 stops and keeps start and end', () => {
  const stops = sampleStops(hourly(20), 0, 3000, 12);
  assert.equal(stops.length, 12);
  assert.equal(stops[0].secondsFromStart, 0);
  assert.equal(stops.at(-1).secondsFromStart, 72000);
});

test('10-minute route returns exactly start and end', () => {
  const route = { coords: [[-116, 43], [-115.9, 43.1]], cumSeconds: [0, 600], cumMeters: [0, 8000] };
  const stops = sampleStops(route, 0);
  assert.equal(stops.length, 2);
  assert.equal(stops[1].secondsFromStart, 600);
});

test('zero-length route returns one stop with no NaN', () => {
  const route = { coords: [[-116, 43], [-116, 43]], cumSeconds: [0, 0], cumMeters: [0, 0] };
  const stops = sampleStops(route, 1000);
  assert.equal(stops.length, 1);
  for (const v of Object.values(stops[0])) assert.ok(!Number.isNaN(v));
});
