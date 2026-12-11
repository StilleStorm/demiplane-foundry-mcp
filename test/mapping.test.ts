import { describe, expect, it } from 'vitest';
import { additionalLoreRank, loreName } from '../src/mapping/skills.js';
import { mapRecord } from '../src/mapping/plan.js';
import {
  archetypeSlots,
  spontaneousSlots,
  technomancerSlots,
} from '../src/sf2e/profiles/casters.js';
import { classifyFeatRow, slotLevels } from '../src/sf2e/profiles/feat-slots.js';
import { featSlots } from '../src/vendor/bridge/sf2e-character-builder.js';
import { loadIndex } from '../src/sf2e/index-loader.js';
import { boost, eid, engine, record, skill, tab, value } from './helpers/record.js';
import { splitFreeText } from '../src/mapping/custom-items.js';
import { humanNote } from '../src/read.js';

const index = loadIndex({});
const U = '11111111-2222-4333-8444-555555555555';
const V = '66666666-7777-4888-8999-aaaaaaaaaaaa';

describe('feat rows', () => {
  it.each([
    ['ancestry-feats', { kind: 'slot', group: 'ancestry', level: 1 }],
    ['ancestry-feat-level-5-rm', { kind: 'slot', group: 'ancestry', level: 5 }],
    ['class-feat-level-2', { kind: 'slot', group: 'class', level: 2 }],
    ['envoy-feats-level-4', { kind: 'slot', group: 'class', level: 4 }],
    ['skill-feat-level-2-rm', { kind: 'slot', group: 'skill', level: 2 }],
    ['specialized-skill-set-level-1', { kind: 'slot', group: 'skill', level: 1 }],
    ['general-feat-level-3-rm', { kind: 'slot', group: 'general', level: 3 }],
    ['archetype-feat-level-2', { kind: 'slot', group: 'archetype', level: 2 }],
    ['ancestry-paragon-feat-level-3', { kind: 'bonus', level: 3, why: 'ancestry paragon' }],
    ['manual-sheet-drawer', { kind: 'bonus', level: null, why: 'added on the sheet' }],
    [`${U}_select-feat-ancestral-paragon-rm`, { kind: 'pick', parentEngineId: U }],
    [
      `${V}_${U}_adaptive-talent-${U}_select-feat-adaptive-talent-level-3-${U}`,
      { kind: 'feature-pick', featureSlug: 'adaptive-talent', level: 3 },
    ],
    ['something-else', { kind: 'unknown' }],
  ])('%s', (row, expected) => {
    expect(classifyFeatRow(row, 'envoy', V)).toEqual(expected);
  });
});

describe('slot tables', () => {
  it('spontaneous: 3 slots in a new rank, 4 a level later, rank 10 from 19', () => {
    expect(spontaneousSlots(1)).toEqual({ 1: 3 });
    expect(spontaneousSlots(4)).toEqual({ 1: 4, 2: 4 });
    expect(spontaneousSlots(5)).toEqual({ 1: 4, 2: 4, 3: 3 });
    expect(spontaneousSlots(20)['9']).toBe(4);
    expect(spontaneousSlots(20)['10']).toBe(1);
  });
  it("technomancer: matches the bridge's level 12 example", () => {
    expect(technomancerSlots(12)).toEqual({ 0: 5, 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 2 });
    expect(technomancerSlots(1)).toEqual({ 0: 5, 1: 2 });
  });
  it('archetype spellcasting: one slot per rank', () => {
    expect(archetypeSlots(8, { basic: true, expert: false, master: false })).toEqual({
      1: 1,
      2: 1,
      3: 1,
    });
    expect(archetypeSlots(14, { basic: true, expert: true, master: false })).toEqual({
      1: 1,
      2: 1,
      3: 1,
      4: 1,
      5: 1,
    });
  });
});

describe('feat slots', () => {
  it("match the builder's featSlots for every class and level, with and without Free Archetype", () => {
    const g = globalThis as Record<string, unknown>;
    for (const fa of [false, true]) {
      g.game = { pf2e: { settings: { variants: { fa } } } };
      try {
        for (const cls of index.all.filter(e => e.doc.type === 'class')) {
          for (let level = 1; level <= 20; level++) {
            const ours = Object.entries(slotLevels(cls.doc.system, level, fa))
              .flatMap(([group, levels]) => levels.map(l => `${group}-${l}`))
              .sort();
            expect(ours).toEqual([...featSlots(cls.doc, level).keys()].sort());
          }
        }
      } finally {
        delete g.game;
      }
    }
  });
});

describe('lores', () => {
  it('names and Additional Lore ranks', () => {
    expect(loreName('Life Science-lore')).toBe('Life Science Lore');
    expect(loreName('Hazard Lore')).toBe('Hazard Lore');
    expect([1, 3, 7, 15].map(additionalLoreRank)).toEqual([1, 2, 3, 4]);
  });
});

describe('mapping a synthetic sheet', () => {
  it('asks for missing boosts, a chosen flaw and a key attribute; never guesses', () => {
    const { plan, report } = mapRecord(
      record(5, [
        tab('ancestry', 'lashunta'),
        tab('class', 'witchwarper'),
        boost('charisma', 'ancestry-boosts'),
        boost('strength', 'attribute-boosts-level-1'),
      ]),
      index
    );
    const ids = report.openQuestions.map(q => q.id);
    expect(ids).toEqual(
      expect.arrayContaining(['boosts.levels.5', 'boosts.flaws', 'keyAttribute'])
    );
    expect(plan.keyAttribute).toBeUndefined();
    expect(report.warnings).toContain('Level 1 has 1 boosts instead of 4');
    // No key attribute: no spellcasting entry, said so.
    expect(plan.spellcasting).toEqual({});
  });

  it('takes the answers by question id', () => {
    const { plan, report } = mapRecord(
      record(1, [tab('ancestry', 'lashunta'), tab('class', 'witchwarper')]),
      index,
      { keyAttribute: 'int', 'boosts.flaws': ['str'] }
    );
    expect(plan.keyAttribute).toBe('int');
    expect(plan.boosts.flaws).toEqual(['str']);
    expect(report.openQuestions.map(q => q.id)).not.toContain('keyAttribute');
  });

  it('a technomancer: arcane, its slot table, prepared spells asked', () => {
    const { plan, report } = mapRecord(
      record(3, [
        tab('class', 'technomancer'),
        tab('spell', 'shield', {
          sourceRow: 'builder-spell-section--technomancer-spellcasting--0',
        }),
        tab('spell', 'bless', {
          parentSpellFeature: 'technomancer-spellcasting',
          selectionRank: 1,
        }),
      ]),
      index
    );
    expect(plan.spellcasting.prepared).toMatchObject({
      tradition: 'arcane',
      type: 'prepared',
      attribute: 'int',
      slots: { 0: 5, 1: 3, 2: 2 },
    });
    expect(plan.spells).toEqual([
      { slug: 'shield', rank: 0, entry: 'prepared' },
      { slug: 'bless', rank: 1, entry: 'prepared' },
    ]);
    expect(report.openQuestions.map(q => q.id)).toEqual(
      expect.arrayContaining([
        'spellcasting.prepared.prepared.0',
        'spellcasting.prepared.prepared.1',
      ])
    );
  });

  it('spells of a class without a caster profile are reported, not guessed', () => {
    const { plan, report } = mapRecord(
      record(2, [tab('class', 'soldier'), tab('spell', 'shield', {})]),
      index
    );
    expect(plan.spells).toEqual([]);
    expect(report.unmapped).toEqual([
      expect.objectContaining({ kind: 'spell', demiplane: 'shield' }),
    ]);
  });

  it('skill rank = training + increases; an untrained increase only trains', () => {
    const cls = eid();
    const { plan } = mapRecord(
      record(7, [
        tab('class', 'soldier', {}, cls),
        tab('background', 'trooper'),
        skill('athletics', 'skill-increase-level-3'),
        skill('athletics', 'skill-increase-level-7'),
        skill('stealth', 'skill-training-soldier'),
        skill('stealth', 'skill-increase-level-5'),
        skill('thievery', 'skill-increase-level-5-rm'),
        skill('Space Lore', `${cls}_select-skill-x`, { newLore: true, name: 'Space Lore' }),
      ]),
      index
    );
    expect(plan.skillSteps).toEqual({ athletics: 3, stealth: 2, thievery: 1 });
    expect(plan.loreSteps).toEqual({ 'Space Lore': 1 });
  });

  it('items: copies stack, quantities, hands and grades', () => {
    const pistol = eid();
    const rifle = eid();
    const { plan, report } = mapRecord(
      record(1, [
        tab('item', 'laser-pistol', { name: 'Laser Pistol' }, pistol),
        tab('item', 'arc-emitter', { name: 'Arc Emitter' }, rifle),
        tab('item', 'weapon-improvement-tactical', {
          metaItemType: 'item-grade',
          parentItemID: rifle,
        }),
        tab('item', 'medpatch-commercial', { name: 'x' }),
        tab('item', 'medpatch-commercial', { name: 'x' }),
        value('character_hand_primary_equipped-id', pistol),
        value('character_hand_offhand_equipped-id', rifle),
        value('character_currency_gold', 3),
        value('character_other-items-freetext', 'One thing\n\n- Another thing\n'),
      ]),
      index
    );
    expect(plan.items).toEqual([
      { slug: 'laser-pistol', quantity: 1, equipped: true, held: 'primary', grade: null },
      { slug: 'arc-emitter', quantity: 1, equipped: true, held: 'both', grade: 'tactical' },
      { slug: 'medpatch-commercial', quantity: 2, equipped: false, held: null, grade: null },
    ]);
    expect(report.warnings).toEqual(
      expect.arrayContaining([
        'Arc Emitter needs two hands; the sheet holds it in one, the plan in both',
        expect.stringContaining('3 gold'),
      ])
    );
    expect(plan.customItems).toEqual([
      { name: 'One thing', type: 'equipment' },
      { name: 'Another thing', type: 'equipment' },
    ]);
  });

  it('an empty feat slot is a question with the feats that fit', () => {
    const { report } = mapRecord(record(1, [tab('class', 'soldier')]), index);
    const q = report.openQuestions.find(x => x.id === 'feats.class.1');
    expect(q?.options).toEqual(expect.arrayContaining(['quick-swap']));
    expect(
      q?.options?.every(o => index.first(o)?.doc.system.traits.value.includes('soldier'))
    ).toBe(true);
  });

  it('an archetype slot turns the Free Archetype assumption on', () => {
    const result = mapRecord(
      record(2, [
        tab('class', 'soldier'),
        tab('feat', 'quick-swap', { sourceRow: 'archetype-feat-level-2' }),
      ]),
      index
    );
    expect(result.freeArchetype).toBe(true);
    expect(result.report.assumptions.some(a => a.includes('Free Archetype'))).toBe(true);
  });

  it('a feat no compendium has is unmapped, not invented', () => {
    const { plan, report } = mapRecord(
      record(1, [
        tab('class', 'soldier'),
        tab('feat', 'no-such-feat-xyz', { sourceRow: 'class-feat-level-1' }),
      ]),
      index
    );
    expect(plan.feats).toEqual([]);
    expect(report.unmapped).toEqual([
      expect.objectContaining({ kind: 'feat', demiplane: 'no-such-feat-xyz' }),
    ]);
  });
});

describe('more picks than allowed are asked, never cut', () => {
  it('level boosts: five on the sheet -> choose 4, in sheet order', () => {
    const attrs = ['strength', 'dexterity', 'constitution', 'wisdom', 'charisma'];
    const engines = [
      tab('class', 'soldier'),
      ...attrs.map(a => boost(a, 'attribute-boosts-level-1')),
    ];
    const first = mapRecord(record(1, engines), index);
    const q = first.report.openQuestions.find(x => x.id === 'boosts.levels.1');
    expect(q).toMatchObject({ options: ['str', 'dex', 'con', 'wis', 'cha'], choose: 4 });
    expect(first.plan.boosts.levels['1']).toBeUndefined();
    const answered = mapRecord(record(1, engines), index, {
      'boosts.levels.1': ['str', 'dex', 'con', 'cha'],
    });
    expect(answered.plan.boosts.levels['1']).toEqual(['str', 'dex', 'con', 'cha']);
    // An answer that is not a pick of the sheet does not count.
    const wrong = mapRecord(record(1, engines), index, {
      'boosts.levels.1': ['int', 'dex', 'con', 'cha'],
    });
    expect(wrong.report.openQuestions.map(x => x.id)).toContain('boosts.levels.1');
  });

  it('background boosts beyond the background`s picks', () => {
    const { report, plan } = mapRecord(
      record(1, [
        tab('background', 'timelost'),
        boost('strength', 'background-boosts'),
        boost('dexterity', 'background-boosts'),
        boost('wisdom', 'background-boosts'),
      ]),
      index
    );
    expect(report.openQuestions.find(q => q.id === 'boosts.background')?.choose).toBe(2);
    expect(plan.boosts.background).toEqual([]);
  });

  it('two classes on the sheet: which one', () => {
    const { report, plan } = mapRecord(
      record(1, [tab('class', 'soldier'), tab('class', 'envoy')]),
      index
    );
    expect(report.openQuestions.find(q => q.id === 'class')?.options).toEqual(['soldier', 'envoy']);
    expect(plan.class).toBeNull();
    const answered = mapRecord(record(1, [tab('class', 'soldier'), tab('class', 'envoy')]), index, {
      class: 'envoy',
    });
    expect(answered.plan.class).toBe('envoy');
  });

  it('an item question answered twice', () => {
    const feat = eid();
    const choice = (slug: string) =>
      engine('shared/selection/generic-choice/index.eng', {
        slug: `predatory-selection-${slug}`,
        choiceID: 'predatory-selection',
        parentEngine: feat,
      });
    const engines = [
      tab('ancestry', 'pahtra'),
      tab('feat', 'predatory', { sourceRow: 'ancestry-feats' }, feat),
      choice('claw'),
      choice('jaws'),
    ];
    const { plan, report } = mapRecord(record(1, engines), index);
    expect(report.openQuestions.find(q => q.id === 'choices.predatory.predatory')?.options).toEqual(
      ['claw', 'jaws']
    );
    expect(plan.choices.predatory).toBeUndefined();
    const answered = mapRecord(record(1, engines), index, {
      'choices.predatory.predatory': 'jaws',
    });
    expect(answered.plan.choices.predatory).toEqual({ predatory: 'jaws' });
  });
});

describe('free-text items', () => {
  it('one per line; a bracketed list is split, in order, commas in ( ) kept', () => {
    expect(
      splitFreeText(
        'Pocket lint, [Brass compass], [Tea set, 4 cups]  Snack bar (3, mint)\nOld coin\n- Map'
      )
    ).toEqual([
      'Pocket lint',
      'Brass compass',
      'Tea set, 4 cups',
      'Snack bar (3, mint)',
      'Old coin',
      'Map',
    ]);
    expect(splitFreeText('Mood ring (glows, sometimes)')).toEqual(['Mood ring (glows, sometimes)']);
    expect(splitFreeText('Lamp, red')).toEqual(['Lamp, red']);
    expect(splitFreeText('a [b] c')).toEqual(['a', 'b', 'c']);
    expect(splitFreeText('[unclosed')).toEqual(['[unclosed']);
    expect(splitFreeText('x [a] [b')).toEqual(['x', 'a', 'b']);
  });
});

describe('hands', () => {
  it('an item in the off hand is held in one hand, with a warning naming it', () => {
    const pistol = eid();
    const { plan, report } = mapRecord(
      record(1, [
        tab('item', 'laser-pistol', { name: 'Laser Pistol' }, pistol),
        value('character_hand_offhand_equipped-id', pistol),
      ]),
      index
    );
    expect(plan.items[0]).toMatchObject({ held: 'primary', equipped: true });
    expect(report.warnings).toContain(
      'Laser Pistol is held in the off hand on the sheet; the plan can only say primary (held in one hand)'
    );
  });
});

describe("the builder's notes", () => {
  it('lose their raw rule JSON', () => {
    expect(
      humanNote(
        'Internal Compartment: the question\'s filter ["item:level:1",{"or":["a"]}] cannot be fully checked before the build; if it does not fit, Foundry asks'
      )
    ).toBe(
      'Internal Compartment: which options fit depends on the character (ancestry, traits), which cannot all be checked before the build; if the pick does not fit, Foundry asks'
    );
    expect(
      humanNote(
        'Sniper asks "bonusFeat" only when ["self:level:2"], which cannot be told before the build (x); if it applies, Foundry asks'
      )
    ).toBe(
      'Sniper asks "bonusFeat" only under conditions that cannot be told before the build (x); if it applies, Foundry asks'
    );
    expect(humanNote('plain note')).toBe('plain note');
  });
});

describe('feats the plan has no place for', () => {
  it('a feat in a slot the class lacks, or in an unknown row: keep as bonus or drop, asked', () => {
    const engines = [
      tab('class', 'soldier'),
      tab('feat', 'quick-swap', { sourceRow: 'class-feat-level-1' }),
      tab('feat', 'fleet', { sourceRow: 'general-feat-level-1' }),
      tab('feat', 'toughness', { sourceRow: 'some-new-row' }),
    ];
    const first = mapRecord(record(1, engines), index);
    expect(
      first.report.openQuestions.filter(q => q.id.startsWith('feats.keep.')).map(q => q.id)
    ).toEqual(['feats.keep.fleet', 'feats.keep.toughness']);
    expect(first.plan.feats.map(f => f.slug)).toEqual(['quick-swap']);
    const answered = mapRecord(record(1, engines), index, {
      'feats.keep.fleet': 'bonus',
      'feats.keep.toughness': 'drop',
    });
    expect(answered.plan.feats).toEqual([
      { slug: 'quick-swap', group: 'class', level: 1 },
      { slug: 'fleet', group: null, level: 1 },
    ]);
  });
});
