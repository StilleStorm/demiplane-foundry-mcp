/**
 * Spellcasting the system data does not hold: which entry a class casts from, its name,
 * where its tradition comes from, and its slot table. Demiplane does not store any of it
 * either (only the slots a sheet has used), so a plan's entries are derived from these.
 */

export type Tradition = 'arcane' | 'divine' | 'occult' | 'primal';

export interface CasterProfile {
  classSlug: string;
  /** Demiplane's spell feature (parentSpellFeature / builder-spell-section--<feature>--N). */
  demiplaneFeature: string;
  /** The plan's spellcasting key. */
  entryKey: 'spontaneous' | 'prepared';
  type: 'spontaneous' | 'prepared';
  /** A fixed tradition, or the flag a rule of the build tree sets (a connection, a paradox). */
  tradition: { fixed: Tradition } | { flag: string };
  slots: (level: number) => Record<string, number>;
  /** The focus entry: its name, and the feature that gives the initial focus spell. */
  focus?: { name: (tradition: Tradition) => string; initialFeature?: string };
  /** What the table was checked against. */
  verified: string;
}

/**
 * A spontaneous full caster (the d51023b table of the bridge's earlier reader): ranks up
 * to half the level rounded up (9 at most), 3 slots in a rank gained this level, 4 after;
 * one 10th-rank slot from level 19.
 */
export function spontaneousSlots(level: number): Record<string, number> {
  const slots: Record<string, number> = {};
  const highest = Math.min(9, Math.ceil(level / 2));
  for (let rank = 1; rank <= highest; rank++) slots[String(rank)] = level >= 2 * rank ? 4 : 3;
  if (level >= 19) slots['10'] = 1;
  return slots;
}

/**
 * The technomancer (prepared): 5 cantrips; a new rank at odd levels with 2 slots, 3 from
 * two levels later; one 10th-rank slot from level 19. Reconstructed from the bridge's
 * level 12 example (ranks 1-5 x3, rank 6 x2); not checked against a Demiplane sheet.
 */
export function technomancerSlots(level: number): Record<string, number> {
  const slots: Record<string, number> = { '0': 5 };
  const highest = Math.min(9, Math.ceil(level / 2));
  for (let rank = 1; rank <= highest; rank++) slots[String(rank)] = level >= 2 * rank + 1 ? 3 : 2;
  if (level >= 19) slots['10'] = 1;
  return slots;
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export const CASTERS: CasterProfile[] = [
  {
    classSlug: 'mystic',
    demiplaneFeature: 'mystic-spellcasting',
    entryKey: 'spontaneous',
    type: 'spontaneous',
    tradition: { flag: 'flags.system.mystic.tradition' },
    slots: spontaneousSlots,
    focus: { name: t => `${cap(t)} Focus Spells`, initialFeature: 'initial-epiphany' },
    verified: 'a level 4 Demiplane mystic (current slots 4/4) and the bridge example',
  },
  {
    classSlug: 'witchwarper',
    demiplaneFeature: 'witchwarper-spellcasting',
    entryKey: 'spontaneous',
    type: 'spontaneous',
    tradition: { flag: 'flags.system.witchwarper.tradition' },
    slots: spontaneousSlots,
    focus: { name: () => 'Warp Spells', initialFeature: 'paradox' },
    verified: "the bridge's level 20 example only",
  },
  {
    classSlug: 'technomancer',
    demiplaneFeature: 'technomancer-spellcasting',
    entryKey: 'prepared',
    type: 'prepared',
    tradition: { fixed: 'arcane' },
    slots: technomancerSlots,
    focus: { name: () => 'Magic Hacks' },
    verified: "the bridge's level 12 example only",
  },
];

export function entryName(type: 'spontaneous' | 'prepared', tradition: Tradition): string {
  return `${cap(tradition)} ${cap(type)} Spells`;
}

/** Spellcaster proficiency features: each one at or below the level raises the rank. */
export const SPELLCASTER_STEPS = [
  'expert-spellcaster',
  'master-spellcaster',
  'legendary-spellcaster',
];

/**
 * Archetype spellcasting (Basic/Expert/Master <Class> Spellcasting): one slot per rank,
 * rank 1 at 4, 2 at 6, 3 at 8 (Basic), 4 at 12, 5 at 14, 6 at 16 (Expert), 7 at 18,
 * 8 at 20 (Master); the entry's proficiency is 1, 2 or 3 with the highest feat.
 */
export function archetypeSlots(
  level: number,
  feats: { basic: boolean; expert: boolean; master: boolean }
): Record<string, number> {
  const table: [number, number, keyof typeof feats][] = [
    [1, 4, 'basic'],
    [2, 6, 'basic'],
    [3, 8, 'basic'],
    [4, 12, 'expert'],
    [5, 14, 'expert'],
    [6, 16, 'expert'],
    [7, 18, 'master'],
    [8, 20, 'master'],
  ];
  const slots: Record<string, number> = {};
  for (const [rank, at, feat] of table) if (feats[feat] && level >= at) slots[String(rank)] = 1;
  return slots;
}
