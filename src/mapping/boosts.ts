/**
 * Attribute boosts (core/selection/attribute/boost.eng): args.slug is the attribute, and
 * args.sourceRow the boost set: ancestry-boosts, background-boosts or
 * attribute-boosts-level-N(-rm). Demiplane stores the free picks only; fixed boosts come
 * from the ancestry or background itself. "Alternate ancestry boosts" (two free boosts,
 * no flaw) is the sheet value ancestry-boost-option = two-boosts.
 */
import { BOOST_LEVELS } from '../vendor/bridge/sf2e-character-builder.js';
import { ATTRIBUTES } from '../sf2e/skills.js';
import type { MapContext } from './context.js';

export function mapBoosts(ctx: MapContext): void {
  const { plan, report, view } = ctx;
  const ancestry: string[] = [];
  for (const engine of view.builder) {
    if (engine.name !== 'core/selection/attribute/boost.eng') continue;
    const args = engine.args ?? {};
    const attr = ATTRIBUTES[String(args.slug ?? args.name ?? '').toLowerCase()];
    const row = String(args.sourceRow ?? '');
    if (!attr) {
      report.unmapped.push({
        kind: 'boost',
        demiplane: String(args.slug),
        reason: 'not an attribute',
      });
      continue;
    }
    const level = /^attribute-boosts-level-(\d+)(-rm)?$/.exec(row);
    if (row === 'ancestry-boosts') ancestry.push(attr);
    else if (row === 'background-boosts') plan.boosts.background.push(attr);
    else if (level && BOOST_LEVELS.includes(level[1]))
      (plan.boosts.levels[level[1]] ??= []).push(attr);
    else
      report.unmapped.push({
        kind: 'boost',
        demiplane: `${attr} (${row})`,
        reason: 'unknown boost set',
      });
  }

  const option = view.text('ancestry-boost-option');
  const ancestryEntry = ctx.plan.ancestry
    ? ctx.index.first(ctx.plan.ancestry, t => t === 'ancestry')
    : undefined;
  const backgroundEntry = ctx.plan.background
    ? ctx.index.first(ctx.plan.background, t => t === 'background')
    : undefined;
  if (option === 'two-boosts') {
    plan.boosts.alternateAncestry = true;
    plan.boosts.ancestry = limitPicks(
      ctx,
      'boosts.ancestry',
      'alternate ancestry boosts',
      ancestry,
      2
    );
  } else {
    if (option && option !== 'default') {
      report.warnings.push(`Unknown ancestry boost option "${option}"; read as the default`);
    }
    const free = ancestryEntry ? freeBoosts(ancestryEntry.doc.system.boosts) : null;
    plan.boosts.ancestry =
      free === null
        ? ancestry
        : limitPicks(
            ctx,
            'boosts.ancestry',
            `${ancestryEntry!.doc.name}'s free boosts`,
            ancestry,
            free
          );
  }
  const bgFree = backgroundEntry ? freeBoosts(backgroundEntry.doc.system.boosts) : null;
  if (bgFree !== null) {
    plan.boosts.background = limitPicks(
      ctx,
      'boosts.background',
      `${backgroundEntry!.doc.name}'s boosts`,
      plan.boosts.background,
      bgFree
    );
  }
  const overfull = new Set<string>();
  for (const [lvl, attrs] of Object.entries(plan.boosts.levels)) {
    if (Number(lvl) > plan.level) {
      report.warnings.push(`Boosts of level ${lvl} on a level ${plan.level} sheet; left out`);
      delete plan.boosts.levels[lvl];
    } else if (attrs.length > 4) {
      overfull.add(lvl);
      const picked = limitPicks(ctx, `boosts.levels.${lvl}`, `level ${lvl} boosts`, attrs, 4);
      if (picked.length === 4) plan.boosts.levels[lvl] = picked;
      else delete plan.boosts.levels[lvl];
    } else if (attrs.length < 4) {
      report.warnings.push(`Level ${lvl} has ${attrs.length} boosts instead of 4`);
    }
  }
  for (const lvl of BOOST_LEVELS.filter(l => Number(l) <= plan.level)) {
    if (!plan.boosts.levels[lvl] && !overfull.has(lvl)) {
      const id = `boosts.levels.${lvl}`;
      const given = ctx.answer(id);
      if (Array.isArray(given)) plan.boosts.levels[lvl] = given.map(String);
      else {
        ctx.ask({
          id,
          question: `The sheet has no attribute boosts for level ${lvl}: which four attributes?`,
          options: ['str', 'dex', 'con', 'int', 'wis', 'cha'],
        });
      }
    }
  }

  // A choosable flaw (e.g. Lashunta) is not on the sheet: ask, never guess.
  if (ancestryEntry && !plan.boosts.alternateAncestry) {
    const open = Object.values<any>(ancestryEntry.doc.system.flaws ?? {}).filter(
      f => (f?.value ?? []).length > 1
    );
    if (open.length > 0) {
      const given = ctx.answer('boosts.flaws');
      if (Array.isArray(given)) plan.boosts.flaws = given.map(String);
      else {
        ctx.ask({
          id: 'boosts.flaws',
          question: `${ancestryEntry.doc.name} has a flaw to choose, which the sheet does not record: which attribute(s)?`,
          options: [...new Set(open.flatMap(f => f.value as string[]))],
        });
      }
    }
  }

  // The key attribute, when the class offers a choice: not on the sheet.
  const keyOptions: string[] = ctx.classEntry?.doc.system.keyAbility?.value ?? [];
  if (keyOptions.length > 1) {
    const given = ctx.answer('keyAttribute');
    if (typeof given === 'string' && keyOptions.includes(given)) plan.keyAttribute = given;
    else {
      ctx.ask({
        id: 'keyAttribute',
        question: `${ctx.classEntry!.doc.name} lets the player choose the key attribute, which the sheet does not record: which one?`,
        options: keyOptions,
      });
    }
  }
}

/** How many boosts of an ancestry or background are picked (not fixed): Demiplane stores those. */
function freeBoosts(boosts: unknown): number | null {
  if (!boosts || typeof boosts !== 'object') return null;
  return Object.values<any>(boosts).filter(b => (b?.value ?? []).length > 1).length;
}

/**
 * The sheet's picks of a boost set, if no more than allowed. More (a left-over, e.g. after
 * switching to alternate ancestry boosts) is a question: which `allowed` of them, the
 * sheet's order given as a hint. Until answered, the set is left empty.
 */
function limitPicks(
  ctx: MapContext,
  id: string,
  what: string,
  picks: string[],
  allowed: number
): string[] {
  if (picks.length <= allowed) return picks;
  const given = ctx.answer(id);
  if (Array.isArray(given) && given.length === allowed) {
    const left = [...picks];
    const ok = given.every(g => {
      const i = left.indexOf(String(g));
      if (i < 0) return false;
      left.splice(i, 1);
      return true;
    });
    if (ok) return given.map(String);
  }
  ctx.ask({
    id,
    question:
      `The sheet holds ${picks.length} ${what} (in this order: ${picks.join(', ')}) where ` +
      `${allowed} are allowed, probably a left-over of an earlier choice. Which ${allowed}?`,
    options: [...new Set(picks)],
    choose: allowed,
  });
  return [];
}
