/**
 * A character's portrait: the sheet's avatar image. Only from Demiplane's own image hosts,
 * https only, redirects re-checked, read up to 8 MB, and only a real PNG, JPEG, GIF or
 * WebP (by its bytes). Whether to use a player's portrait is the GM's call.
 */
import { getChecked, readCapped, USER_AGENT } from './fetch.js';
import type { RecordView } from './record.js';
import { sniffImageType } from '../files/safe-write.js';

export const MAX_PORTRAIT_BYTES = 8 * 1024 * 1024;

const HOSTS = [
  /^demiplane-prod-app-avatar\.s3\.[a-z0-9-]+\.amazonaws\.com$/,
  /^([a-z0-9-]+\.)*demiplane\.com$/,
];

export function isPortraitHost(url: URL): boolean {
  return url.protocol === 'https:' && HOSTS.some(h => h.test(url.hostname));
}

/** The sheet's portrait link, if it is one this reader would fetch. */
export function portraitUrl(view: RecordView): string | null {
  for (const candidate of [view.text('character_avatar'), view.record.avatar_url]) {
    if (typeof candidate !== 'string' || !candidate) continue;
    try {
      if (isPortraitHost(new URL(candidate))) return candidate;
    } catch {
      // not a link
    }
  }
  return null;
}

export async function fetchPortrait(
  url: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ bytes: Buffer; mimeType: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Not a link: ${url}`);
  }
  if (!isPortraitHost(parsed)) {
    throw new Error('Portraits are fetched only over https from Demiplane image hosts');
  }
  const response = await getChecked(
    url,
    isPortraitHost,
    { headers: { Accept: 'image/*', 'User-Agent': USER_AGENT }, credentials: 'omit' },
    fetchImpl
  );
  if (!response.ok) throw new Error(`The image host answered HTTP ${response.status}`);
  const bytes = await readCapped(response, MAX_PORTRAIT_BYTES, 'The portrait');
  const mimeType = sniffImageType(bytes);
  if (!mimeType) throw new Error('The portrait is not a PNG, JPEG, GIF or WebP image');
  return { bytes, mimeType };
}
