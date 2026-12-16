import { ensureHeaderRule } from './headers.js';
import { MANUAL_MS, refreshRate } from './refresh.js';

const api = globalThis.browser ?? globalThis.chrome;
const ALARM = 'rate-refresh';
const PERIOD_MINUTES = 120;

// Every wake: session rules are gone after a browser restart, and alarms are
// not guaranteed to survive one.
const ready = ensureHeaderRule(api).catch((err) => console.warn('dollarize: header rule', err));

async function ensureAlarm() {
  if (!(await api.alarms.get(ALARM))) {
    await api.alarms.create(ALARM, { periodInMinutes: PERIOD_MINUTES });
  }
}

const refresh = (opts) => ready.then(() => refreshRate(api, opts));

ensureAlarm();

api.runtime.onInstalled.addListener(async () => {
  const { enabled } = await api.storage.local.get('enabled');
  if (enabled === undefined) await api.storage.local.set({ enabled: true });
  await refresh();
});
api.runtime.onStartup.addListener(() => refresh());
api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) return refresh();
});
api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'refresh') return false;
  refresh({ timeoutMs: MANUAL_MS }).then((rate) => sendResponse({ ok: !!rate }));
  return true;
});
