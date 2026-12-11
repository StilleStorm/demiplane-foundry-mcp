/**
 * Every engine and row shape in the captured records is one the reader knows
 * (docs/demiplane-format.md describes them). A new shape fails here first.
 */
import { describe, expect, it } from 'vitest';
import { RecordView, tabula } from '../src/demiplane/record.js';
import { readRecord } from '../src/read.js';
import { loadIndex } from '../src/sf2e/index-loader.js';
import { classifyFeatRow } from '../src/sf2e/profiles/feat-slots.js';
import { CLASSES, fixtureRecord } from './helpers/golden.js';

const ENGINES = new Set([
  'core/character.eng',
  'core/selection/attribute/boost.eng',
  'core/selection/skill/increase/index.eng',
  'shared/selection/generic-choice/index.eng',
]);
const KINDS = new Set([
  'ancestry',
  'heritage',
  'background',
  'class',
  'class-feature',
  'feat',
  'spell',
  'item',
]);
const U = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

describe.each(CLASSES)('%s record', name => {
  const record = fixtureRecord(name);
  const view = new RecordView(record);
  const cls = view.ofKind('class')[0];

  it('has only known engines', () => {
    for (const e of view.builder) {
      const t = tabula(e.name);
      expect(t ? KINDS.has(t.kind) : ENGINES.has(e.name), e.name).toBe(true);
    }
  });

  it('has only known feat rows', () => {
    for (const { engine } of view.ofKind('feat')) {
      const row = classifyFeatRow(
        engine.args?.sourceRow,
        cls.slug,
        cls.engine.demiplaneEngineId ?? null
      );
      expect(row.kind, String(engine.args?.sourceRow)).not.toBe('unknown');
    }
  });

  it('has only known boost, skill, spell and item rows', () => {
    for (const e of view.builder) {
      const row = String(e.args?.sourceRow ?? '');
      if (e.name === 'core/selection/attribute/boost.eng') {
        expect(row).toMatch(
          /^(ancestry-boosts|background-boosts|attribute-boosts-level-\d+(-rm)?)$/
        );
      }
      if (e.name === 'core/selection/skill/increase/index.eng') {
        expect(row).toMatch(
          new RegExp(
            `^(skill-increase-level-\\d+(-rm)?|skill-training-[a-z]+|${U}_.*select-skill-.*)$`
          )
        );
      }
      if (e.name.startsWith('tabula/spell/')) {
        const ok =
          /^builder-spell-section--[a-z-]+--\d+$/.test(row) ||
          e.args?.sourceType === 'select-spell';
        expect(ok, row).toBe(true);
      }
      if (e.name.startsWith('tabula/item/')) {
        expect([undefined, 'item-grade', 'item-rune']).toContain(e.args?.metaItemType);
      }
      if (e.name.startsWith('tabula/class-feature/')) expect(row).toMatch(/^[a-z-]+$/);
    }
  });

  it('reads without unknown-shape warnings', async () => {
    const result = await readRecord(record, loadIndex({}));
    expect(result.warnings.filter(w => /does not know|unknown/i.test(w))).toEqual([]);
    expect(result.unmapped.filter(u => u.kind === 'engine')).toEqual([]);
  });
});
