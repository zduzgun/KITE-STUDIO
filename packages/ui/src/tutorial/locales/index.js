// SPDX-License-Identifier: Apache-2.0
// Lazy per-locale dictionary loader so users download only their active language chunk.

const localeCache = new Map();

export async function loadLocaleStrings(locale = 'en') {
  const norm = String(locale || 'en').toLowerCase() === 'tr' ? 'tr' : 'en';
  if (localeCache.has(norm)) {
    return localeCache.get(norm);
  }
  const mod = norm === 'tr' ? await import('./tr.js') : await import('./en.js');
  const strings = norm === 'tr' ? mod.TR_STRINGS : mod.EN_STRINGS;
  localeCache.set(norm, strings);
  return strings;
}

export function getCachedLocaleStrings(locale = 'en') {
  const norm = String(locale || 'en').toLowerCase() === 'tr' ? 'tr' : 'en';
  return localeCache.get(norm) || null;
}
