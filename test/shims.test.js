import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as state from '../src/shims/state.js';
import { fetchUrl, fetchJson } from '../src/shims/fetcher.js';

let store;
beforeEach(() => {
  store = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async (k) => (k in store ? { [k]: structuredClone(store[k]) } : {}),
        set: async (o) => Object.assign(store, structuredClone(o)),
      },
    },
  };
});

test('state survives a save/load round trip', async () => {
  const s = await state.loadState();
  state.setLastGood(s, 'tgju', 'usd', { price: 100000, at: new Date().toISOString() });
  state.recordSourceOk(s, 'tgju');
  await state.saveState(s);
  const loaded = await state.loadState();
  assert.equal(state.getLastGood(loaded, 'tgju', 'usd').price, 100000);
  assert.equal(loaded.sources.tgju.ok, 1);
});

test('lastGood older than 72h expires', async () => {
  const at = (hours) => new Date(Date.now() - hours * 3600_000).toISOString();
  const s = await state.loadState();
  state.setLastGood(s, 'a', 'usd', { price: 1, at: at(71) });
  state.setLastGood(s, 'b', 'usd', { price: 2, at: at(73) });
  await state.saveState(s);
  assert.deepEqual(Object.keys((await state.loadState()).lastGood), ['a:usd']);
});

test('fetchUrl sends credentials with a timeout signal', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('{"a":1}'));
  assert.deepEqual(await fetchJson('https://one.test/'), { a: 1 });
  const [, init] = mock.mock.calls[0].arguments;
  assert.equal(init.credentials, 'include');
  assert.ok(init.signal instanceof AbortSignal);
});

test('fetchUrl retries 5xx but not 4xx', async (t) => {
  let status = 503;
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('x', { status }));
  await assert.rejects(fetchUrl('https://two.test/'), /HTTP 503/);
  assert.equal(mock.mock.callCount(), 3);
  status = 404;
  assert.equal((await fetchUrl('https://three.test/')).status, 404);
  assert.equal(mock.mock.callCount(), 4);
});
