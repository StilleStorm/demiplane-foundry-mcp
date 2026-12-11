/** demiplane-lookup: search the sf2e index (to answer a question, or check a slug). */
import { z } from 'zod';
import type { IndexedDoc, Sf2eIndex } from '../sf2e/index-loader.js';
import { kindFilter, type ResolveKind } from '../sf2e/resolver.js';
import { SLOT_GROUPS, slotCandidates } from '../sf2e/slot-candidates.js';

const TYPES = [
  'ancestry',
  'heritage',
  'background',
  'class',
  'class-feature',
  'feat',
  'spell',
  'item',
  'deity',
] as const;

export const lookupInput = {
  query: z
    .string()
    .min(2)
    .optional()
    .describe('Words of the name or slug, e.g. "sniper" or "quick repair"'),
  slot: z
    .object({
      group: z.enum(SLOT_GROUPS),
      level: z.number().int().min(1).max(20),
      class: z.string().optional().describe('The class slug (needed for a class slot)'),
      ancestry: z.string().optional().describe('The ancestry slug (needed for an ancestry slot)'),
    })
    .optional()
    .describe('List the feats that fit a feat slot (an open slot question gives this object)'),
  type: z.enum(TYPES).optional().describe('Only this kind of entry'),
  category: z
    .string()
    .optional()
    .describe('Feats only: ancestry, class, skill, general, classfeature'),
  maxLevel: z
    .number()
    .int()
    .min(0)
    .max(25)
    .optional()
    .describe('Only entries of this level or lower'),
  limit: z.number().int().min(1).max(100).optional().describe('At most this many results (25)'),
  offset: z.number().int().min(0).optional().describe('Skip this many results (paging)'),
};
const ArgsSchema = z.object(lookupInput);

export interface LookupHit {
  slug: string;
  name: string;
  type: string;
  category?: string;
  level?: number;
  traits: string[];
  pack: string;
}

export interface LookupResult {
  index: string;
  total: number;
  offset: number;
  nextOffset?: number;
  results: LookupHit[];
}

function summary(e: IndexedDoc): LookupHit {
  const s = e.doc.system as {
    category?: unknown;
    level?: { value?: unknown };
    traits?: { value?: unknown };
  };
  const traits = Array.isArray(s.traits?.value) ? s.traits.value.map(String) : [];
  return {
    slug: e.slug,
    name: e.doc.name,
    type: e.doc.type,
    ...(typeof s.category === 'string' && s.category ? { category: s.category } : {}),
    ...(typeof s.level?.value === 'number' ? { level: s.level.value } : {}),
    traits,
    pack: e.pack,
  };
}

function levelOf(e: IndexedDoc): number {
  const level = (e.doc.system as { level?: { value?: unknown } }).level?.value;
  return typeof level === 'number' ? level : 0;
}

export function lookup(args: z.infer<typeof ArgsSchema>, index: Sf2eIndex): LookupResult {
  if (!args.query && !args.slot) throw new Error('Give query (words to search) or slot');
  const words = (args.query ?? '')
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean);
  const ok = args.type ? kindFilter(args.type as ResolveKind) : () => true;
  const pool = args.slot
    ? slotCandidates(index, {
        group: args.slot.group,
        level: args.slot.level,
        classSlug: args.slot.class ?? null,
        ancestrySlug: args.slot.ancestry ?? null,
      })
    : index.all;
  if (args.slot?.group === 'class' && !args.slot.class)
    throw new Error('A class slot needs slot.class');
  if (args.slot?.group === 'ancestry' && !args.slot.ancestry) {
    throw new Error('An ancestry slot needs slot.ancestry');
  }
  const hits = pool.filter(e => {
    if (!ok(e)) return false;
    if (args.category && e.doc.system.category !== args.category) return false;
    if (args.maxLevel !== undefined && levelOf(e) > args.maxLevel) {
      return false;
    }
    const hay = `${e.slug} ${e.doc.name.toLowerCase()}`;
    return words.every(w => hay.includes(w));
  });
  const exact = (e: IndexedDoc) => (e.slug === words.join('-') ? 0 : 1);
  hits.sort(
    (a, b) =>
      exact(a) - exact(b) ||
      (args.slot ? 0 : a.slug.length - b.slug.length) ||
      a.slug.localeCompare(b.slug)
  );
  const limit = args.limit ?? 25;
  const offset = args.offset ?? 0;
  const page = hits.slice(offset, offset + limit);
  return {
    index: index.version,
    total: hits.length,
    offset,
    ...(offset + page.length < hits.length ? { nextOffset: offset + page.length } : {}),
    results: page.map(summary),
  };
}
