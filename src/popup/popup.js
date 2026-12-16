const api = globalThis.browser ?? globalThis.chrome;
const STALE_MS = 24 * 60 * 60 * 1000;

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('fa-IR');
const dateTime = new Intl.DateTimeFormat('fa-IR', {
  day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
});

let failed = false;
let done = false;

function render({ enabled = true, rate }) {
  $('enabled').checked = enabled;
  $('state').textContent = enabled ? 'قیمت‌ها به دلار نمایش داده می‌شوند' : 'تبدیل قیمت خاموش است';

  const has = rate?.price > 0;
  $('rate').hidden = !has;
  $('hint').hidden = enabled || !has;
  $('empty').hidden = has;
  if (has) $('price').textContent = number.format(rate.price);
  $('updated').textContent = has ? dateTime.format(rate.updatedAt) : '—';

  let notice = '';
  if (failed) notice = 'دریافت نرخ ناموفق بود. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.';
  else if (has && Date.now() - rate.updatedAt > STALE_MS) {
    notice = 'این نرخ بیش از ۲۴ ساعت قدیمی است. برای دریافت نرخ تازه، بروزرسانی کنید.';
  }
  if (!notice && done) notice = 'نرخ بروزرسانی شد.';
  $('notice').textContent = notice;
  $('notice').classList.toggle('ok', done && !failed);
  $('notice').hidden = !notice;
}

const load = async () => render(await api.storage.local.get(['enabled', 'rate']));

async function refresh() {
  const button = $('refresh');
  button.disabled = true;
  failed = false;
  done = false;
  $('notice').hidden = true;
  try {
    const reply = await api.runtime.sendMessage({ type: 'refresh' });
    failed = !reply?.ok;
  } catch {
    failed = true;
  }
  button.disabled = false;
  done = !failed;
  await load();
  if (done) setTimeout(() => { done = false; load(); }, 3000);
}

$('enabled').addEventListener('change', (e) => api.storage.local.set({ enabled: e.target.checked }));
$('refresh').addEventListener('click', refresh);
api.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local') load();
});
load();
