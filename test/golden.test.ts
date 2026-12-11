/**
 * Golden tests: each anonymised Demiplane record -> the plan and report in
 * test/fixtures/expected (scripts/update-golden.ts writes them; review the diff). Every
 * plan fits the bridge's schema and passes the bridge's build check offline.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readRecord } from '../src/read.js';
import { loadIndex } from '../src/sf2e/index-loader.js';
import { offlineCheck } from '../src/sf2e/offline-check.js';
import { sf2eBuildPlanSchema } from '../src/vendor/bridge/plan-schema.js';
import { CLASSES, expectedFile, fixtureRecord } from './helpers/golden.js';

const index = loadIndex({});

describe.each(CLASSES)('%s', name => {
  it('reads to the expected plan and report', async () => {
    const result = await readRecord(fixtureRecord(name), index);
    const expected = JSON.parse(readFileSync(expectedFile(name), 'utf8'));
    expect(JSON.parse(JSON.stringify(result))).toEqual(expected);
  });

  it('makes a plan the bridge accepts', async () => {
    const result = await readRecord(fixtureRecord(name), index);
    expect(sf2eBuildPlanSchema.safeParse(result.plan).success).toBe(true);
    const check = await offlineCheck(index, result.plan, { freeArchetype: result.freeArchetype });
    // Problems only where a question is open.
    if (result.complete) expect(check.problems).toEqual([]);
    else expect(result.openQuestions.filter(q => !q.optional).length).toBeGreaterThan(0);
  });
});

describe('skill ranks (final rank = trained by any source + increases)', () => {
  it('soldier: Athletics 2 (Trooper trains it, increase at 3)', async () => {
    const { plan, assumptions } = await readRecord(fixtureRecord('soldier'), index);
    expect(plan.skillSteps.athletics).toBe(2);
    expect(assumptions).toContain(
      'athletics 2: trained by Trooper, plus 1 increase(s) on the sheet'
    );
  });

  it('operative: Computers 2 (Artificial Scion trains it, increase at 3)', async () => {
    const { plan } = await readRecord(fixtureRecord('operative'), index);
    expect(plan.skillSteps.computers).toBe(2);
  });

  it('envoy: Diplomacy 2 (class skill pick + increase), Piloting 2', async () => {
    const { plan } = await readRecord(fixtureRecord('envoy'), index);
    expect(plan.skillSteps.diplomacy).toBe(2);
    expect(plan.choices?.envoy?.skill).toBe('diplomacy');
    expect(plan.skillSteps.piloting).toBe(2);
  });

  it('envoy: Thievery 1, its only engine is the level 4 increase and nothing trains it', async () => {
    // The brief expected 2. The record (and the raw capture) has a single Thievery engine,
    // sourceRow skill-increase-level-4-rm; Timelost trains Society and History Lore, and no
    // class, feat or feature rule trains Thievery. So the increase only makes it trained.
    const { plan, assumptions } = await readRecord(fixtureRecord('envoy'), index);
    expect(plan.skillSteps.thievery).toBe(1);
    expect(assumptions.some(a => a.startsWith('thievery 1: no training'))).toBe(true);
  });

  it('skills trained by a fixed source alone are left to the build', async () => {
    const { plan } = await readRecord(fixtureRecord('soldier'), index);
    // Trooper's Warfare Lore: granted by the background, never increased.
    expect(plan.loreSteps).toEqual({});
  });
});

describe('empty feat slots', () => {
  it('are left open for the player, with optional questions', async () => {
    const { plan, openQuestions } = await readRecord(fixtureRecord('operative'), index);
    const slots = openQuestions.filter(q => q.id.startsWith('feats.'));
    expect(slots.map(q => q.id)).toEqual(['feats.class.1', 'feats.skill.4']);
    expect(slots.every(q => q.optional)).toBe(true);
    expect(plan.openSlots).toEqual([
      { group: 'class', level: 1 },
      { group: 'skill', level: 4 },
    ]);
  });
});

describe('answers', () => {
  it("ask the envoy's left-over ancestry boost and doubled ancestry slot, then take the GM's reading", async () => {
    const first = await readRecord(fixtureRecord('envoy'), index);
    expect(first.complete).toBe(false);
    const boosts = first.openQuestions.find(q => q.id === 'boosts.ancestry');
    expect(boosts).toMatchObject({ options: ['cha', 'str', 'int'], choose: 2 });
    expect(first.plan.boosts.ancestry).toEqual([]);
    expect(first.openQuestions.find(q => q.id === 'feats.ancestry.1')?.options).toEqual([
      'competitive-spirit',
      'predatory',
    ]);
    expect(first.openQuestions.find(q => q.id === 'feats.ancestry.1.others')?.options).toEqual([
      'bonus',
      'drop',
    ]);
    // Until answered, neither is placed.
    expect(
      first.plan.feats.filter(f => ['competitive-spirit', 'predatory'].includes(f.slug))
    ).toEqual([]);
    await expect(
      readRecord(fixtureRecord('envoy'), index, { 'boosts.ancestry': ['cha', 'dex'] })
    ).resolves.toMatchObject({ complete: false });
    const second = await readRecord(fixtureRecord('envoy'), index, GM_ANSWERS.envoy);
    expect(second.complete).toBe(true);
    expect(second.plan.boosts.ancestry).toEqual(['cha', 'str']);
    expect(second.plan.feats.find(f => f.slug === 'competitive-spirit')).toMatchObject({
      group: 'ancestry',
      level: 1,
    });
    expect(second.plan.feats.find(f => f.slug === 'predatory')).toMatchObject({ group: null });
    const dropped = await readRecord(fixtureRecord('envoy'), index, {
      ...GM_ANSWERS.envoy,
      'feats.ancestry.1.others': 'drop',
    });
    expect(dropped.plan.feats.find(f => f.slug === 'predatory')).toBeUndefined();
  });

  it('complete the operative with the answers its questions ask for', async () => {
    const first = await readRecord(fixtureRecord('operative'), index);
    expect(first.complete).toBe(false);
    expect(first.openQuestions.map(q => q.id).sort()).toEqual([
      'choices.sniper.bonusFeat',
      'feats.class.1',
      'feats.skill.4',
    ]);
    const answers = {
      'feats.class.1': 'mobile-aim',
      'feats.skill.4': 'quick-repair',
      'choices.sniper.bonusFeat': 'keep-them-in-your-sights',
    };
    const second = await readRecord(fixtureRecord('operative'), index, answers);
    expect(second.openQuestions).toEqual([]);
    expect(second.complete).toBe(true);
    expect(second.plan.choices?.sniper?.bonusFeat).toBe('keep-them-in-your-sights');
  });

  it('take a signature spell, leaving the plan complete either way', async () => {
    const first = await readRecord(fixtureRecord('mystic'), index);
    expect(first.complete).toBe(true);
    expect(first.openQuestions.every(q => q.optional)).toBe(true);
    const second = await readRecord(fixtureRecord('mystic'), index, {
      'spells.signature.1': 'heal',
    });
    expect(second.plan.spells.find(s => s.slug === 'heal' && s.rank === 1)?.signature).toBe(true);
    expect(second.openQuestions.map(q => q.id)).toEqual(['spells.signature.2']);
  });
});

/**
 * The bridge's example plans for the same four characters were written by hand from the
 * real sheets. Every difference from what the reader makes is listed and explained here.
 */
const flat = (o: unknown, p = '', out: Record<string, string> = {}): Record<string, string> => {
  if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) flat(v, p ? `${p}.${k}` : k, out);
  } else out[p] = JSON.stringify(o);
  return out;
};

const EXPLAINED: Record<string, Record<string, string>> = {
  envoy: {
    items:
      'quantities come from "<engine>--quantity" (the bridge example has 1 everywhere); upgrades ' +
      'installed in their item (args.parentItemID) instead of carried',
    customItems: 'the free text is anonymised in the fixture',
  },
  mystic: {
    loreSteps:
      'the background Lore name is anonymised ("Placeholder Lore" for "Life Science Lore")',
    'spellcasting.spontaneous.proficiency': 'the reader states the proficiency (1 at level 4)',
    customItems: 'the free text is anonymised in the fixture',
  },
  operative: {
    feats: 'the class 1 and skill 4 slots are empty on the sheet (the example filled them)',
    openSlots: 'so they are left open for the player (an optional question each)',
    'choices.sniper.bonusFeat': 'Foundry-only question (Demiplane has no bonus feat): asked',
  },
  soldier: {
    items: 'quantities come from "<engine>--quantity"',
  },
};

/** The answers the GM gave the questions the bridge's examples answered by hand. */
const GM_ANSWERS: Record<string, Record<string, unknown>> = {
  envoy: {
    'boosts.ancestry': ['cha', 'str'],
    'feats.ancestry.1': 'competitive-spirit',
    'feats.ancestry.1.others': 'bonus',
  },
};

describe.each(CLASSES)("the bridge's %s example", name => {
  it('differs only where explained', async () => {
    const ours = flat((await readRecord(fixtureRecord(name), index, GM_ANSWERS[name] ?? {})).plan);
    const bridge = flat(
      JSON.parse(readFileSync(`src/vendor/bridge/fixtures/sf2e-plan-${name}.json`, 'utf8'))
    );
    const explained = Object.keys(EXPLAINED[name]);
    const unexplained = [...new Set([...Object.keys(ours), ...Object.keys(bridge)])]
      .filter(k => ours[k] !== bridge[k])
      .filter(k => !explained.some(e => k === e || k.startsWith(`${e}.`)));
    expect(unexplained).toEqual([]);
  });
});

const BRIDGE_PLANS = [
  'envoy',
  'mechanic',
  'mystic',
  'operative',
  'solarian',
  'soldier',
  'technomancer',
  'witchwarper',
];

describe.each(BRIDGE_PLANS)("conformance: the bridge's %s plan", name => {
  it('fits the vendored schema and passes the offline build check', async () => {
    const raw = JSON.parse(
      readFileSync(`src/vendor/bridge/fixtures/sf2e-plan-${name}.json`, 'utf8')
    );
    const parsed = sf2eBuildPlanSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    const freeArchetype = (raw.feats ?? []).some((f: { group: string }) => f.group === 'archetype');
    const check = await offlineCheck(index, parsed.data as never, { freeArchetype });
    expect(check.problems).toEqual([]);
  });
});
