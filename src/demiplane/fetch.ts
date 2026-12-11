/**
 * One anonymous GET of a shared sheet page: no login, no cookies, no retries. Redirects
 * are followed only within app.demiplane.com, and the page is read up to a size cap.
 */
import { recordFromPage } from './flight.js';
import type { DemiplaneRecord } from './record.js';
import { parseSheetUrl, type SheetLink } from './url.js';

export const USER_AGENT =
  'demiplane-foundry-mcp (+https://github.com/StilleStorm/demiplane-foundry-mcp)';
export const MAX_PAGE_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

export async function readCapped(response: Response, max: number, what: string): Promise<Buffer> {
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > max) throw new Error(`${what} is larger than ${max / 1024 / 1024} MB`);
  if (!response.body) return Buffer.alloc(0);
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > max) throw new Error(`${what} is larger than ${max / 1024 / 1024} MB`);
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts);
}

/** GET with redirects re-checked by `allowed` (at most 5). */
export async function getChecked(
  url: string,
  allowed: (url: URL) => boolean,
  init: RequestInit,
  fetchImpl: typeof fetch
): Promise<Response> {
  let current = new URL(url);
  for (let hop = 0; hop < 6; hop++) {
    if (!allowed(current)) throw new Error(`Refusing to fetch ${current.origin}`);
    const response = await fetchImpl(current, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      current = new URL(response.headers.get('location')!, current);
      continue;
    }
    return response;
  }
  throw new Error('Too many redirects');
}

export async function fetchSheet(
  input: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ link: SheetLink; record: DemiplaneRecord }> {
  const link = parseSheetUrl(input);
  const response = await getChecked(
    link.url,
    u => u.protocol === 'https:' && u.hostname === 'app.demiplane.com',
    { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT }, credentials: 'omit' },
    fetchImpl
  );
  if (response.status === 404) {
    throw new Error(`Demiplane has no sheet at ${link.url} (HTTP 404): check the link`);
  }
  if (!response.ok) throw new Error(`Demiplane answered HTTP ${response.status} for ${link.url}`);
  const html = (await readCapped(response, MAX_PAGE_BYTES, 'The sheet page')).toString('utf8');
  return { link, record: recordFromPage(html, link.characterId) };
}
