import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { bundleOptions } from '../scripts/build.js';

// Bundle the real refresh pipeline and drive it against a fake network.
const { outputFiles } = await esbuild.build({
  ...bundleOptions,
  entryPoints: [new URL('../src/background/refresh.js', import.meta.url).pathname],
  format: 'esm',
  write: false,
});
const { refreshRate } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64')
);

test('writes the rate, then keeps it when every source fails', async (t) => {
  const store = {};
  const api = {
    storage: {
      local: {
        get: async (k) => ({ [k]: store[k] }),
        set: async (o) => Object.assign(store, o),
      },
    },
  };
  globalThis.chrome = api;
  t.mock.method(console, 'warn', () => {});
  let online = true;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (online && url.includes('call1.tgju.org')) {
      return new Response(JSON.stringify({ current: { price_dollar_rl: { p: '2,883,000', ts: '' } } }));
    }
    return new Response('', { status: 404 });
  });

  const rate = await refreshRate(api);
  assert.equal(rate.price, 288300);
  assert.deepEqual(rate.sources, ['tgju']);
  assert.equal(typeof rate.updatedAt, 'number');
  assert.deepEqual(store.rate, rate);

  online = false;
  assert.equal(await refreshRate(api), null);
  assert.deepEqual(store.rate, rate);
});

test('a hanging source cannot hold back the ones that answered', async (t) => {
  const store = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async (k) => ({ [k]: store[k] }),
        set: async (o) => Object.assign(store, o),
      },
    },
  };
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', (url, { signal }) => {
    if (url.includes('navasan.net')) {
      return Promise.resolve(new Response(JSON.stringify({ usd: { value: 290000 } })));
    }
    // never answers; only the abort signal ends it
    return new Promise((_, reject) => {
      const hold = setTimeout(() => {}, 60_000);
      signal.addEventListener('abort', () => {
        clearTimeout(hold);
        reject(signal.reason);
      });
    });
  });

  const started = Date.now();
  const rate = await refreshRate(globalThis.chrome, { timeoutMs: 1500 });
  assert.equal(rate.price, 290000);
  assert.ok(Date.now() - started < 4000, `took ${Date.now() - started}ms`);
});
