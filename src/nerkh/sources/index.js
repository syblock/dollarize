// Copied from nerkh/src/sources/index.js; tejaratnews is left out on purpose.
import { safeAdapter } from '../source.js';
import { tgju } from './tgju.js';
import { alanchand } from './alanchand.js';
import { bonbast } from './bonbast.js';
import { navasan } from './navasan.js';
import { eghtesadnews } from './eghtesadnews.js';

export const sources = [tgju, alanchand, bonbast, navasan, eghtesadnews].map(safeAdapter);

export function getSource(id) {
  return sources.find((s) => s.id === id) || null;
}
