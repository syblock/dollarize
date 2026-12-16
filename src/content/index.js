import { createDollarizer } from './dollarizer.js';

export function run(api, doc) {
  const dollarizer = createDollarizer(doc);
  const state = { enabled: true, rate: null };
  const apply = () => dollarizer.update(state.rate?.price, state.enabled !== false);

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const key of ['enabled', 'rate']) {
      if (key in changes) state[key] = changes[key].newValue;
    }
    apply();
  });

  return api.storage.local.get(['enabled', 'rate']).then((stored) => {
    Object.assign(state, stored);
    apply();
  });
}

const api = globalThis.browser ?? globalThis.chrome;
if (api?.storage && globalThis.document?.body) run(api, document);
