/**
 * demiplane-save-plan: write a plan to a file. Like read-character's save_to, only a plan
 * that would build (the schema and the bridge's own check pass) unless allow_incomplete.
 */
import { z } from 'zod';
import { writePlanFile } from '../files/safe-write.js';
import type { Sf2eIndex } from '../sf2e/index-loader.js';
import { offlineCheck } from '../sf2e/offline-check.js';
import { sf2eBuildPlanSchema } from '../vendor/bridge/plan-schema.js';
import type { Sf2eBuildPlan } from '../vendor/bridge/sf2e-character-builder.js';

export const savePlanInput = {
  plan: z.record(z.unknown()).describe('The plan, as demiplane-read-character returned it'),
  filePath: z.string().describe('Absolute path of the .json file (~ is the home folder)'),
  overwrite: z
    .boolean()
    .optional()
    .describe('Replace an existing file; only a file that holds an sf2e plan is ever replaced'),
  allow_incomplete: z
    .boolean()
    .optional()
    .describe("Write the plan even if the bridge's check finds problems"),
};
const ArgsSchema = z.object(savePlanInput);

export async function savePlan(
  args: z.infer<typeof ArgsSchema>,
  deps: { index: Sf2eIndex; env?: NodeJS.ProcessEnv }
): Promise<{ savedTo: string; problems: string[] }> {
  const parsed = sf2eBuildPlanSchema.safeParse(args.plan);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(i => `${i.path.join('.') || '(plan)'}: ${i.message}`);
    throw new Error(`Not a valid sf2e build plan: ${issues.join('; ')}`);
  }
  const plan = parsed.data as Sf2eBuildPlan;
  const freeArchetype =
    plan.feats.some(f => f.group === 'archetype') ||
    (plan.openSlots ?? []).some(s => s.group === 'archetype');
  const check = await offlineCheck(deps.index, plan, { freeArchetype });
  if (check.problems.length > 0 && !args.allow_incomplete) {
    throw new Error(
      `The plan would not build (${check.problems.join('; ')}), so it was not saved; fix it, ` +
        'or pass allow_incomplete: true'
    );
  }
  // The plan as given (the schema's defaults are the builder's to apply).
  const savedTo = await writePlanFile(args.plan, args.filePath, args.overwrite ?? false, deps.env);
  return { savedTo, problems: check.problems };
}
