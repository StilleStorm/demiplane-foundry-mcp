/**
 * The items a planned character ends up with, as far as the plan tells before Foundry
 * builds it: the ancestry, heritage, background and class, the features they grant up to
 * the level, the feats, and what any of these grant (GrantItem rules, also through an
 * answer in plan.choices), a few levels deep. Used to tell which skills a fixed source
 * trains, where a spell tradition comes from and which spell lists apply.
 */
import { choiceFlag, itemSlug, testPredicate } from '../vendor/bridge/sf2e-character-builder.js';
import type { IndexedDoc, Sf2eIndex } from './index-loader.js';

export interface TreeNode {
  entry: IndexedDoc;
  slug: string;
  /** Slug of the item that granted it ("" for the plan's own items). */
  via: string;
}

export interface TreeInput {
  level: number;
  classSlug: string | null;
  abc: IndexedDoc[];
  feats: IndexedDoc[];
  choices: Record<string, Record<string, unknown>>;
}

const MAX_DEPTH = 4;

export function buildTree(index: Sf2eIndex, input: TreeInput): TreeNode[] {
  const nodes: TreeNode[] = [];
  const seen = new Set<string>();
  const visit = (entry: IndexedDoc, via: string, depth: number) => {
    if (seen.has(entry.uuid)) return;
    seen.add(entry.uuid);
    nodes.push({ entry, slug: entry.slug, via });
    if (depth >= MAX_DEPTH) return;
    const system = entry.doc.system;
    // An ABC item's features (system.items), up to the level.
    for (const grant of Object.values<any>(system.items ?? {})) {
      const level = typeof grant?.level === 'number' ? grant.level : 1;
      const target = typeof grant?.uuid === 'string' ? index.byUuid.get(grant.uuid) : undefined;
      if (target && level <= input.level) visit(target, entry.slug, depth + 1);
    }
    for (const rule of (system.rules ?? []) as any[]) {
      if (rule?.key !== 'GrantItem' || typeof rule.uuid !== 'string') continue;
      if (rule.predicate?.length && testPredicate(rule.predicate, input.classSlug) === false)
        continue;
      const target = grantTarget(index, entry, rule.uuid, input.choices);
      if (target) visit(target, entry.slug, depth + 1);
    }
  };
  for (const entry of input.abc) visit(entry, '', 0);
  for (const entry of input.feats) visit(entry, '', 0);
  return nodes;
}

/** A GrantItem's target: a fixed uuid, or the answer of one of the item's questions. */
function grantTarget(
  index: Sf2eIndex,
  owner: IndexedDoc,
  uuid: string,
  choices: Record<string, Record<string, unknown>>
): IndexedDoc | undefined {
  if (uuid.startsWith('Compendium.')) return index.byUuid.get(uuid);
  const ref = /^\{item\|flags\.(?:system|sf2e|pf2e)\.rulesSelections\.([^}.]+)\}$/.exec(uuid);
  if (!ref) return undefined;
  const answer = choices[owner.slug]?.[ref[1]];
  if (typeof answer !== 'string') return undefined;
  if (answer.startsWith('Compendium.')) return index.byUuid.get(answer);
  // The answer is a slug: the item type the question asks for.
  const rule = ((owner.doc.system.rules ?? []) as any[]).find(
    r => r?.key === 'ChoiceSet' && choiceFlag(r, owner.doc) === ref[1]
  );
  const itemType: string = rule?.choices?.itemType ?? 'feat';
  return index.first(answer, t => t === itemType);
}

/**
 * Skills a fixed source trains: an ABC item's trainedSkills, and rules that upgrade a
 * skill's rank (an answer's skill too: "{item|flags.system.rulesSelections.skill}").
 * Rules whose predicate the plan cannot tell are left out.
 */
export function fixedTraining(
  nodes: TreeNode[],
  input: Pick<TreeInput, 'classSlug' | 'choices'>
): { skills: Map<string, string>; lores: Map<string, string> } {
  const skills = new Map<string, string>();
  const lores = new Map<string, string>();
  for (const { entry, slug } of nodes) {
    const system = entry.doc.system;
    const isAbc = ['ancestry', 'heritage', 'background', 'class'].includes(entry.doc.type);
    if (isAbc) {
      for (const s of (system.trainedSkills?.value ?? []) as string[]) {
        if (!skills.has(s)) skills.set(s, entry.doc.name);
      }
      for (const l of (system.trainedSkills?.lore ?? []) as string[]) {
        if (!lores.has(l)) lores.set(l, entry.doc.name);
      }
    }
    for (const rule of (system.rules ?? []) as any[]) {
      if (rule?.key !== 'ActiveEffectLike' || typeof rule.path !== 'string') continue;
      if (!['upgrade', 'override'].includes(rule.mode) || !(Number(rule.value) >= 1)) continue;
      if (rule.predicate?.length && testPredicate(rule.predicate, input.classSlug) !== true) {
        continue;
      }
      const m = /^system\.skills\.(.+)\.rank$/.exec(rule.path);
      if (!m) continue;
      let skill = m[1];
      const ref = /^\{item\|flags\.(?:system|sf2e|pf2e)\.rulesSelections\.([^}]+)\}$/.exec(skill);
      if (ref) {
        const answer = input.choices[slug]?.[ref[1]];
        if (typeof answer !== 'string') continue;
        skill = answer;
      }
      if (/^[a-z-]+$/.test(skill) && !skills.has(skill)) skills.set(skill, entry.doc.name);
    }
  }
  return { skills, lores };
}

/** A value a rule of the tree sets with ActiveEffectLike at `path` (e.g. a tradition flag). */
export function flagFromTree(
  nodes: TreeNode[],
  path: string
): { value: string; from: string } | null {
  for (const { entry } of nodes) {
    for (const rule of (entry.doc.system.rules ?? []) as any[]) {
      if (
        rule?.key === 'ActiveEffectLike' &&
        rule.path === path &&
        typeof rule.value === 'string'
      ) {
        return { value: rule.value, from: entry.doc.name };
      }
    }
  }
  return null;
}

export { itemSlug };
