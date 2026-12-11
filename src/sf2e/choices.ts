/**
 * The questions an item asks (its ChoiceSet rules) and how a Demiplane pick answers one.
 * The flag is the system's own (the vendored choiceFlag); an answer is checked against the
 * question's options the way far as it can be offline (the vendored testFilter).
 */
import { choiceFlag, isUuid, testFilter } from '../vendor/bridge/sf2e-character-builder.js';
import type { IndexedDoc, Sf2eIndex } from './index-loader.js';
import { SF2E_SKILLS } from './skills.js';

export interface Question {
  rule: any;
  flag: string;
}

export function questionsOf(entry: IndexedDoc): Question[] {
  return ((entry.doc.system.rules ?? []) as any[])
    .filter(r => r?.key === 'ChoiceSet')
    .map(rule => ({ rule, flag: choiceFlag(rule, entry.doc) }));
}

/** The question of `asker` that an item (a feature, a feat) answers, if exactly one fits. */
export function questionForItem(asker: IndexedDoc, answer: IndexedDoc): Question | null {
  const fits = questionsOf(asker).filter(({ rule }) => {
    const choices = rule.choices;
    if (Array.isArray(choices)) {
      return choices.some((c: any) => c?.value === answer.uuid);
    }
    if (choices && typeof choices === 'object' && Array.isArray(choices.filter)) {
      const itemType: string = choices.itemType ?? 'feat';
      return answer.doc.type === itemType && testFilter(choices.filter, answer.doc) !== false;
    }
    return false;
  });
  return fits.length === 1 ? fits[0] : null;
}

/** The plain options of a question: inline values (with labels) or a config list. */
export function plainOptions(
  index: Sf2eIndex,
  rule: any
): { value: string; label: string | null }[] | null {
  const choices = rule.choices;
  if (Array.isArray(choices)) {
    return choices
      .filter((c: any) => typeof c?.value === 'string' && !isUuid(c.value))
      .map((c: any) => ({
        value: c.value as string,
        label: typeof c.label === 'string' ? index.label(c.label) : null,
      }));
  }
  if (choices?.config === 'skills') return SF2E_SKILLS.map(s => ({ value: s, label: null }));
  return null;
}

/** The question of `asker` one of whose plain options is one of `candidates` (value or label). */
export function questionForValue(
  index: Sf2eIndex,
  asker: IndexedDoc,
  candidates: string[]
): { question: Question; value: string } | null {
  const wanted = candidates.map(c => c.toLowerCase());
  const hits: { question: Question; value: string }[] = [];
  for (const question of questionsOf(asker)) {
    const options = plainOptions(index, question.rule) ?? [];
    const option =
      options.find(o => wanted.includes(o.value.toLowerCase())) ??
      options.find(o => o.label !== null && wanted.includes(o.label.toLowerCase())) ??
      // "Claws" for the option labelled "Claw".
      options.find(o => o.label !== null && wanted.includes(`${o.label.toLowerCase()}s`));
    if (option) hits.push({ question, value: option.value });
  }
  return hits.length === 1 ? hits[0] : null;
}
