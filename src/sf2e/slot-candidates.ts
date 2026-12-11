/** The feats that fit a feat slot, as far as the data tells (prerequisites are not checked). */
import type { IndexedDoc, Sf2eIndex } from './index-loader.js';

export const SLOT_GROUPS = ['ancestry', 'class', 'skill', 'general', 'archetype'] as const;
export type SlotGroup = (typeof SLOT_GROUPS)[number];

/** The feat categories each slot group takes (the sheet's FeatGroup `supported`). */
const SLOT_CATEGORIES: Record<SlotGroup, string[]> = {
  ancestry: ['ancestry'],
  class: ['class'],
  archetype: ['class'],
  skill: ['skill'],
  general: ['general', 'skill'],
};

export interface SlotQuery {
  group: SlotGroup;
  level: number;
  /** The class slug: a class slot takes feats with its trait. */
  classSlug?: string | null;
  /** The ancestry slug: an ancestry slot takes feats with one of its traits. */
  ancestrySlug?: string | null;
}

export function slotCandidates(index: Sf2eIndex, q: SlotQuery): IndexedDoc[] {
  const ancestryTraits: string[] = q.ancestrySlug
    ? (index.first(q.ancestrySlug, t => t === 'ancestry')?.doc.system.traits?.value ?? []).filter(
        (t: string) => t !== 'humanoid'
      )
    : [];
  const seen = new Set<string>();
  return index.all.filter(e => {
    const s = e.doc.system;
    if (e.doc.type !== 'feat' || !SLOT_CATEGORIES[q.group].includes(s.category)) return false;
    if (Number(s.level?.value ?? 0) > q.level) return false;
    const traits: string[] = s.traits?.value ?? [];
    let fits = true;
    if (q.group === 'class') fits = !!q.classSlug && traits.includes(q.classSlug);
    else if (q.group === 'archetype')
      fits = traits.includes('archetype') || traits.includes('dedication');
    else if (q.group === 'ancestry') fits = traits.some(t => ancestryTraits.includes(t));
    if (!fits || seen.has(e.slug)) return false;
    seen.add(e.slug);
    return true;
  });
}
