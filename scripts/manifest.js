export function manifest(target, version) {
  const icons = Object.fromEntries([16, 32, 48, 128].map((s) => [s, `icons/icon-${s}.png`]));
  const base = {
    manifest_version: 3,
    name: 'Dollarize',
    short_name: 'Dollarize',
    description: 'نمایش قیمت‌های تومان و ریال به دلار در سایت‌های ایرانی',
    version,
    icons,
    action: { default_popup: 'popup.html', default_icon: icons, default_title: 'Dollarize' },
    permissions: ['storage', 'alarms', 'declarativeNetRequestWithHostAccess'],
    host_permissions: [
      'https://bonbast.com/*',
      'https://alanchand.com/*',
      'https://www.eghtesadnews.com/*',
      'https://call1.tgju.org/*',
      'https://www.tgju.org/*',
      'https://www.navasan.net/*',
    ],
    content_scripts: [
      { matches: ['<all_urls>'], js: ['content.js'], run_at: 'document_idle', all_frames: false },
    ],
  };
  if (target === 'chrome') {
    return { ...base, minimum_chrome_version: '110', background: { service_worker: 'background.js' } };
  }
  return {
    ...base,
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: {
        id: 'dollarize@dollarize.ir',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    },
  };
}
