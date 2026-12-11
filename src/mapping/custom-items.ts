/**
 * The sheet's free-text equipment (character_other-items-freetext): homebrew items, as
 * typed (name only). One item per line; a line with bracketed parts ("[a], [b], c, d")
 * is a list: each [...] is an item, and so is each comma-separated part outside them.
 */
import type { MapContext } from './context.js';

export const MAX_CUSTOM_ITEMS = 100;

export function mapCustomItems(ctx: MapContext): void {
  const text = ctx.view.text('character_other-items-freetext');
  if (!text) return;
  const names = splitFreeText(text).map(l => (l.length > 200 ? `${l.slice(0, 197)}...` : l));
  if (names.length === 0) return;
  if (names.length > MAX_CUSTOM_ITEMS) {
    ctx.report.warnings.push(
      `The free-text equipment has ${names.length} lines; the first ${MAX_CUSTOM_ITEMS} are kept`
    );
  }
  ctx.plan.customItems = names
    .slice(0, MAX_CUSTOM_ITEMS)
    .map(name => ({ name, type: 'equipment' as const }));
  ctx.report.assumptions.push(
    `${ctx.plan.customItems.length} homebrew item(s) from the free-text equipment, one per line ` +
      'or per part of a bracketed list (Foundry creates them as plain equipment)'
  );
}

/** Item names of the free text: lines, and the bracketed lists on a line. */
export function splitFreeText(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*[-*•]\s*/, '').trim();
    if (!line) continue;
    if (!/\[[^\]]*\]/.test(line)) {
      out.push(line);
      continue;
    }
    // In order: a [...] is an item; outside brackets, commas (not inside ( )) separate items.
    let part = '';
    let depth = 0;
    let bracket: string | null = null;
    const flush = (text: string) => {
      if (text.trim()) out.push(text.trim());
    };
    for (const ch of line) {
      if (bracket !== null) {
        if (ch === ']') {
          flush(bracket);
          bracket = null;
        } else bracket += ch;
        continue;
      }
      if (ch === '[') {
        flush(part);
        part = '';
        bracket = '';
      } else if (ch === ',' && depth === 0) {
        flush(part);
        part = '';
      } else {
        if (ch === '(') depth += 1;
        if (ch === ')') depth = Math.max(0, depth - 1);
        part += ch;
      }
    }
    flush(bracket ?? part);
  }
  return out;
}
