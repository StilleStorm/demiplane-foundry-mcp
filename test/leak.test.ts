/**
 * Committed fixtures hold no player data.
 *
 * Always (CI): every UUID is in the fake namespace, names and portraits are the fixed test
 * values, no account fields, only allowlisted sheet keys.
 *
 * Locally, with the raw captures (DEMIPLANE_CAPTURES=<dir> holding <class>.record.json):
 * each fixture is exactly what the anonymiser makes of its capture, and nothing
 * identifying from the capture (ids, names, links, typed text) survives in it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  anonymiseRecord,
  FAKE_AVATAR,
  FAKE_UUID,
  isGameName,
  TOKEN,
} from '../src/demiplane/anonymise.js';
import { ATTRIBUTES } from '../src/sf2e/skills.js';
import { UUID, type DemiplaneRecord } from '../src/demiplane/record.js';
import { loadIndex } from '../src/sf2e/index-loader.js';

const FIXTURES = path.join(__dirname, 'fixtures', 'records');
/** The golden outputs, made from the fixtures: checked the same way. */
const EXPECTED = path.join(__dirname, 'fixtures', 'expected');
const fixtures = readdirSync(FIXTURES).filter(f => f.endsWith('.json'));

describe('committed record fixtures (CI)', () => {
  it('exist', () => {
    expect(fixtures.sort()).toEqual([
      'envoy.json',
      'mystic.json',
      'operative.json',
      'soldier.json',
    ]);
  });

  for (const file of fixtures) {
    const text = readFileSync(path.join(FIXTURES, file), 'utf8');
    const record = JSON.parse(text) as DemiplaneRecord;

    it(`${file}: only fake UUIDs`, () => {
      const all = text.match(new RegExp(UUID.source, 'gi')) ?? [];
      expect(all.length).toBeGreaterThan(0);
      expect(all.filter(u => !FAKE_UUID.test(u))).toEqual([]);
    });

    it(`${file}: its golden output holds no Demiplane ids or links`, () => {
      const golden = readFileSync(path.join(EXPECTED, file), 'utf8');
      expect(golden.match(new RegExp(UUID.source, 'gi')) ?? []).toEqual([]);
      expect(golden.match(/https?:\/\//g) ?? []).toEqual([]);
    });

    it(`${file}: no account fields, test name, fake portrait`, () => {
      for (const key of ['user', 'user_id', 'character_links', 'created', 'updated']) {
        expect(record).not.toHaveProperty(key);
      }
      expect(record.id).toBe('0');
      expect(record.name).toMatch(/^Test [A-Z][a-z]+$/);
      expect(record.nexus).toEqual({ slug: 'starfinder2e' });
      const links = text.match(/https?:\/\/[^"\s]+/g) ?? [];
      expect(new Set(links)).toEqual(new Set([FAKE_AVATAR]));
    });

    it(`${file}: sheet values are numbers, fake ids, known tokens or placeholders`, () => {
      const TOKENS = new Set(['na', 'default', 'two-boosts', 'placeholder', 'true', 'false']);
      for (const e of record.data.engines) {
        if (e.type !== 'CustomDemiplaneEngine') continue;
        const v = e.value;
        if (v === null || typeof v === 'number' || typeof v === 'boolean') continue;
        expect(typeof v, e.name).toBe('string');
        const text = String(v);
        const ok =
          /^(Placeholder text|Placeholder item \d+(\nPlaceholder item \d+)*|Test [A-Z][a-z]+)$/.test(
            text
          ) ||
          text === FAKE_AVATAR ||
          FAKE_UUID.test(text) ||
          /^-?[0-9.]+$/.test(text) ||
          TOKENS.has(text) ||
          text.toLowerCase() in ATTRIBUTES;
        expect(ok, `${e.name}: ${text}`).toBe(true);
      }
    });

    it(`${file}: builder engines hold only known fields, tokens and game names`, () => {
      const engineKeys = new Set([
        'id',
        'name',
        'type',
        'saveType',
        'storeType',
        'demiplaneEngineId',
        'args',
        'value',
      ]);
      for (const e of record.data.engines) {
        for (const k of Object.keys(e)) expect(engineKeys.has(k), k).toBe(true);
        if (e.type === 'CustomDemiplaneEngine') continue;
        expect(e.name).toMatch(TOKEN);
        for (const [k, v] of Object.entries(e.args ?? {})) {
          if (k === 'name') {
            expect(
              isGameName(String(v)) || v === 'Placeholder Lore' || v === 'Placeholder name',
              String(v)
            ).toBe(true);
          } else if (typeof v === 'string') {
            expect(v, k).toMatch(TOKEN);
          } else if (v && typeof v === 'object') {
            expect(['sourceData', 'addEngineStatus'], k).toContain(k);
          } else {
            expect(v === null || ['number', 'boolean'].includes(typeof v), k).toBe(true);
          }
        }
      }
      for (const [k, v] of Object.entries(record)) {
        if (['data', 'formated_data', 'nexus'].includes(k)) continue;
        expect(v === null || typeof v !== 'object', k).toBe(true);
      }
      for (const e of record.data.engines) {
        if (e.args?.newLore === true) expect(e.args.name).toBe('Placeholder Lore');
      }
    });
  }
});

const CAPTURES = process.env.DEMIPLANE_CAPTURES;

/**
 * Words of Demiplane's own structure (engine paths, sheet keys, record fields, its page
 * configuration), reviewed by hand: none is something a player typed.
 */
const STRUCTURAL_WORDS: string[] = [
  'add',
  'addenginestatus',
  'age',
  'amazonaws',
  'anathema',
  'args',
  'arrows',
  'attitude',
  'attribute',
  'background',
  'base',
  'beliefs',
  'birthplace',
  'boosts',
  'both',
  'buildersection',
  'campaign',
  'category',
  'character',
  'characterbuilder',
  'charactersheet',
  'choice',
  'choiceid',
  'class',
  'com',
  'copper',
  'credits',
  'currency',
  'customdemiplaneengine',
  'default',
  'deleted',
  'demiplane',
  'demiplaneengine',
  'demiplaneengineid',
  'drawer',
  'edicts',
  'edit',
  'enable',
  'enabled',
  'enemies',
  'eng',
  'engineid',
  'engines',
  'equipment',
  'equipped',
  'exp',
  'feat',
  'feats',
  'feature',
  'filter',
  'flat',
  'format',
  'formated',
  'freetext',
  'gender',
  'generation',
  'grade',
  'hidefromequipment',
  'https',
  'improvement',
  'increase',
  'index',
  'items',
  'languages',
  'level',
  'limits',
  'list',
  'lorechoice',
  'max',
  'metaitemtype',
  'nationality',
  'newlore',
  'nexus',
  'notes',
  'npc',
  'offhand',
  'option',
  'order',
  'overridden',
  'parentengine',
  'parentitemid',
  'parentspellfeature',
  'permission',
  'personality',
  'platinum',
  'png',
  'preferences',
  'prod',
  'prof',
  'proficiencies',
  'quantity',
  'rec',
  'row',
  'savetype',
  'score',
  'section',
  'select',
  'selected',
  'selection',
  'selectiongroup',
  'selectionrank',
  'sheet',
  'slots',
  'slug',
  'sourcedata',
  'sourcerow',
  'sourcetype',
  'starting',
  'startsequipped',
  'storetype',
  'tab',
  'tableid',
  'tabula',
  'type',
  'upb',
  'url',
  'user',
  'uuid',
  'value',
  'version',
  'west',
];

describe.runIf(CAPTURES && existsSync(CAPTURES))('raw captures vs fixtures (local)', () => {
  const vocabulary = new Set<string>();
  const add = (text: string) => {
    for (const w of text.toLowerCase().split(/[^\p{L}]+/u)) if (w) vocabulary.add(w);
  };
  const index = loadIndex({});
  for (const e of index.all) {
    add(e.doc.name);
    add(e.slug);
  }
  for (const label of Object.values(index.data.labels)) add(label);
  // Demiplane's own structural words (engine paths, rows, sheet keys, record fields),
  // reviewed by hand: none is something a player typed.
  for (const w of STRUCTURAL_WORDS) vocabulary.add(w);

  for (const file of fixtures) {
    const capture = path.join(CAPTURES ?? '', file.replace(/\.json$/, '.record.json'));

    it(`${file} is the anonymiser's output for its capture`, () => {
      const raw = JSON.parse(readFileSync(capture, 'utf8')) as DemiplaneRecord;
      const committed = readFileSync(path.join(FIXTURES, file), 'utf8');
      expect(`${JSON.stringify(anonymiseRecord(raw).record, null, 2)}\n`).toBe(committed);
    });

    it(`${file} keeps nothing identifying from its capture`, () => {
      const rawText = readFileSync(capture, 'utf8');
      const raw = JSON.parse(rawText) as unknown;
      const expected = path.join(EXPECTED, file);
      const committed = [
        readFileSync(path.join(FIXTURES, file), 'utf8'),
        existsSync(expected) ? readFileSync(expected, 'utf8') : '',
      ]
        .join('\n')
        .toLowerCase();
      // Every string of the raw record (values and keys, at any depth) is a secret unless
      // it is made only of game words, structural words, numbers and UUIDs; UUIDs are
      // secrets themselves (the fixtures use fake ones).
      const secrets = new Set<string>();
      const visit = (value: unknown) => {
        if (typeof value === 'string') {
          for (const u of value.match(new RegExp(UUID.source, 'gi')) ?? []) secrets.add(u);
          const words = value
            .replace(new RegExp(UUID.source, 'gi'), ' ')
            .toLowerCase()
            .split(/[^\p{L}]+/u)
            .filter(w => w.length >= 3);
          if (words.some(w => !vocabulary.has(w))) {
            for (const line of value.split('\n'))
              if (line.trim().length >= 3) secrets.add(line.trim());
            for (const w of words) if (!vocabulary.has(w)) secrets.add(w);
          }
        } else if (Array.isArray(value)) value.forEach(visit);
        else if (value && typeof value === 'object') {
          for (const [k, v] of Object.entries(value)) {
            visit(k);
            visit(v);
          }
        }
      };
      visit(raw);
      // The account and the character's own name, whatever words they are made of.
      const r = raw as Record<string, any>;
      for (const v of [r.id, r.user_id, r.user?.id, r.user?.username, r.name, r.avatar_url]) {
        if (typeof v === 'string' && v) secrets.add(v);
      }
      const found = [...secrets].filter(s => committed.includes(s.toLowerCase()));
      expect(found).toEqual([]);
      expect(secrets.size).toBeGreaterThan(10);
    });
  }
});
