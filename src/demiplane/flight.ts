/**
 * A shared Demiplane sheet is rendered on the server (Next.js): the page carries the
 * React Server Components payload as "flight" chunks, `self.__next_f.push([1,"…"])`,
 * whose strings concatenated form a stream with the character record in it as JSON.
 */
import { isRecord, type DemiplaneRecord } from './record.js';

/** The flight stream of a page: the string chunks, decoded and concatenated. */
export function flightStream(html: string): string {
  const chunks: string[] = [];
  const push = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  for (let m = push.exec(html); m; m = push.exec(html)) {
    chunks.push(JSON.parse(m[1]) as string);
  }
  return chunks.join('');
}

/** The JSON object or array that starts at `start`, as text, or null. */
export function jsonValueAt(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * The character record in a flight stream: the object with "uuid":"<id>" and
 * data.engines. Tries the enclosing objects of each occurrence of the id, nearest first.
 */
export function findRecord(stream: string, characterId: string): DemiplaneRecord | null {
  const marker = `"uuid":"${characterId}"`;
  for (let at = stream.indexOf(marker); at >= 0; at = stream.indexOf(marker, at + 1)) {
    let start = stream.lastIndexOf('{', at);
    for (let tries = 0; start >= 0 && tries < 50; tries++) {
      const raw = jsonValueAt(stream, start);
      if (raw && start + raw.length > at) {
        try {
          const value: unknown = JSON.parse(raw);
          if (isRecord(value) && value.uuid === characterId) return value;
        } catch {
          // Not JSON on its own (a flight row); try the next enclosing object.
        }
      }
      start = stream.lastIndexOf('{', start - 1);
    }
  }
  return null;
}

/** The record of a sheet page, or an error that says why there is none. */
export function recordFromPage(html: string, characterId: string): DemiplaneRecord {
  const stream = flightStream(html);
  if (stream.length === 0) {
    throw new Error(
      'The page has no Demiplane sheet data (no flight chunks): not a shared sheet, or ' +
        'Demiplane changed its page format.'
    );
  }
  const record = findRecord(stream, characterId);
  if (!record) {
    throw new Error(
      `The page has no character ${characterId}: the sheet may be private or removed, or ` +
        'Demiplane changed its page format.'
    );
  }
  return record;
}
