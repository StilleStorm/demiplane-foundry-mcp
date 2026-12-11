/**
 * Spellcasting entries and spells.
 *
 * Demiplane stores the spells picked (tabula/spell/<slug>.eng with args.parentSpellFeature,
 * args.selectionRank and sourceRow "builder-spell-section--<feature>--<rank>", or
 * args.sourceType "select-spell" for a spell a feat picked) and the slots a sheet has
 * used, but no entries: the entry, its tradition, proficiency and slot table come from
 * the class's caster profile and the index. A mystic connection's (witchwarper paradox's)
 * spells are added up to the highest slot rank, its initial focus spell to a focus entry.
 * Signature spells and prepared spells are not on the sheet: they are asked.
 */
import { flagFromTree, type TreeNode } from '../sf2e/build-tree.js';
import { CASTERS, entryName, SPELLCASTER_STEPS, type Tradition } from '../sf2e/profiles/casters.js';
import type { MapContext } from './context.js';

const TRADITIONS = ['arcane', 'divine', 'occult', 'primal'];

export function mapSpells(ctx: MapContext, tree: TreeNode[]): void {
  const { plan, report, view } = ctx;
  const engines = view.ofKind('spell');
  const profile = CASTERS.find(p => p.classSlug === plan.class);
  if (!profile) {
    for (const { slug } of engines) {
      report.unmapped.push({
        kind: 'spell',
        demiplane: slug,
        reason: `the reader knows no spellcasting of ${plan.class ?? 'this character'} (archetype spellcasting is not read yet)`,
      });
    }
    return;
  }
  const key = profile.entryKey;

  // Tradition: fixed, or set by a rule of the build (the mystic's connection).
  let tradition: Tradition | null = null;
  if ('fixed' in profile.tradition) tradition = profile.tradition.fixed;
  else {
    const found = flagFromTree(tree, profile.tradition.flag);
    if (found && TRADITIONS.includes(found.value)) {
      tradition = found.value as Tradition;
      report.assumptions.push(`Spell tradition ${tradition}: set by ${found.from}`);
    }
  }
  if (!tradition) {
    const given = ctx.answer(`spellcasting.${key}.tradition`);
    if (typeof given === 'string' && TRADITIONS.includes(given)) tradition = given as Tradition;
    else {
      ctx.ask({
        id: `spellcasting.${key}.tradition`,
        question:
          'Which spell tradition does this character cast from? Nothing in the plan sets it.',
        options: TRADITIONS,
      });
      return;
    }
  }

  const keyOptions: string[] = ctx.classEntry?.doc.system.keyAbility?.value ?? [];
  const attribute = keyOptions.length === 1 ? keyOptions[0] : (plan.keyAttribute ?? null);
  if (!attribute) {
    report.warnings.push('Spellcasting is left out until the key attribute is answered');
    return;
  }

  const features = new Set(tree.map(n => n.slug));
  const proficiency = 1 + SPELLCASTER_STEPS.filter(s => features.has(s)).length;
  const slots = profile.slots(plan.level);
  plan.spellcasting[key] = {
    name: entryName(profile.type, tradition),
    tradition,
    type: profile.type,
    attribute,
    slots,
    proficiency,
  };
  report.assumptions.push(
    `Spellcasting entry "${entryName(profile.type, tradition)}" (${profile.type}, ${attribute}, ` +
      `proficiency ${proficiency}): slots ${JSON.stringify(slots)} from the ${profile.classSlug} ` +
      `slot table (checked against ${profile.verified}); Demiplane stores no entry`
  );

  // The sheet's used slots: a sanity check of the table.
  for (const [name] of view.custom) {
    const m = new RegExp(
      `^character_spell-feature_${profile.demiplaneFeature}_spell-slots_rank-(\\d+)_current$`
    ).exec(name);
    if (!m) continue;
    const current = view.number(name);
    const max = slots[m[1]] ?? 0;
    if (current !== null && current > max) {
      report.warnings.push(
        `The sheet shows ${current} rank ${m[1]} slot(s) left, more than the ${max} of the slot table`
      );
    }
  }

  const known = (slug: string, rank: number) =>
    plan.spells.some(s => s.slug === slug && s.rank === rank && s.entry === key);
  for (const { engine, slug } of engines) {
    const args = engine.args ?? {};
    const section = /^builder-spell-section--(.+)--(\d+)$/.exec(String(args.sourceRow ?? ''));
    const feature = (args.parentSpellFeature as string | undefined) ?? section?.[1];
    const picked = args.sourceType === 'select-spell';
    if (!picked && feature !== profile.demiplaneFeature) {
      report.unmapped.push({
        kind: 'spell',
        demiplane: slug,
        reason: `from "${feature ?? 'unknown'}", a spellcasting the reader does not know`,
      });
      continue;
    }
    const entry = ctx.resolve('spell', slug, args.name as string | undefined);
    if (!entry) continue;
    const cantrip = (entry.doc.system.traits?.value ?? []).includes('cantrip');
    const base = Number(entry.doc.system.level?.value ?? 1);
    const rank = cantrip ? 0 : Number(args.selectionRank ?? section?.[2] ?? base);
    if (picked) {
      report.assumptions.push(
        `${entry.doc.name}: picked by a feat; added to "${entryName(profile.type, tradition)}"`
      );
    }
    if (!known(entry.slug, rank)) plan.spells.push({ slug: entry.slug, rank, entry: key });
  }

  // Spells a feature of the build names in its text (connection / paradox spells).
  const listed = tree
    .map(n => ({ node: n, list: ctx.index.data.spellLists[n.entry.uuid] }))
    .filter(x => x.list);
  for (const { node, list } of listed) {
    const added: string[] = [];
    for (const [rank, slugs] of Object.entries(list.ranks)) {
      if (rank !== '0' && !(slots[rank] > 0)) continue;
      for (const slug of slugs) {
        if (known(slug, Number(rank))) continue;
        plan.spells.push({ slug, rank: Number(rank), entry: key });
        added.push(`${slug} (${rank === '0' ? 'cantrip' : `rank ${rank}`})`);
      }
    }
    if (added.length > 0) {
      report.assumptions.push(
        `${list.heading} of ${node.entry.doc.name}, up to the highest slot rank: ${added.join(', ')}`
      );
    }
    const initial = list.focus?.initial;
    const focusFeature = profile.focus?.initialFeature;
    if (profile.focus && initial && (!focusFeature || features.has(focusFeature))) {
      plan.spellcasting.focus = {
        name: profile.focus.name(tradition),
        tradition,
        type: 'focus',
        attribute,
      };
      const spell = ctx.index.first(initial, t => t === 'spell');
      const rank = Number(spell?.doc.system.level?.value ?? 1);
      if (!plan.spells.some(s => s.slug === initial && s.entry === 'focus')) {
        plan.spells.push({ slug: initial, rank, entry: 'focus' });
      }
      report.assumptions.push(
        `Focus entry "${profile.focus.name(tradition)}" with ${initial}, the initial ` +
          `${list.focusHeading ?? 'focus spell'} of ${node.entry.doc.name}`
      );
    }
  }

  // Signature spells (spontaneous casters with the feature): not on the sheet.
  if (profile.type === 'spontaneous' && features.has('signature-spells')) {
    const ranks = [
      ...new Set(plan.spells.filter(s => s.entry === key && s.rank > 0).map(s => s.rank)),
    ].sort((a, b) => a - b);
    for (const rank of ranks) {
      const id = `spells.signature.${rank}`;
      const options = plan.spells.filter(s => s.entry === key && s.rank === rank).map(s => s.slug);
      const given = ctx.answer(id);
      if (typeof given === 'string' && options.includes(given)) {
        plan.spells.find(s => s.entry === key && s.rank === rank && s.slug === given)!.signature =
          true;
        continue;
      }
      ctx.ask({
        id,
        question: `Signature spell of rank ${rank} (Demiplane does not record signature spells)`,
        options,
        optional: true,
      });
    }
  }

  // Prepared casters: what is prepared in each slot is not on the sheet.
  if (profile.type === 'prepared') {
    const prepared: Record<string, string[]> = {};
    for (const [rank, n] of Object.entries(slots)) {
      const id = `spellcasting.${key}.prepared.${rank}`;
      const options = plan.spells
        .filter(
          s =>
            s.entry === key && (rank === '0' ? s.rank === 0 : s.rank > 0 && s.rank <= Number(rank))
        )
        .map(s => s.slug);
      const given = ctx.answer(id);
      if (
        Array.isArray(given) &&
        given.length === n &&
        given.every(g => options.includes(String(g)))
      ) {
        prepared[rank] = given.map(String);
        continue;
      }
      ctx.ask({
        id,
        question: `Which ${n} spell(s) are prepared in the rank ${rank} slots? Demiplane does not record it.`,
        options,
      });
    }
    if (Object.keys(prepared).length > 0) plan.spellcasting[key].prepared = prepared;
  }
}
