/**
 * The parts of the system's CONFIG.PF2E the builder reads offline: the lists a ChoiceSet
 * can take its options from (`choices.config`). sf2e 1.7.2's packs use three: skills,
 * damageTypes and ranks (test/offline-check.test.ts fails if the index uses another).
 * Copied from the system code (sf2e.mjs, CONFIG.PF2E) of that release; labels are not
 * needed, only the keys.
 */
import { SF2E_SKILLS } from './skills.js';

const keys = (list: string[]) => Object.fromEntries(list.map(k => [k, k]));

export const PF2E_CONFIG = {
  skills: keys(SF2E_SKILLS),
  /** Energy (acid ... void), physical (bleed, bludgeoning, piercing, slashing), and the rest. */
  damageTypes: keys([
    'acid',
    'cold',
    'electricity',
    'fire',
    'force',
    'sonic',
    'vitality',
    'void',
    'bleed',
    'bludgeoning',
    'piercing',
    'slashing',
    'mental',
    'poison',
    'spirit',
    'untyped',
  ]),
  /** Spell ranks 1-10. */
  ranks: keys(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']),
};
