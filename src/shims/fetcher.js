// Browser replacement for nerkh/src/fetcher.js (undici + node APIs).
// Same exports, swapped in by the esbuild plugin in scripts/build.js.
// Referer and Cookie are forbidden headers in fetch(): the browser drops them.
// Cookies come from the browser's jar; bonbast's Referer is added by a
// declarativeNetRequest rule (src/background/headers.js).

const TIMEOUT_MS = 10_000;
const RETRIES = 2;
const BACKOFF_MS = 700;
const MIN_INTERVAL_MS = 1_000; // 1 req/sec per host

const HEADERS = {
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.6,en;q=0.4',
};

const nextSlot = new Map(); // host -> earliest epoch ms for the next request
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Time budget for the whole run: without it one dead source (retries on top of
// retries) holds up every answer that already arrived.
let deadline = Infinity;
export const setDeadline = (at) => (deadline = at);
export const getDeadline = () => deadline;

async function rateLimitWait(url) {
  const { host } = new URL(url);
  const at = Math.max(Date.now(), nextSlot.get(host) || 0);
  nextSlot.set(host, at + MIN_INTERVAL_MS);
  if (at > Date.now()) await sleep(at - Date.now());
}

export async function fetchUrl(url, opts = {}) {
  const method = opts.method || 'GET';
  let lastErr;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) {
      if (deadline - Date.now() <= BACKOFF_MS * attempt) break;
      await sleep(BACKOFF_MS * attempt);
    }
    try {
      await rateLimitWait(url);
      const left = deadline - Date.now();
      if (left <= 0) throw lastErr ?? new Error(`out of time before ${url}`);
      const res = await fetch(url, {
        method,
        body: method === 'GET' ? undefined : opts.body,
        headers: { ...HEADERS, ...(opts.headers || {}) },
        credentials: 'include',
        cache: 'no-store',
        signal: AbortSignal.timeout(Math.min(opts.timeoutMs ?? TIMEOUT_MS, left)),
      });
      const body = await res.text();
      if (res.status >= 500) throw new Error(`HTTP ${res.status} for ${url}`);
      return {
        status: res.status,
        body,
        contentType: res.headers.get('content-type') || '',
        fromCache: false,
        setCookie: null,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export async function fetchJson(url, opts = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) {
      if (deadline - Date.now() <= BACKOFF_MS * attempt) break;
      await sleep(BACKOFF_MS * attempt);
    }
    try {
      const { body } = await fetchUrl(url, opts);
      return JSON.parse(body);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export async function fetchHtml(url, opts = {}) {
  const { body } = await fetchUrl(url, opts);
  return body;
}
