/**
 * Feats (tabula/feat/<slug>.eng) into the sheet's slots, from args.sourceRow
 * (src/sf2e/profiles/feat-slots.ts). Nothing is moved or dropped on the reader's own:
 * - a slot the sheet fills twice asks which feat is in it (feats.<group>.<level>) and
 *   whether the others are kept as bonus feats or dropped (feats.<group>.<level>.others);
 * - a feat in a slot the class does not have, in an unknown row, or picked by an item
 *   with no question for it asks keep-as-bonus or drop (feats.keep.<slug>);
 * - a slot the sheet leaves empty goes to plan.openSlots (the build leaves it for the
 *   player) with an optional question (feats.<group>.<level>) whose answer fills it.
 * Bonus feats Demiplane records as such (ancestry paragon, added by hand, given by a
 * feature) stay bonus feats. A feat another item picked answers that item's question and
 * is listed as a bonus feat (the builder does not add it twice).
 */
import { classifyFeatRow, slotLevels, type FeatRow } from '../sf2e/profiles/feat-slots.js';
import { questionForItem } from '../sf2e/choices.js';
import type { IndexedDoc } from '../sf2e/index-loader.js';
import { slotCandidates, type SlotGroup } from '../sf2e/slot-candidates.js';
import { setChoice } from './choices.js';
import type { MapContext, PlanFeat } from './context.js';

const MAX_OPTIONS = 40;

/**
 * A feat the sheet has where the plan has no place for it (a slot the class lacks, a row
 * the reader does not know): asked whether to keep it as a bonus feat or drop it.
 */
function keepOrDrop(ctx: MapContext, entry: IndexedDoc, why: string, level: number | null): void {
  const id = `feats.keep.${entry.slug}`;
  const given = ctx.answer(id);
  if (given === 'bonus') {
    ctx.plan.feats.push({ slug: entry.slug, group: null, level });
    ctx.report.assumptions.push(`${entry.doc.name}: kept as a bonus feat, as answered`);
  } else if (given === 'drop') {
    ctx.report.assumptions.push(`${entry.doc.name}: left out, as answered`);
  } else {
    ctx.ask({
      id,
      question: `${entry.doc.name} ${why}. Keep it as a bonus feat, or drop it?`,
      options: ['bonus', 'drop'],
    });
  }
}

export function mapFeats(ctx: MapContext): void {
  const { plan, report, view } = ctx;
  const classSlug = plan.class;
  const rows: { entry: IndexedDoc; row: FeatRow; demiplane: string }[] = [];
  for (const { engine, slug } of view.ofKind('feat')) {
    const row = classifyFeatRow(
      engine.args?.sourceRow as string | undefined,
      classSlug,
      ctx.classEngineId
    );
    if (row.kind === 'slot' && row.group === 'archetype') ctx.freeArchetype = true;
    const entry = ctx.resolve('feat', slug, engine.args?.name as string | undefined);
    if (!entry) continue;
    ctx.remember(engine, 'feat', slug, entry);
    rows.push({ entry, row, demiplane: slug });
  }
  if (ctx.freeArchetype) {
    report.assumptions.push(
      'The sheet fills archetype feat slots, so it uses the Free Archetype variant: turn it on ' +
        'in Foundry (sf2e system settings) before building'
    );
  }

  const levels = slotLevels(ctx.classEntry?.doc.system ?? {}, plan.level, ctx.freeArchetype);
  const taken = new Map<string, string>();
  const add = (feat: PlanFeat) => plan.feats.push(feat);
  // Slots the sheet fills more than once: which feat is in the slot is asked.
  const occupants = new Map<string, string[]>();
  for (const { entry, row } of rows) {
    if (row.kind !== 'slot' || row.level > plan.level) continue;
    if (!(levels[row.group] ?? []).includes(row.level)) continue;
    const key = `${row.group}-${row.level}`;
    occupants.set(key, [...(occupants.get(key) ?? []), entry.slug]);
  }
  for (const { entry, row, demiplane } of rows) {
    switch (row.kind) {
      case 'slot': {
        const key = `${row.group}-${row.level}`;
        if (row.level > plan.level || !(levels[row.group] ?? []).includes(row.level)) {
          keepOrDrop(
            ctx,
            entry,
            `is in a ${row.group} feat slot of level ${row.level}, which a level ${plan.level} ` +
              `${classSlug ?? 'character'} does not have`,
            row.level <= plan.level ? row.level : null
          );
        } else if (occupants.get(key)!.length > 1) {
          // Which feat is in the slot, and what becomes of the others: both asked.
          const id = `feats.${row.group}.${row.level}`;
          const all = occupants.get(key)!;
          const given = ctx.answer(id);
          const others = ctx.answer(`${id}.others`);
          const chosen = typeof given === 'string' && all.includes(given) ? given : null;
          if (!chosen) {
            ctx.ask({
              id,
              question:
                `The sheet puts ${all.length} feats (${all.join(', ')}) in the ${row.group} feat ` +
                `slot of level ${row.level}. Which one is in the slot?`,
              options: all,
            });
          }
          if (others !== 'bonus' && others !== 'drop') {
            ctx.ask({
              id: `${id}.others`,
              question:
                `And the other feat(s) of that ${row.group} slot of level ${row.level}: keep them ` +
                'as bonus feats, or drop them?',
              options: ['bonus', 'drop'],
            });
          }
          if (chosen === entry.slug && !taken.has(key)) {
            taken.set(key, entry.doc.name);
            add({ slug: entry.slug, group: row.group, level: row.level });
          } else if (chosen && others === 'bonus') {
            add({ slug: entry.slug, group: null, level: row.level });
          } else if (chosen && others === 'drop') {
            report.assumptions.push(`${entry.doc.name}: left out, as answered`);
          }
        } else {
          taken.set(key, entry.doc.name);
          add({ slug: entry.slug, group: row.group, level: row.level });
        }
        break;
      }
      case 'bonus':
        add({ slug: entry.slug, group: null, level: row.level });
        if (row.why === 'ancestry paragon') {
          report.assumptions.push(
            `${entry.doc.name}: an ancestry paragon feat on Demiplane (level ${row.level}), ` +
              'listed as a bonus feat'
          );
        }
        break;
      case 'pick': {
        const parent = ctx.resolved.get(row.parentEngineId)?.entry ?? null;
        const question = parent ? questionForItem(parent, entry) : null;
        if (parent && question) {
          setChoice(ctx, parent, question.flag, entry.slug);
          add({ slug: entry.slug, group: null, level: null });
        } else {
          keepOrDrop(
            ctx,
            entry,
            `was picked by ${parent?.doc.name ?? 'an item not in the plan'}, which asks no question it answers`,
            null
          );
        }
        break;
      }
      case 'feature-pick': {
        const asker = ctx.index.first(row.featureSlug, t => t === 'feat');
        const question = asker ? questionForItem(asker, entry) : null;
        if (asker && question) {
          setChoice(ctx, asker, question.flag, entry.slug);
          add({ slug: entry.slug, group: null, level: null });
        } else {
          add({ slug: entry.slug, group: null, level: row.level });
          report.assumptions.push(
            `${entry.doc.name}: the feat ${asker?.doc.name ?? row.featureSlug} gives` +
              `${row.level ? ` at level ${row.level}` : ''}, listed as a bonus feat`
          );
        }
        break;
      }
      default:
        keepOrDrop(ctx, entry, `(${demiplane}) is in a feat row the reader does not know`, null);
    }
  }

  // Slots the sheet leaves empty: the plan needs one feat in each.
  for (const [group, list] of Object.entries(levels)) {
    for (const level of list) {
      if (taken.has(`${group}-${level}`)) continue;
      if ((occupants.get(`${group}-${level}`)?.length ?? 0) > 1) {
        // Asked above; until answered, the slot is open and its feats are left out.
        (plan.openSlots ??= []).push({ group: group as NonNullable<PlanFeat['group']>, level });
        continue;
      }
      const id = `feats.${group}.${level}`;
      const given = ctx.answer(id);
      if (typeof given === 'string' && given) {
        plan.feats.push({ slug: given, group: group as PlanFeat['group'], level });
        report.assumptions.push(`${id}: ${given}, as answered`);
        continue;
      }
      // Left open for the player to choose in Foundry; the question offers the feats that fit.
      (plan.openSlots ??= []).push({ group: group as NonNullable<PlanFeat['group']>, level });
      const slot = { group: group as SlotGroup, level, classSlug, ancestrySlug: plan.ancestry };
      const candidates = slotCandidates(ctx.index, slot)
        .map(e => e.slug)
        .sort();
      ctx.ask({
        id,
        question:
          `The ${group} feat slot of level ${level} is empty on the sheet. Which feat goes in it? ` +
          'Unanswered, it stays open for the player to choose in Foundry.',
        optional: true,
        ...(candidates.length <= MAX_OPTIONS
          ? { options: candidates }
          : {
              filter:
                `a ${group === 'general' ? 'general or skill' : group} feat of level ${level} or ` +
                `lower${group === 'class' ? ` with the ${classSlug} trait` : ''}: ` +
                `${candidates.length} fit; demiplane-lookup with slot ${JSON.stringify({
                  group,
                  level,
                  ...(group === 'class' ? { class: classSlug } : {}),
                  ...(group === 'ancestry' ? { ancestry: plan.ancestry } : {}),
                })} lists them (query narrows them down)`,
            }),
      });
    }
  }
}
