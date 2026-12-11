/**
 * What the sheet has and a plan cannot carry, reported as counts: the text itself (item
 * names typed in, notes, languages) is never copied into the report.
 */
import { UUID } from '../demiplane/record.js';
import type { MapContext } from './context.js';

/** Sheet values a mapper reads. */
const READ = [
  /^character_name$/,
  /^character_level$/,
  /^exp$/,
  /^character_hero-points$/,
  /^character_hit-points_current$/,
  /^character_focus_current$/,
  /^character_currency_(credits|upb|copper|silver|gold|platinum)$/,
  /^ancestry-boost-option$/,
  /^character_hand_(primary|offhand|both)_equipped[-_]id$/,
  /^<U>(_[a-z0-9-]+-<U>)?-is-equipped$/,
  /^<U>--quantity$/,
  /^character_spell-feature_.+_spell-slots_rank-\d+_current$/,
  /^character_other-items-freetext$/,
  /^character_avatar$/,
];

const GAPS: [RegExp, string][] = [
  [/^<U>-override-name$/, 'item(s) renamed on the sheet: the plan uses the compendium names'],
  [
    /^<U>--(bulk|check-penalty--add|strength-score--add|defense-prof)$/,
    'manual armor/item override(s) (Bulk, check penalty, Strength, proficiency): Foundry computes these',
  ],
  [
    /^<U>-(attack-prof|attack-attribute|attack-base-damage-flat-damage--attribute)$/,
    'manual weapon override(s) (attack proficiency or attribute): Foundry computes these',
  ],
  [/^character_attack_[a-z_]+_prof$/, 'manual attack proficiency override(s)'],
  [/^list--item-upgrades--<U>-max--add$/, 'upgrade slot override(s)'],
  [
    /^character_[a-z0-9-]+-<U>-\d+-lore_name$/,
    "renamed background Lore(s): Foundry keeps the background's own Lore",
  ],
  [
    /^character-languages-user$/,
    'language list typed on the sheet: languages are not part of a plan',
  ],
  [/^value--item-magazine-current--<U>$/, 'loaded magazine state(s): not part of a plan'],
];

const KNOWN_KINDS = new Set([
  'ancestry',
  'heritage',
  'background',
  'class',
  'class-feature',
  'feat',
  'spell',
  'item',
]);
const KNOWN_ENGINES = new Set([
  'core/character.eng',
  'core/selection/attribute/boost.eng',
  'core/selection/skill/increase/index.eng',
  'core/selection/skill/custom-selection/index.eng',
  'shared/selection/generic-choice/index.eng',
]);

export function reportGaps(ctx: MapContext): void {
  const counts = new Map<string, number>();
  let ignored = 0;
  for (const [key, value] of ctx.view.custom) {
    const shape = key.replace(new RegExp(UUID.source, 'g'), '<U>');
    if (READ.some(re => re.test(shape))) continue;
    if (/--overridden$/.test(shape)) continue;
    const gap = GAPS.find(([re]) => re.test(shape));
    const set = value !== null && value !== '' && value !== 0 && value !== undefined;
    if (gap && set) counts.set(gap[1], (counts.get(gap[1]) ?? 0) + 1);
    else if (!gap) ignored += 1;
  }
  for (const [what, n] of counts) ctx.report.warnings.push(`Not in the plan: ${n} ${what}`);
  if (ignored > 0) {
    ctx.report.warnings.push(
      `${ignored} other sheet value(s) (notes, appearance, sheet layout) are not read`
    );
  }
  for (const engine of ctx.view.builder) {
    const m = /^tabula\/([^/]+)\//.exec(engine.name);
    if (m ? KNOWN_KINDS.has(m[1]) : KNOWN_ENGINES.has(engine.name)) continue;
    ctx.report.unmapped.push({
      kind: m ? m[1] : 'engine',
      demiplane: engine.name.replace(/^tabula\/[^/]+\//, '').replace(/\.eng$/, ''),
      reason: m
        ? `the reader does not map ${m[1]} entries (companions, drones and deities are not part of a plan)`
        : 'an engine the reader does not know',
    });
  }
}
