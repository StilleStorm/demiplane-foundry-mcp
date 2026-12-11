/** A Demiplane record -> a build plan draft and the report of how it was made. */
import { RecordView, type DemiplaneRecord } from '../demiplane/record.js';
import { buildTree } from '../sf2e/build-tree.js';
import { questionsOf } from '../sf2e/choices.js';
import type { IndexedDoc, Sf2eIndex } from '../sf2e/index-loader.js';
import { mapAbc } from './abc.js';
import { mapBoosts } from './boosts.js';
import { mapClassFeatures, mapInlineChoices } from './choices.js';
import { MapContext, type PlanDraft, type Report } from './context.js';
import { mapCustomItems } from './custom-items.js';
import { mapFeats } from './feats.js';
import { reportGaps } from './gaps.js';
import { mapIdentity } from './identity.js';
import { mapItems } from './items.js';
import { mapSkills } from './skills.js';
import { mapSpells } from './spells.js';

export interface MappingResult {
  plan: PlanDraft;
  report: Report;
  /** The sheet fills archetype slots: the offline check runs with Free Archetype on. */
  freeArchetype: boolean;
  /** Answer ids this sheet can take: its questions, and the questions of the build's items. */
  answerIds: Set<string>;
}

export function emptyPlan(): PlanDraft {
  return {
    name: '',
    level: 1,
    xp: null,
    heroPoints: null,
    hpCurrent: null,
    focusCurrent: null,
    credits: null,
    upb: null,
    ancestry: null,
    heritage: null,
    background: null,
    class: null,
    choices: {},
    boosts: { ancestry: [], background: [], levels: {} },
    skillSteps: {},
    loreSteps: {},
    feats: [],
    spellcasting: {},
    spells: [],
    items: [],
  };
}

export function mapRecord(
  record: DemiplaneRecord,
  index: Sf2eIndex,
  answers: Record<string, unknown> = {}
): MappingResult {
  const plan = emptyPlan();
  const ctx = new MapContext(new RecordView(record), index, plan, answers);
  mapIdentity(ctx);
  mapAbc(ctx);
  mapBoosts(ctx);
  mapClassFeatures(ctx);
  mapFeats(ctx);
  mapInlineChoices(ctx);

  // Item questions the sheet answers twice: asked unless answered.
  for (const [id, { item, values }] of ctx.choiceConflicts) {
    const [, slug, flag] = /^choices\.([^.]+)\.(.+)$/.exec(id)!;
    delete plan.choices[slug]?.[flag];
    if (ctx.answer(id) === undefined) {
      ctx.ask({
        id,
        question: `${item} asks "${flag}" and the sheet answers it more than once: which is meant?`,
        options: [...values],
      });
    }
  }

  // Answers to item questions (the builder's open choices, or a conflict above), by plan path.
  for (const [id, value] of Object.entries(answers)) {
    const m = /^choices\.([a-z0-9-]+)\.([^.]+)$/.exec(id);
    if (!m || value === undefined) continue;
    if (value === null) continue;
    const known = plan.choices[m[1]]?.[m[2]];
    if (known !== undefined && known !== value) {
      ctx.report.warnings.push(
        `${id}: the sheet says ${String(known)}; the answer ${String(value)} is used`
      );
    }
    (plan.choices[m[1]] ??= {})[m[2]] = value;
    ctx.report.assumptions.push(`${id}: ${JSON.stringify(value)}, as answered`);
  }

  const entries = (kind: 'ancestry' | 'heritage' | 'background' | 'class'): IndexedDoc[] => {
    const slug = plan[kind];
    const entry = slug ? index.first(slug, t => t === kind) : undefined;
    return entry ? [entry] : [];
  };
  const tree = buildTree(index, {
    level: plan.level,
    classSlug: plan.class,
    abc: [
      ...entries('ancestry'),
      ...entries('heritage'),
      ...entries('background'),
      ...entries('class'),
    ],
    feats: plan.feats
      .map(f => index.first(f.slug, t => t === 'feat'))
      .filter((e): e is IndexedDoc => e !== undefined),
    choices: plan.choices,
  });
  mapSkills(ctx, tree);
  mapSpells(ctx, tree);
  mapItems(ctx);
  mapCustomItems(ctx);
  reportGaps(ctx);

  for (const [slug, answers] of Object.entries(plan.choices)) {
    if (Object.keys(answers).length === 0) delete plan.choices[slug];
  }
  const answerIds = new Set<string>(ctx.consulted);
  for (const q of ctx.report.openQuestions) answerIds.add(q.id);
  for (const node of tree) {
    for (const { flag } of questionsOf(node.entry)) answerIds.add(`choices.${node.slug}.${flag}`);
  }
  return { plan, report: ctx.report, freeArchetype: ctx.freeArchetype, answerIds };
}
