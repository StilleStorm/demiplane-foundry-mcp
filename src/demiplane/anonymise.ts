/**
 * Turns a raw Demiplane record (a real player's character) into a test fixture that holds
 * nothing personal: the builder choices stay, everything that identifies or was written
 * by a person goes.
 *
 * - dropped: the user, user ids, links to other characters, timestamps, the nexus
 *   configuration, Demiplane's engine cache, and every sheet value not on the allowlist;
 * - the name becomes "Test <Class>", the portrait a fixed fake link;
 * - every UUID is replaced, consistently, by one in a fake namespace
 *   (00000000-0000-4000-8000-<counter>), so references between engines still work;
 * - free text on the allowlist (item names typed in, notes, appearance, a lore the player
 *   named) becomes placeholder text; a list keeps its number of lines;
 * - builder engines keep only known fields; their args only known structural keys, whose
 *   strings must be tokens (slugs, rows, ids), and a `name` only if it is a game name
 *   (a compendium name, an option label, a skill or attribute), else a placeholder.
 */
import { loadIndex } from '../sf2e/index-loader.js';
import { ATTRIBUTES, SF2E_SKILLS } from '../sf2e/skills.js';
import { tabula, UUID, type DemiplaneEngine, type DemiplaneRecord } from './record.js';

export const FAKE_UUID = /^00000000-0000-4000-8000-[0-9a-f]{12}$/;
export const FAKE_AVATAR =
  'https://demiplane-prod-app-avatar.s3.us-west-2.amazonaws.com/00000000-0000-4000-8000-000000000000.png';

type Policy = 'keep' | 'token' | 'placeholder' | 'lines' | 'name' | 'avatar';

/**
 * Sheet values kept, by key pattern (<U> is any UUID). keep: numbers and ids; token: a
 * short code word (an attribute, "two-boosts"), else a placeholder; placeholder/lines:
 * free text, replaced. Anything else is dropped.
 */
const CUSTOM_KEYS: [RegExp, Policy][] = [
  [/^character_name$/, 'name'],
  [/^character_avatar$/, 'avatar'],
  [
    /^(character_level|exp|character_hero-points|character_hit-points_current|character_focus_current)$/,
    'keep',
  ],
  [/^character_currency_[a-z_]+$/, 'keep'],
  [/^(ancestry-boost-option|ancestry-no-limits|preferences--enable-ancestry-paragon)$/, 'token'],
  [/^character_hand_(primary|offhand|both)_equipped[-_]id$/, 'token'],
  [/^character_spell-feature_[a-z0-9-]+_spell-slots_rank-\d+_current$/, 'keep'],
  [/^character_attack_[a-z_]+_prof$/, 'keep'],
  [/^<U>(_[a-z0-9-]+-<U>)?-is-equipped$/, 'keep'],
  [/^<U>--quantity$/, 'keep'],
  [/^<U>--(bulk|check-penalty--add|strength-score--add|defense-prof)(--overridden)?$/, 'token'],
  [
    /^<U>-(attack-prof|attack-attribute|attack-base-damage-flat-damage--attribute)(--overridden)?$/,
    'token',
  ],
  [/^<U>-override-name--overridden$/, 'keep'],
  [/^<U>-override-name$/, 'placeholder'],
  [/^list--item-upgrades--<U>-max--add(--overridden)?$/, 'keep'],
  [/^value--item-magazine-current--<U>$/, 'keep'],
  [/^character_[a-z0-9-]+-<U>-\d+-lore_name$/, 'placeholder'],
  [/^character-languages-user$/, 'placeholder'],
  [/^character_other-items-freetext$/, 'lines'],
  [
    /^character_(appearance|personality|campaign|notes|backstory|biography)_[a-z_-]+$/,
    'placeholder',
  ],
];

/** A structural string: a slug, a row, an engine path, an id (after the UUIDs are remapped). */
export const TOKEN = /^[A-Za-z0-9_./-]{0,300}$/;

/** Engine fields kept; anything else is dropped. */
const ENGINE_KEYS = [
  'id',
  'name',
  'type',
  'saveType',
  'storeType',
  'demiplaneEngineId',
  'args',
  'value',
];
/** Builder engine args kept, by the kind of value they may hold. */
const ARG_TOKENS = [
  'id',
  'slug',
  'sourceRow',
  'parentEngine',
  'parentItemID',
  'parentSpellFeature',
  'builderSection',
  'choiceID',
  'metaItemType',
  'sourceType',
  'selectionGroup',
  'tableID',
];
const ARG_FLAGS = ['hideFromEquipment', 'loreChoice', 'newLore', 'startsEquipped'];
const ARG_NUMBERS = ['selectionRank'];

let names: Set<string> | null = null;
const fold = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .trim();
/** Whether a name is game content (so not something a player wrote). */
export function isGameName(text: string): boolean {
  if (!names) {
    const index = loadIndex({});
    names = new Set<string>();
    for (const e of index.all) names.add(fold(e.doc.name));
    for (const label of Object.values(index.data.labels)) names.add(fold(label));
    for (const s of SF2E_SKILLS) names.add(s);
    for (const a of Object.keys(ATTRIBUTES)) names.add(a);
  }
  const f = fold(text);
  return f === '' || names.has(f) || (f.endsWith('s') && names.has(f.slice(0, -1)));
}

function cleanArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (ARG_TOKENS.includes(k)) {
      if (v === null || (typeof v === 'string' && TOKEN.test(v))) out[k] = v;
      else if (typeof v === 'string') out[k] = 'placeholder';
    } else if (ARG_FLAGS.includes(k)) {
      if (typeof v === 'boolean') out[k] = v;
    } else if (ARG_NUMBERS.includes(k)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    } else if (k === 'name') {
      if (typeof v === 'string') out[k] = isGameName(v) ? v : 'Placeholder name';
    } else if (k === 'sourceData' && v && typeof v === 'object') {
      // An item an ancestry grants: which ancestry (game content), no free text.
      const d = v as Record<string, unknown>;
      const kept: Record<string, unknown> = {};
      for (const t of ['slug', 'category', 'engineID']) {
        if (typeof d[t] === 'string' && TOKEN.test(d[t])) kept[t] = d[t];
      }
      if (typeof d.name === 'string' && isGameName(d.name)) kept.name = d.name;
      out[k] = kept;
    } else if (k === 'addEngineStatus' && v && typeof v === 'object') {
      out[k] = Object.fromEntries(
        Object.entries(v).filter(([key, flag]) => TOKEN.test(key) && typeof flag === 'boolean')
      );
    }
    // Any other key is dropped.
  }
  return out;
}

function policyOf(key: string): Policy | null {
  const shape = key.replace(new RegExp(UUID.source, 'g'), '<U>');
  return CUSTOM_KEYS.find(([re]) => re.test(shape))?.[1] ?? null;
}

/** Record fields kept (values must be tokens, numbers, booleans or null). */
const KEEP_RECORD_KEYS = [
  'uuid',
  'nexus_id',
  'generation',
  'selected_builder_slug',
  'selected_sheet_slug',
  'version',
  'enabled',
  'is_npc',
  'level',
  'class',
  'edit_permission',
  'view_permission',
  'deleted_at',
  'npc_id',
];

function isScalar(value: unknown): boolean {
  return value === null || typeof value === 'number' || typeof value === 'boolean';
}

/** The engine with known fields only. */
function pick(engine: DemiplaneEngine): DemiplaneEngine {
  return Object.fromEntries(
    Object.entries(engine).filter(([k]) => ENGINE_KEYS.includes(k))
  ) as unknown as DemiplaneEngine;
}

export interface AnonymiseResult {
  record: DemiplaneRecord;
  /** Sheet keys dropped, by shape (for the report of the script). */
  droppedKeys: string[];
}

export function anonymiseRecord(raw: DemiplaneRecord): AnonymiseResult {
  const uuids = new Map<string, string>();
  const fake = (uuid: string): string => {
    const key = uuid.toLowerCase();
    let out = uuids.get(key);
    if (!out) {
      out = `00000000-0000-4000-8000-${(uuids.size + 1).toString(16).padStart(12, '0')}`;
      uuids.set(key, out);
    }
    return out;
  };
  const remap = (text: string) => text.replace(new RegExp(UUID.source, 'gi'), fake);
  const remapDeep = (value: unknown): unknown => {
    if (typeof value === 'string') return remap(value);
    if (Array.isArray(value)) return value.map(remapDeep);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [remap(k), remapDeep(v)]));
    }
    return value;
  };

  const classSlug =
    raw.data.engines.map(e => tabula(e.name)).find(t => t?.kind === 'class')?.slug ?? 'character';
  const name = `Test ${classSlug.charAt(0).toUpperCase()}${classSlug.slice(1)}`;

  const droppedKeys = new Set<string>();
  const engines: DemiplaneEngine[] = [];
  for (const engine of raw.data.engines) {
    if (engine.type === 'CustomDemiplaneEngine') {
      const policy = policyOf(engine.name);
      if (!policy) {
        droppedKeys.add(engine.name.replace(new RegExp(UUID.source, 'g'), '<U>'));
        continue;
      }
      // Placeholders go in after the UUIDs are remapped (the fake portrait has one).
      const mapped = remapDeep(engine) as DemiplaneEngine;
      let value = mapped.value;
      if (policy === 'name') value = name;
      else if (policy === 'avatar') value = value ? FAKE_AVATAR : value;
      else if (policy === 'placeholder') value = value ? 'Placeholder text' : value;
      else if (policy === 'lines') {
        const lines = typeof value === 'string' ? value.split('\n').filter(l => l.trim()) : [];
        value = lines.map((_, i) => `Placeholder item ${i + 1}`).join('\n');
      } else if (policy === 'token') {
        if (typeof value === 'string') {
          if (!/^([a-z0-9_-]{0,24}|[0-9a-f-]{36})$/i.test(value)) value = 'placeholder';
        } else if (!isScalar(value)) value = null;
      } else if (typeof value === 'string') {
        if (!/^-?[0-9.]*$/.test(value)) value = null;
      } else if (!isScalar(value)) value = null;
      engines.push({ ...pick(mapped), value });
      continue;
    }
    const mapped = pick(remapDeep(engine) as DemiplaneEngine);
    if (typeof mapped.name !== 'string' || !TOKEN.test(mapped.name)) continue;
    const args = mapped.args ? cleanArgs(mapped.args) : mapped.args;
    if (args) mapped.args = args;
    // A Lore the player named (Demiplane "new lore"): its name is free text.
    if (args && args.newLore === true) {
      args.name = 'Placeholder Lore';
      args.slug = 'Placeholder-lore';
    }
    for (const k of ['type', 'saveType', 'storeType', 'demiplaneEngineId', 'id'] as const) {
      const v = mapped[k];
      if (v !== undefined && (typeof v !== 'string' || !TOKEN.test(v))) delete mapped[k];
    }
    engines.push(mapped);
  }

  const record: DemiplaneRecord = { id: '0', uuid: '', data: { engines: [] } };
  for (const key of KEEP_RECORD_KEYS) {
    if (!(key in raw)) continue;
    const value = remapDeep(raw[key]);
    // Only scalars, and strings only as tokens: anything else (an object we do not know) is dropped.
    const ok =
      value === null ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      (typeof value === 'string' && TOKEN.test(value));
    (record as Record<string, unknown>)[key] = ok ? value : null;
  }
  record.name = name;
  record.avatar_url = raw.avatar_url ? FAKE_AVATAR : (raw.avatar_url ?? null);
  record.nexus = raw.nexus ? { slug: raw.nexus.slug ?? 'starfinder2e' } : null;
  const format = raw.formated_data?.format ?? {};
  record.formated_data = {
    format: {
      name,
      class: format.class ?? null,
      level: format.level ?? null,
      avatar: format.avatar ? FAKE_AVATAR : null,
    },
  };
  record.data = { engines };
  return { record, droppedKeys: [...droppedKeys].sort() };
}
