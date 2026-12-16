import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

test('popup: hover hint only while off; refresh gives feedback', async (t) => {
  const html = await readFile(new URL('../src/popup/popup.html', import.meta.url), 'utf8');
  const { window } = new JSDOM(html);
  const stored = { enabled: false, rate: { price: 100_000, updatedAt: Date.now() } };
  let changed;
  globalThis.document = window.document;
  let reply;
  globalThis.chrome = {
    runtime: { sendMessage: () => new Promise((r) => (reply = r)) },
    storage: {
      local: { get: async () => stored },
      onChanged: { addListener: (fn) => (changed = fn) },
    },
  };
  await import('../src/popup/popup.js');
  const hint = window.document.getElementById('hint');
  await new Promise((r) => setImmediate(r));
  assert.equal(hint.hidden, false);
  stored.enabled = true;
  changed({}, 'local');
  await new Promise((r) => setImmediate(r));
  assert.equal(hint.hidden, true);

  // refresh: busy while waiting, then says what happened
  const $ = (id) => window.document.getElementById(id);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  $('refresh').click();
  assert.equal($('refresh').disabled, true);
  reply({ ok: true });
  await new Promise((r) => setImmediate(r));
  assert.equal($('refresh').disabled, false);
  assert.equal($('notice').hidden, false);
  assert.match($('notice').textContent, /بروزرسانی شد/);
  t.mock.timers.tick(3000);
  await new Promise((r) => setImmediate(r));
  assert.equal($('notice').hidden, true);

  $('refresh').click();
  reply({ ok: false });
  await new Promise((r) => setImmediate(r));
  assert.match($('notice').textContent, /ناموفق/);
});
