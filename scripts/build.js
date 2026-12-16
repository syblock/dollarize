import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { manifest } from './manifest.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = (...p) => path.join(root, ...p);
const require = createRequire(import.meta.url);

// nerkh's two node-only modules are swapped for browser versions.
export const browserShims = {
  name: 'browser-shims',
  setup(build) {
    build.onResolve({ filter: /(^|\/)(fetcher|state)\.js$/ }, (args) => {
      if (!args.importer.startsWith(from('src', 'nerkh'))) return undefined;
      return { path: from('src', 'shims', path.basename(args.path)) };
    });
  },
};

export const bundleOptions = {
  bundle: true,
  format: 'iife',
  target: ['chrome110', 'firefox140'],
  plugins: [browserShims],
  define: {
    'process.env.NAVASAN_KEY': 'undefined',
    'process.env.NERKH_CACHE_TTL_MS': 'undefined',
  },
  legalComments: 'none',
};

async function build() {
  const { version } = JSON.parse(await readFile(from('package.json'), 'utf8'));
  await rm(from('dist', 'chrome'), { recursive: true, force: true });
  await rm(from('dist', 'firefox'), { recursive: true, force: true });

  for (const target of ['chrome', 'firefox']) {
    const out = from('dist', target);
    await mkdir(out, { recursive: true });
    await esbuild.build({
      ...bundleOptions,
      entryPoints: {
        background: from('src', 'background', 'index.js'),
        content: from('src', 'content', 'index.js'),
        popup: from('src', 'popup', 'popup.js'),
      },
      outdir: out,
    });
    await cp(from('src', 'popup', 'popup.html'), path.join(out, 'popup.html'));
    await cp(from('src', 'popup', 'popup.css'), path.join(out, 'popup.css'));
    await cp(
      require.resolve('vazirmatn/fonts/webfonts/Vazirmatn[wght].woff2'),
      path.join(out, 'vazirmatn.woff2')
    );
    await cp(from('static', 'icons'), path.join(out, 'icons'), { recursive: true });
    await writeFile(path.join(out, 'manifest.json'), JSON.stringify(manifest(target, version), null, 2) + '\n');
    console.log(`built dist/${target}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build();
