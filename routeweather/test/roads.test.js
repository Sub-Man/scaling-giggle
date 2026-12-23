import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchRoadEvents } from '../lib/roads.js';

const stops = [{ lat: 43.6, lon: -116.2 }, { lat: 45.3, lon: -118.1 }];

test('empty worker URL is not-configured and makes no network call', async () => {
  let calls = 0;
  const fetchFn = async () => { calls++; return { ok: true, json: async () => ({ events: [] }) }; };
  assert.deepEqual(await fetchRoadEvents('', stops, fetchFn), { status: 'not-configured', events: [] });
  assert.equal(calls, 0);
});

test('configured worker: POSTs stop coordinates and returns its events', async () => {
  const events = [{ state: 'OR', stopIndex: 1, kind: 'chains', text: 'Chains required on I-84 Cabbage Hill' }];
  let seen;
  const fetchFn = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ events }) }; };
  const r = await fetchRoadEvents('https://roads.example.workers.dev', stops, fetchFn);
  assert.deepEqual(r, { status: 'ok', events });
  assert.equal(seen.url, 'https://roads.example.workers.dev');
  assert.equal(seen.init.method, 'POST');
  assert.deepEqual(JSON.parse(seen.init.body), { stops: [{ lat: 43.6, lon: -116.2 }, { lat: 45.3, lon: -118.1 }] });
});

test('network failure or non-OK response is unavailable', async () => {
  const boom = async () => { throw new Error('offline'); };
  const bad = async () => ({ ok: false, status: 500, json: async () => ({}) });
  assert.deepEqual(await fetchRoadEvents('https://x', stops, boom), { status: 'unavailable', events: [] });
  assert.deepEqual(await fetchRoadEvents('https://x', stops, bad), { status: 'unavailable', events: [] });
});
