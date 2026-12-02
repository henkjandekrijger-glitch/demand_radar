import test from 'node:test';
import assert from 'node:assert/strict';
import { todayinSignals, cleanTodayin } from '../lib/todayin.js';
const feed = rows => ({ ok: true, source: 'todayin', version: 1, updated: null, rows });
test('source projection strips email and validates minimum threshold and allowed terms', () => {
  assert.deepEqual(cleanTodayin(feed([{ kind: 'place', term: 'Amsterdam', requests: 3, searches: 0, email: 'never@example.test', test: true }])), [{ kind: 'place', term: 'Amsterdam', requests: 3, searches: 0 }]);
  assert.throws(() => cleanTodayin(feed([{ kind: 'place', term: 'Jan Jansen', requests: 3, searches: 0 }])));
  assert.throws(() => cleanTodayin(feed([{ kind: 'topic', term: 'Surgery', requests: 3, searches: 0 }])));
  assert.throws(() => cleanTodayin(feed([{ kind: 'place', term: 'Amsterdam', requests: 1, searches: 0 }])));
});
test('empty aggregate successfully stored; repeat uses hourly cache and never increments counts', async () => {
  let value = null, fetched = 0;
  const store = { get: async () => value, put: async (_, text) => { value = text; } }, fetcher = async () => { fetched++; return Response.json(feed([])); }, now = new Date('2026-12-02T01:00:00Z');
  assert.equal((await todayinSignals(store, { fetcher, now })).rows.length, 0);
  await todayinSignals(store, { fetcher, now }); assert.equal(fetched, 1);
});
test('source and storage failures are surfaced', async () => {
  const store = { get: async () => null, put: async () => { throw new Error('storage'); } };
  await assert.rejects(todayinSignals(store, { fetcher: async () => new Response('', { status: 503 }) }), /source 503/);
  await assert.rejects(todayinSignals(store, { fetcher: async () => Response.json(feed([])) }), /storage/);
});
