/**
 * The sf2e knowledge the reader works with: the bundled index (data/sf2e-index.json.gz,
 * generated from the pinned system release), or another index file (SF2E_INDEX), or a
 * local system's packs read directly (SF2E_PACKS=<system>/packs).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { itemSlug } from '../vendor/bridge/sf2e-character-builder.js';
import { buildIndexData, mergeLang, type IndexDoc, type Sf2eIndexData } from './index-build.js';
import { readPackDocuments } from './leveldb.js';
import { packageDataDir } from './overlay.js';

/**
 * The order Foundry lists the system's Item packs in (system.json): the builder takes the
 * first entry of a slug in this order, so the offline check does too.
 */
export const PACK_ORDER = [
  'actions',
  'ancestries',
  'ancestry-features',
  'backgrounds',
  'classes',
  'class-features',
  'familiar-abilities',
  'feats',
  'heritages',
  'spells',
  'conditions',
  'equipment-effects',
  'other-effects',
  'feat-effects',
  'spell-effects',
  'equipment',
  'deities',
  'bestiary-ability-glossary-srd',
  'starfinder-society-boons',
];

export interface IndexedDoc {
  uuid: string;
  pack: string;
  slug: string;
  doc: IndexDoc;
}

export class Sf2eIndex {
  readonly byUuid = new Map<string, IndexedDoc>();
  readonly bySlug = new Map<string, IndexedDoc[]>();
  readonly all: IndexedDoc[] = [];

  constructor(
    readonly data: Sf2eIndexData,
    /** Where it came from: "bundled", "SF2E_INDEX=<file>", "SF2E_PACKS=<dir>". */
    readonly origin: string
  ) {
    const packs = [
      ...PACK_ORDER.filter(p => p in data.packs),
      ...Object.keys(data.packs).filter(p => !PACK_ORDER.includes(p)),
    ];
    for (const pack of packs) {
      for (const doc of data.packs[pack] ?? []) {
        const entry: IndexedDoc = {
          uuid: `Compendium.sf2e.${pack}.Item.${doc._id}`,
          pack,
          slug: itemSlug(doc),
          doc,
        };
        this.all.push(entry);
        this.byUuid.set(entry.uuid, entry);
        const list = this.bySlug.get(entry.slug) ?? [];
        list.push(entry);
        this.bySlug.set(entry.slug, list);
      }
    }
  }

  get version(): string {
    return `${this.data.system.id} ${this.data.system.version}`;
  }

  /** English text of an i18n key, or the key itself. */
  label(key: string): string {
    return this.data.labels[key] ?? key;
  }

  /** Every entry with this slug whose type fits. */
  find(slug: string, typeOk: (type: string) => boolean = () => true): IndexedDoc[] {
    return (this.bySlug.get(slug) ?? []).filter(e => typeOk(e.doc.type));
  }

  /** The first entry with this slug and a fitting type, as the builder picks it. */
  first(slug: string, typeOk: (type: string) => boolean = () => true): IndexedDoc | undefined {
    return this.find(slug, typeOk)[0];
  }
}

function findBundled(): string {
  const file = path.join(packageDataDir(), 'sf2e-index.json.gz');
  if (!existsSync(file))
    throw new Error('The bundled sf2e index (data/sf2e-index.json.gz) is missing');
  return file;
}

export function readIndexFile(file: string): Sf2eIndexData {
  const bytes = readFileSync(file);
  const text =
    bytes[0] === 0x1f && bytes[1] === 0x8b
      ? gunzipSync(bytes).toString('utf8')
      : bytes.toString('utf8');
  const data = JSON.parse(text) as Sf2eIndexData;
  if (data.format !== 1 || typeof data.packs !== 'object') {
    throw new Error(`${file} is not an sf2e index (format 1)`);
  }
  return data;
}

/** An index from an installed system's packs folder (read-only, Foundry may be running). */
export function indexFromPacks(packsDir: string): Sf2eIndexData {
  const systemDir = path.dirname(path.resolve(packsDir));
  const systemFile = path.join(systemDir, 'system.json');
  const system = existsSync(systemFile) ? JSON.parse(readFileSync(systemFile, 'utf8')) : null;
  const langFiles = (system?.languages ?? [])
    .filter((l: any) => l.lang === 'en')
    .map((l: any) => path.join(systemDir, l.path))
    .filter((f: string) => existsSync(f))
    .map((f: string) => JSON.parse(readFileSync(f, 'utf8')) as Record<string, any>);
  return buildIndexData({
    readPack: name => {
      const dir = path.join(packsDir, name);
      return existsSync(dir) ? readPackDocuments(dir) : null;
    },
    lang: mergeLang(langFiles),
    system: { id: system?.id ?? 'sf2e', version: system?.version ?? 'unknown' },
    source: `local packs ${packsDir}`,
  });
}

let cached: Sf2eIndex | null = null;

/** The index for this process: SF2E_PACKS, else SF2E_INDEX, else the bundled one. */
export function loadIndex(env: NodeJS.ProcessEnv = process.env): Sf2eIndex {
  if (cached) return cached;
  if (env.SF2E_PACKS) {
    cached = new Sf2eIndex(indexFromPacks(env.SF2E_PACKS), `SF2E_PACKS=${env.SF2E_PACKS}`);
  } else if (env.SF2E_INDEX) {
    cached = new Sf2eIndex(readIndexFile(env.SF2E_INDEX), `SF2E_INDEX=${env.SF2E_INDEX}`);
  } else {
    cached = new Sf2eIndex(readIndexFile(findBundled()), 'bundled');
  }
  return cached;
}
