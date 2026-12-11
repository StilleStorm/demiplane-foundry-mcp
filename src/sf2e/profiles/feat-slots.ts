/**
 * Demiplane's feat rows (args.sourceRow of a tabula/feat engine) -> the sheet's feat slot.
 * A slot has a group (ancestry, class, skill, general, archetype) and a level; a bonus
 * feat has no group (level: the level it was gained at, or null).
 */

export type FeatRow =
  | { kind: 'slot'; group: 'ancestry' | 'class' | 'skill' | 'general' | 'archetype'; level: number }
  | { kind: 'bonus'; level: number | null; why: string }
  | { kind: 'pick'; parentEngineId: string }
  | { kind: 'feature-pick'; featureSlug: string; level: number | null }
  | { kind: 'unknown' };

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export function classifyFeatRow(
  sourceRow: string | undefined,
  classSlug: string | null,
  classEngineId: string | null
): FeatRow {
  const row = sourceRow ?? '';
  let m: RegExpExecArray | null;
  if (row === 'ancestry-feats') return { kind: 'slot', group: 'ancestry', level: 1 };
  if ((m = /^ancestry-feat-level-(\d+)(-rm)?$/.exec(row))) {
    return { kind: 'slot', group: 'ancestry', level: Number(m[1]) };
  }
  if ((m = /^ancestry-paragon-feat-level-(\d+)$/.exec(row))) {
    return { kind: 'bonus', level: Number(m[1]), why: 'ancestry paragon' };
  }
  if ((m = /^class-feat-level-(\d+)(-rm)?$/.exec(row))) {
    return { kind: 'slot', group: 'class', level: Number(m[1]) };
  }
  if (classSlug && (m = new RegExp(`^${classSlug}-feats-level-(\\d+)$`).exec(row))) {
    return { kind: 'slot', group: 'class', level: Number(m[1]) };
  }
  if ((m = /^skill-feat-level-(\d+)(-rm)?$/.exec(row))) {
    return { kind: 'slot', group: 'skill', level: Number(m[1]) };
  }
  // The operative's Specialized Skill Set: an extra skill feat slot (skillFeatLevels has it).
  if ((m = /^specialized-skill-set-level-(\d+)$/.exec(row))) {
    return { kind: 'slot', group: 'skill', level: Number(m[1]) };
  }
  if ((m = /^general-feat-level-(\d+)(-rm)?$/.exec(row))) {
    return { kind: 'slot', group: 'general', level: Number(m[1]) };
  }
  if ((m = /^archetype-feat-level-(\d+)(-rm)?$/.exec(row))) {
    return { kind: 'slot', group: 'archetype', level: Number(m[1]) };
  }
  if (row === 'manual-sheet-drawer')
    return { kind: 'bonus', level: null, why: 'added on the sheet' };
  // A feat picked by another engine: "<engine id>_select-feat-...".
  if ((m = new RegExp(`^(${UUID})_select-feat-`).exec(row))) {
    return { kind: 'pick', parentEngineId: m[1] };
  }
  // A feat picked by a class feature: "<class engine>_..._<feature>-<uuid>_select-feat-...-level-N-...".
  if (classEngineId && row.startsWith(`${classEngineId}_`)) {
    m = new RegExp(`_([a-z0-9-]+?)-${UUID}_select-feat-.*?(?:level-(\\d+))?-${UUID}$`).exec(row);
    if (m) return { kind: 'feature-pick', featureSlug: m[1], level: m[2] ? Number(m[2]) : null };
  }
  return { kind: 'unknown' };
}

/** The class's feat levels per slot group (the system's *FeatLevels), up to `level`. */
export function slotLevels(
  classSystem: Record<string, any>,
  level: number,
  freeArchetype: boolean
): Record<string, number[]> {
  const of = (key: string): number[] =>
    ((classSystem[key]?.value ?? []) as number[]).filter(l => l <= level).sort((a, b) => a - b);
  const out: Record<string, number[]> = {
    ancestry: of('ancestryFeatLevels'),
    class: of('classFeatLevels'),
    skill: of('skillFeatLevels'),
    general: of('generalFeatLevels'),
  };
  if (freeArchetype) out.archetype = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20].filter(l => l <= level);
  return out;
}
