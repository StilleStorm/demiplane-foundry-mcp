/**
 * A Demiplane record -> a checked build plan and the report: the mapping, the plan
 * schema of the bridge (vendored), and the bridge's own build check run offline. Open
 * questions are the mapping's plus the item questions only the build check finds (id
 * choices.<item slug>.<flag>); `complete` means the plan builds without more answers.
 */
import type { DemiplaneRecord } from './demiplane/record.js';
import { mapRecord } from './mapping/plan.js';
import type { OpenQuestion, Report } from './mapping/context.js';
import type { Sf2eIndex } from './sf2e/index-loader.js';
import { offlineCheck, type OfflineCheck } from './sf2e/offline-check.js';
import { sf2eBuildPlanSchema } from './vendor/bridge/plan-schema.js';
import type { Sf2eBuildPlan } from './vendor/bridge/sf2e-character-builder.js';

export interface ReadResult {
  plan: Sf2eBuildPlan;
  complete: boolean;
  openQuestions: OpenQuestion[];
  assumptions: string[];
  unmapped: Report['unmapped'];
  warnings: string[];
  offlineCheck: {
    ok: boolean;
    problems: string[];
    needsManualChoice: OfflineCheck['needsManualChoice'];
  };
  freeArchetype: boolean;
}

export async function readRecord(
  record: DemiplaneRecord,
  index: Sf2eIndex,
  answers: Record<string, unknown> = {}
): Promise<ReadResult> {
  const { plan: draft, report, freeArchetype, answerIds } = mapRecord(record, index, answers);
  const unknown = Object.keys(answers).filter(id => !answerIds.has(id));
  if (unknown.length > 0) {
    const open = report.openQuestions.map(q => q.id);
    throw new Error(
      `Unknown answer id(s): ${unknown.join(', ')}. Answer ids are the ids of openQuestions${
        open.length > 0 ? ` (this sheet's: ${open.join(', ')})` : ' (this sheet has none open)'
      }, or choices.<item slug>.<flag> for a question of an item in the build.`
    );
  }
  const parsed = sf2eBuildPlanSchema.safeParse(draft);
  if (!parsed.success) {
    // A mapping bug, not the sheet's: say exactly what failed.
    const issues = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`The plan the reader made does not fit the bridge's plan schema (${issues})`);
  }
  const plan = parsed.data as Sf2eBuildPlan;
  const check = await offlineCheck(index, plan, { freeArchetype });

  const openQuestions = [...report.openQuestions];
  for (const choice of check.needsManualChoice) {
    const id = `choices.${choice.slug}.${choice.flag}`;
    if (openQuestions.some(q => q.id === id)) continue;
    openQuestions.push({
      id,
      question: `${choice.item} asks "${choice.flag}", which the sheet does not answer${choice.reason ? ` (${choice.reason})` : ''}`,
      ...(choice.options ? { options: choice.options } : {}),
      ...(choice.filter ? { filter: choice.filter } : {}),
    });
  }
  const required = openQuestions.filter(q => !q.optional);
  return {
    plan,
    complete: required.length === 0 && check.problems.length === 0,
    openQuestions,
    assumptions: [...report.assumptions, ...check.notes.map(humanNote)],
    unmapped: report.unmapped,
    warnings: report.warnings,
    offlineCheck: {
      ok: check.ok,
      problems: check.problems,
      needsManualChoice: check.needsManualChoice,
    },
    freeArchetype,
  };
}

/**
 * The builder's notes, without the raw rule JSON some of them quote (a ChoiceSet filter,
 * a predicate): what they mean for the user in a sentence.
 */
export function humanNote(note: string): string {
  let m =
    /^(.+?): the question's filter .* cannot be fully checked before the build; if it does not fit, Foundry asks$/s.exec(
      note
    );
  if (m) {
    return (
      `${m[1]}: which options fit depends on the character (ancestry, traits), which cannot ` +
      'all be checked before the build; if the pick does not fit, Foundry asks'
    );
  }
  m =
    /^(.+?) asks "(.+?)" only when .*, which cannot be told before the build(.*); if it applies, Foundry asks$/s.exec(
      note
    );
  if (m) {
    return (
      `${m[1]} asks "${m[2]}" only under conditions that cannot be told before the build${m[3]}; ` +
      'if it applies, Foundry asks'
    );
  }
  return note;
}
