import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSpellLists, stripDoc } from '../src/sf2e/index-build.js';
import { loadIndex } from '../src/sf2e/index-loader.js';
import { packageDataDir } from '../src/sf2e/overlay.js';

const index = loadIndex({});

describe('bundled sf2e index', () => {
  it('is the pinned release, under 600 KB gzipped', () => {
    const pin = JSON.parse(readFileSync(path.join(packageDataDir(), 'sf2e-source.json'), 'utf8'));
    expect(index.data.system).toMatchObject({
      id: 'sf2e',
      version: pin.version,
      sha256: pin.sha256,
    });
    expect(statSync(path.join(packageDataDir(), 'sf2e-index.json.gz')).size).toBeLessThan(600_000);
  });

  it('holds the item packs, without descriptions', () => {
    for (const pack of [
      'ancestries',
      'backgrounds',
      'classes',
      'class-features',
      'feats',
      'spells',
      'equipment',
    ]) {
      expect(index.data.packs[pack]?.length, pack).toBeGreaterThan(0);
    }
    expect(index.all.every(e => e.doc.system.description === undefined)).toBe(true);
    expect(index.first('mystic')?.uuid).toMatch(/^Compendium\.sf2e\.classes\.Item\./);
  });

  it('lists the Healing connection spells and epiphanies from its text', () => {
    const healing = index.first('healing', t => t === 'feat')!;
    const list = index.data.spellLists[healing.uuid];
    expect(list.heading).toBe('Connection Spells');
    expect(list.ranks['0']).toEqual(['stabilize']);
    expect(list.ranks['1']).toEqual(['heal']);
    expect(list.ranks['2']).toEqual(['false-vitality']);
    expect(Object.keys(list.ranks)).toHaveLength(10);
    expect(list.focus).toEqual({
      initial: 'infusion',
      advanced: 'vitality-nova',
      greater: 'vital-rebirth',
    });
  });

  it('has the English labels of question options', () => {
    expect(index.label('PF2E.SpecificRule.TerrainStalker.Rubble')).toBe('Rubble');
    expect(index.label('PF2E.Skill.Diplomacy')).toBe('Diplomacy');
  });
});

describe('parseSpellLists', () => {
  it('reads ranked lists and focus lists, skipping unknown spells', () => {
    const ids: Record<string, string> = { a: 'alpha', b: 'beta', c: 'gamma' };
    const list = parseSpellLists(
      '<p><strong>Connection Spells</strong></p><ul><li>cantrip: @UUID[Compendium.sf2e.spells.Item.a]{A};</li>' +
        '<li>1st: @UUID[Compendium.sf2e.spells.Item.b]{B}; 2nd: @UUID[Compendium.sf2e.spells.Item.zz]{?}</li></ul>' +
        '<p><strong>Epiphany Spells</strong></p><ul><li>initial: @UUID[Compendium.sf2e.spells.Item.c]{C}</li></ul>',
      id => ids[id]
    );
    expect(list).toEqual({
      heading: 'Connection Spells',
      ranks: { '0': ['alpha'], '1': ['beta'] },
      focusHeading: 'Epiphany Spells',
      focus: { initial: 'gamma' },
    });
    expect(parseSpellLists('<p>No lists here.</p>', () => 'x')).toBeNull();
  });
});

describe('stripDoc', () => {
  it('drops descriptions, publication, images and bookkeeping', () => {
    const doc = stripDoc({
      _id: 'x',
      name: 'X',
      type: 'feat',
      img: 'a.webp',
      _stats: {},
      flags: { a: 1 },
      folder: 'f',
      sort: 1,
      system: { description: { value: 'text' }, publication: {}, slug: 'x', rules: [] },
    });
    expect(doc).toEqual({ _id: 'x', name: 'X', type: 'feat', system: { slug: 'x', rules: [] } });
  });
});

describe('no game text in the bundled index', () => {
  it('has no description, no HTML and no prose anywhere', () => {
    const data = loadIndex({}).data;
    const found: string[] = [];
    const walk = (value: unknown, at: string) => {
      if (typeof value === 'string') {
        const formula = /^[a-z]+\(/.test(value);
        if (/<[a-z/][^>]*>/i.test(value)) found.push(`${at}: HTML`);
        else if (!formula && value.split(/\s+/).length > 12) found.push(`${at}: prose`);
        return;
      }
      if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${at}[${i}]`));
      else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
          if (k === 'description') found.push(`${at}.${k}`);
          walk(v, `${at}.${k}`);
        }
      }
    };
    walk(data.packs, 'packs');
    walk(data.labels, 'labels');
    expect(found).toEqual([]);
  });
});
