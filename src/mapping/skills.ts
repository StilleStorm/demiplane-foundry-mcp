/**
 * Skill and Lore ranks (plan.skillSteps / loreSteps hold the final rank, 1-4).
 *
 * Demiplane records core/selection/skill/increase/index.eng per pick: args.sourceRow
 * "skill-increase-level-N(-rm)" is a skill increase (+1 rank); "skill-training-<class>",
 * "<engine id>_…_select-skill-…" (a pick for a class, feature or background) are
 * trainings. A skill a fixed source trains (an ABC item's trainedSkills, a rule of the
 * class, a feature or a feat) has no engine, but an increase on it starts from trained:
 *
 *   rank = (trained by a fixed source or a training engine ? 1 : 0) + increases
 *
 * Lores the same, plus Additional Lore (and feats that grant it for a named Lore, e.g.
 * Pahtra Lore): trained, expert at 3, master at 7, legendary at 15.
 */
import { readFileSync } from 'node:fs';
import { fixedTraining, type TreeNode } from '../sf2e/build-tree.js';
import { overlayFile } from '../sf2e/overlay.js';
import { minLevelForRank, SF2E_SKILLS } from '../sf2e/skills.js';
import type { MapContext } from './context.js';

let loreFeats: Record<string, string> | null = null;
function loreFeat(slug: string): string | undefined {
  loreFeats ??= JSON.parse(readFileSync(overlayFile('lore-feats.json'), 'utf8')) as Record<
    string,
    string
  >;
  return slug.startsWith('_') ? undefined : loreFeats[slug];
}

/** Additional Lore's automatic increases: expert at 3, master at 7, legendary at 15. */
export function additionalLoreRank(level: number): number {
  return 1 + [3, 7, 15].filter(l => level >= l).length;
}

/** "Life Science-lore" / "Life Science Lore" -> "Life Science Lore". */
export function loreName(name: string): string {
  const base = name.replace(/[-\s]+lore$/i, '').trim();
  return `${base} Lore`;
}

interface Tally {
  trained: string | null;
  increases: number;
}

export function mapSkills(ctx: MapContext, tree: TreeNode[]): void {
  const { plan, report } = ctx;
  const fixed = fixedTraining(tree, { classSlug: plan.class, choices: plan.choices });
  const skills = new Map<string, Tally>();
  const lores = new Map<string, Tally>();
  const tally = (map: Map<string, Tally>, key: string) => {
    let t = map.get(key);
    if (!t) map.set(key, (t = { trained: null, increases: 0 }));
    return t;
  };

  for (const engine of ctx.view.builder) {
    if (engine.name !== 'core/selection/skill/increase/index.eng') continue;
    const args = engine.args ?? {};
    const row = String(args.sourceRow ?? '');
    const name = String(args.name ?? '');
    const isLore = args.newLore === true || / lore$/i.test(name);
    const key = isLore ? loreName(name) : String(args.slug ?? name).toLowerCase();
    if (!isLore && !SF2E_SKILLS.includes(key)) {
      report.unmapped.push({ kind: 'skill', demiplane: key, reason: 'not an sf2e skill' });
      continue;
    }
    const t = tally(isLore ? lores : skills, key);
    if (/^skill-increase-level-\d+(-rm)?$/.test(row)) t.increases += 1;
    else {
      if (!/^skill-training-/.test(row) && !row.includes('_select-skill-')) {
        report.warnings.push(`${key}: a skill pick from an unknown row, read as a training`);
      }
      if (t.trained) {
        report.warnings.push(`${key} is trained twice on the sheet; counted once`);
      }
      t.trained ??= 'the sheet';
    }
  }

  // Additional Lore, through a feat that names its Lore.
  for (const feat of plan.feats) {
    const lore = loreFeat(feat.slug);
    if (!lore) continue;
    const rank = Math.min(4, additionalLoreRank(plan.level));
    plan.loreSteps[lore] = rank;
    report.assumptions.push(
      `${lore} ${rank}: ${feat.slug} grants Additional Lore (trained, expert at 3, master at 7, legendary at 15)`
    );
    lores.delete(lore);
  }

  const finish = (
    map: Map<string, Tally>,
    out: Record<string, number>,
    fixedSet: Map<string, string>
  ) => {
    for (const [key, t] of map) {
      const trained = t.trained !== null || fixedSet.has(key);
      let rank = (trained ? 1 : 0) + t.increases;
      if (rank > 4) {
        report.warnings.push(`${key}: ${rank} steps on the sheet; legendary (4) is the most`);
        rank = 4;
      }
      if (plan.level < minLevelForRank(rank)) {
        report.warnings.push(
          `${key} would be rank ${rank} at level ${plan.level}, which the rules do not allow; check the sheet`
        );
      }
      if (rank > 0) out[key] = rank;
      if (t.increases > 0 && !trained) {
        report.assumptions.push(
          `${key} ${rank}: no training on the sheet and no fixed source trains it, so its first ` +
            'increase makes it trained'
        );
      }
      if (t.increases > 0 && t.trained === null && fixedSet.has(key)) {
        report.assumptions.push(
          `${key} ${rank}: trained by ${fixedSet.get(key)}, plus ${t.increases} increase(s) on the sheet`
        );
      }
    }
  };
  finish(skills, plan.skillSteps, fixed.skills);
  finish(lores, plan.loreSteps, fixed.lores);
}
