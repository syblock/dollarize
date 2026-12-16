import { fetchAllSources } from '../nerkh/index.js';
import { sources } from '../nerkh/sources/index.js';
import { getDeadline, setDeadline } from '../shims/fetcher.js';

// Someone is watching a manual refresh; the two-hourly one can be patient.
export const MANUAL_MS = 8_000;
const BACKGROUND_MS = 15_000;

let inFlight = null;

async function run(api) {
  // The adapters live as long as the worker does; don't carry old errors over.
  for (const s of sources) s.lastError = null;
  const { results, sources: report } = await fetchAllSources({ keys: ['usd'], cache: false });
  const usd = results.usd;
  if (!(usd?.price > 0)) {
    console.warn('dollarize: no usd price this run', report);
    return null; // keep the last good rate
  }
  const rate = {
    price: Math.round(usd.price),
    updatedAt: Date.now(),
    confidence: usd.confidence,
    sources: usd.sources.map((s) => s.source),
  };
  await api.storage.local.set({ rate });
  return rate;
}

// Chrome stops an idle worker after 30s and pending fetches don't count as
// activity; on a slow network a run takes longer than that.
function keepAlive(api, work) {
  const timer = setInterval(() => api.runtime?.getPlatformInfo(), 20_000);
  return work.finally(() => clearInterval(timer));
}

/** Fetch the rate; concurrent callers share one run. Resolves null on failure. */
export function refreshRate(api, { timeoutMs = BACKGROUND_MS } = {}) {
  // Joining a run already in flight can only shorten its budget.
  const until = Date.now() + timeoutMs;
  setDeadline(inFlight ? Math.min(getDeadline(), until) : until);
  inFlight ||= keepAlive(api, run(api))
    .catch((err) => {
      console.warn('dollarize: refresh failed', err);
      return null;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
