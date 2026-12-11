/**
 * Answers to the questions items ask (plan.choices[<slug of the asker>][<flag>]), from
 * what Demiplane records as separate engines:
 *
 * - a class feature picked for a class question: tabula/class-feature/<slug> with
 *   args.sourceRow = the asking feature's slug ("connection", "leadership-style"...);
 * - a value picked inside a feat: shared/selection/generic-choice (args.choiceID, slug
 *   "<prefix>-<value>", parentEngine = the feat's engine);
 * - a skill picked inside an item: core/selection/skill/custom-selection (args.skill), or
 *   a skill increase whose sourceRow starts with the asker's engine id ("…_select-skill-…",
 *   e.g. the envoy's class skill).
 *
 * Feats picked by a feat or feature are answered in feats.ts.
 */
import { questionForItem, questionForValue } from '../sf2e/choices.js';
import type { IndexedDoc } from '../sf2e/index-loader.js';
import { SF2E_SKILLS } from '../sf2e/skills.js';
import type { MapContext } from './context.js';

export function setChoice(ctx: MapContext, asker: IndexedDoc, flag: string, value: string): void {
  const answers = (ctx.plan.choices[asker.slug] ??= {});
  const known = answers[flag];
  if (known !== undefined && known !== value) {
    // Answered twice on the sheet: a question (plan.ts), never the first one.
    const id = `choices.${asker.slug}.${flag}`;
    const values = ctx.choiceConflicts.get(id) ?? {
      item: asker.doc.name,
      values: new Set([String(known)]),
    };
    values.values.add(value);
    ctx.choiceConflicts.set(id, values);
    return;
  }
  answers[flag] = value;
}

/** Class features picked for a feature's question ("Healing" for the mystic's Connection). */
export function mapClassFeatures(ctx: MapContext): void {
  for (const { engine, slug } of ctx.view.ofKind('class-feature')) {
    const entry = ctx.resolve('class-feature', slug, engine.args?.name as string | undefined);
    if (!entry) continue;
    ctx.remember(engine, 'class-feature', slug, entry);
    const askerSlug = String(engine.args?.sourceRow ?? '');
    const asker = ctx.index.first(askerSlug, t => t === 'feat');
    const question = asker ? questionForItem(asker, entry) : null;
    if (!asker || !question) {
      ctx.report.unmapped.push({
        kind: 'class feature',
        demiplane: slug,
        reason: `no question of "${askerSlug}" takes ${entry.slug}`,
      });
      continue;
    }
    setChoice(ctx, asker, question.flag, entry.slug);
  }
}

/** The compendium entry a Demiplane engine id stands for (a feat, a feature, the class...). */
function askerOf(ctx: MapContext, engineId: string | undefined): IndexedDoc | null {
  if (!engineId) return null;
  return ctx.resolved.get(engineId)?.entry ?? null;
}

/** Values picked inside items: generic choices, custom skill selections, class skill picks. */
export function mapInlineChoices(ctx: MapContext): void {
  for (const engine of ctx.view.builder) {
    const args = engine.args ?? {};
    if (engine.name === 'shared/selection/generic-choice/index.eng') {
      const asker = askerOf(ctx, args.parentEngine as string | undefined);
      const slug = String(args.slug ?? '');
      const parentDemiplane = ctx.resolved.get(String(args.parentEngine))?.demiplaneSlug ?? '';
      const candidates = new Set<string>();
      const choiceId = String(args.choiceID ?? '');
      if (choiceId && slug.startsWith(`${choiceId}-`))
        candidates.add(slug.slice(choiceId.length + 1));
      for (const prefix of [
        parentDemiplane,
        parentDemiplane.replace(/-(rm|sf2e|sf)$/, ''),
        asker?.slug,
      ]) {
        if (prefix && slug.startsWith(`${prefix}-`)) candidates.add(slug.slice(prefix.length + 1));
      }
      if (typeof args.name === 'string' && args.name) candidates.add(args.name);
      const hit = asker ? questionForValue(ctx.index, asker, [...candidates]) : null;
      if (!asker || !hit) {
        ctx.report.unmapped.push({
          kind: 'choice',
          demiplane: `${slug} (${choiceId})`,
          reason: asker
            ? `no question of ${asker.doc.name} has it as an option`
            : 'the item it belongs to is not in the plan',
        });
        continue;
      }
      setChoice(ctx, asker, hit.question.flag, hit.value);
      continue;
    }
    if (engine.name === 'core/selection/skill/custom-selection/index.eng') {
      const asker = askerOf(ctx, args.parentEngine as string | undefined);
      const skill = String(args.skill ?? args.slug ?? '').toLowerCase();
      const hit = asker ? questionForValue(ctx.index, asker, [skill]) : null;
      if (!asker || !hit) {
        ctx.report.unmapped.push({
          kind: 'choice',
          demiplane: `skill ${skill}`,
          reason: 'no question of its item takes that skill',
        });
        continue;
      }
      setChoice(ctx, asker, hit.question.flag, hit.value);
      continue;
    }
    if (engine.name === 'core/selection/skill/increase/index.eng') {
      // "<engine id>_…_select-skill-…": a skill picked for an item; it answers the item's
      // question if it has one with that skill (the envoy's class skill). Otherwise it is
      // only a training (skills.ts).
      const row = String(args.sourceRow ?? '');
      if (!row.includes('_select-skill-') || args.newLore === true) continue;
      const ownerId = row.slice(0, 36);
      const asker = askerOf(ctx, ownerId);
      const skill = String(args.slug ?? '').toLowerCase();
      if (!asker || !SF2E_SKILLS.includes(skill)) continue;
      const hit = questionForValue(ctx.index, asker, [skill]);
      if (hit) setChoice(ctx, asker, hit.question.flag, hit.value);
    }
  }
}
