# Dollarize

Shows Toman/Rial prices on Iranian websites in US dollars. Manifest V3, Chrome and Firefox (140+).

Prices are converted in place at the current free-market rate, and hovering one shows the original. No data is collected.

**[Website](https://syblock.github.io/dollarize/)** | [Privacy policy](https://syblock.github.io/dollarize/privacy.html) | Firefox and Chrome store listings: coming soon (in review)

![A Digikala product list with prices shown in US dollars](docs/1-digikala.png)

## Build

```sh
npm install
npm run build   # dist/chrome, dist/firefox
npm test
npm run lint    # web-ext lint on the Firefox build
npm run zip     # dist/packages/*.zip
```

## Install for development

- Chrome: `chrome://extensions`, enable Developer mode, "Load unpacked", pick `dist/chrome`.
- Firefox: `about:debugging#/runtime/this-firefox`, "Load Temporary Add-on", pick `dist/firefox/manifest.json`.

## Layout

- `src/nerkh/` rate engine copied from the `nerkh` tool (bonbast, alanchand, eghtesadnews, tgju, navasan)
- `src/shims/` browser versions of nerkh's `fetcher.js` and `state.js`, swapped in at build time
- `src/background/` two-hourly refresh, and the header rule bonbast needs
- `src/popup/` popup UI
- `src/content/` price detection and conversion
- `docs/` the website (GitHub Pages)

## Data contract (`storage.local`)

- `enabled`: boolean, default `true`
- `rate`: `{ price, updatedAt, confidence, sources }`, where `price` is toman per 1 USD and `updatedAt` is ms since epoch

The popup sends `{ type: "refresh" }` to force a fetch. A failed fetch keeps the last good rate.
