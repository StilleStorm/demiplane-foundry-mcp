/**
 * Builds the sf2e knowledge index from the system's compendium packs: the item documents
 * the builder and the mapping work with, without descriptions, publication data, images
 * and Foundry bookkeeping, plus what is only in texts (the labels of question options, and
 * the spell lists a mystic connection or a witchwarper paradox names in its description).
 *
 * Used by scripts/generate-index.ts (from the pinned release zip) and at run time when
 * SF2E_PACKS points at a local system's packs.
 */

/** The Item packs the index holds: every Item pack of the sf2e system (not pf2e's). */
export const INDEX_PACKS = [
  'actions',
  'ancestries',
  'ancestry-features',
  'backgrounds',
  'class-features',
  'classes',
  'conditions',
  'deities',
  'equipment',
  'equipment-effects',
  'familiar-abilities',
  'feat-effects',
  'feats',
  'heritages',
  'other-effects',
  'spell-effects',
  'spells',
  'starfinder-society-boons',
  'bestiary-ability-glossary-srd',
] as const;

export interface IndexDoc {
  _id: string;
  name: string;
  type: string;
  system: Record<string, any>;
}

/** Spells a feature names in its text, by rank ("0" = cantrip), and its focus spells. */
export interface SpellList {
  /** "Connection Spells", "Paradox Spells". */
  heading: string;
  ranks: Record<string, string[]>;
  /** "Epiphany Spells", "Warp Spells": initial / advanced / greater. */
  focusHeading?: string;
  focus?: Record<string, string>;
}

export interface Sf2eIndexData {
  format: 1;
  system: { id: string; version: string; download?: string; sha256?: string };
  source: string;
  packs: Record<string, IndexDoc[]>;
  /** English text of the i18n keys of ChoiceSet options (their labels). */
  labels: Record<string, string>;
  /** By the uuid of the feature whose description lists them. */
  spellLists: Record<string, SpellList>;
}

/**
 * Top-level system fields nothing here reads: bookkeeping, and a spell's or feat's text
 * fields (prerequisites, target, requirements, cost, ritual checks, heightening).
 */
const DROP_SYSTEM_KEYS = [
  'description',
  'publication',
  '_migration',
  'schema',
  'prerequisites',
  'target',
  'requirements',
  'cost',
  'ritual',
  'heightening',
];
/** Text rules only show in play (a Note's title and text, at any depth of a rule). */
const DISPLAY_RULE_KEYS = ['text', 'title'];

/**
 * Drop the game text, at any depth: every `description` (Paizo's item text, also inside
 * system.subitems), the text fields above, and the display text in rules.
 */
function stripText(value: unknown, systemLevel = false, inRule = false): unknown {
  if (Array.isArray(value)) return value.map(v => stripText(v, false, inRule));
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === 'description' || (inRule && DISPLAY_RULE_KEYS.includes(k))) continue;
    if (systemLevel && DROP_SYSTEM_KEYS.includes(k)) continue;
    out[k] = stripText(v, k === 'system', inRule || (systemLevel && k === 'rules'));
  }
  return out;
}

/** A document without what the builder and the mapping never read. */
export function stripDoc(doc: any): IndexDoc {
  const system = stripText(doc.system ?? {}, true);
  return JSON.parse(
    JSON.stringify({ _id: doc._id, name: doc.name, type: doc.type, system })
  ) as IndexDoc;
}

function collectLabelKeys(value: unknown, into: Set<string>): void {
  if (typeof value === 'string') {
    if (/^(PF2E|SF2E)\.[A-Za-z0-9_.-]+$/.test(value)) into.add(value);
  } else if (Array.isArray(value)) {
    for (const v of value) collectLabelKeys(v, into);
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectLabelKeys(v, into);
  }
}

function lookup(lang: Record<string, any>, key: string): string | undefined {
  let node: any = lang;
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object' || !(part in node)) return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

const RANK_WORDS: Record<string, string> = {
  cantrip: '0',
  '1st': '1',
  '2nd': '2',
  '3rd': '3',
  '4th': '4',
  '5th': '5',
  '6th': '6',
  '7th': '7',
  '8th': '8',
  '9th': '9',
  '10th': '10',
};

/**
 * The spell lists in a feature's description: a "<strong>… Spells</strong>" heading
 * followed by a list of "<rank>: @UUID[…spells.Item.<id>]" items. The first list with
 * ranks is the granted spells, a list of initial/advanced/greater the focus spells.
 */
export function parseSpellLists(
  description: string,
  slugOfSpellId: (id: string) => string | undefined
): SpellList | null {
  const sections = description.split(/<strong>([^<]*Spells?)<\/strong>/);
  let list: SpellList | null = null;
  for (let i = 1; i < sections.length; i += 2) {
    const heading = sections[i].trim();
    const body = (sections[i + 1] ?? '').split(/<strong>/)[0];
    const items = [
      ...body.matchAll(
        /(cantrip|\d+(?:st|nd|rd|th)|initial|advanced|greater):\s*@UUID\[Compendium\.sf2e\.spells\.Item\.([A-Za-z0-9]+)\]/g
      ),
    ];
    if (items.length === 0) continue;
    const ranks: Record<string, string[]> = {};
    const focus: Record<string, string> = {};
    for (const [, which, id] of items) {
      const slug = slugOfSpellId(id);
      if (!slug) continue;
      const rank = RANK_WORDS[which];
      if (rank !== undefined) (ranks[rank] ??= []).push(slug);
      else focus[which] = slug;
    }
    if (Object.keys(ranks).length > 0 && !list) {
      list = { heading, ranks };
    } else if (Object.keys(focus).length > 0 && list) {
      list.focusHeading = heading;
      list.focus = focus;
    }
  }
  return list;
}

function slugOf(doc: any): string {
  return (
    (doc.system?.slug as string) ||
    String(doc.name ?? '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  );
}

export function buildIndexData(options: {
  readPack: (name: string) => any[] | null;
  lang: Record<string, any>;
  system: Sf2eIndexData['system'];
  source: string;
}): Sf2eIndexData {
  const raw: Record<string, any[]> = {};
  for (const name of INDEX_PACKS) {
    const docs = options.readPack(name);
    if (docs) raw[name] = [...docs].sort((a, b) => (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
  }
  const spellSlugs = new Map<string, string>();
  for (const doc of raw.spells ?? []) spellSlugs.set(doc._id, slugOf(doc));

  const spellLists: Record<string, SpellList> = {};
  for (const doc of raw['class-features'] ?? []) {
    const list = parseSpellLists(doc.system?.description?.value ?? '', id => spellSlugs.get(id));
    if (list) spellLists[`Compendium.sf2e.class-features.Item.${doc._id}`] = list;
  }

  const packs: Record<string, IndexDoc[]> = {};
  const keys = new Set<string>();
  for (const [name, docs] of Object.entries(raw)) {
    packs[name] = docs.map(stripDoc);
    // Only the labels of a ChoiceSet's own options: what the mapping matches a pick against.
    for (const doc of packs[name]) {
      for (const rule of (doc.system.rules ?? []) as any[]) {
        if (rule?.key !== 'ChoiceSet' || !Array.isArray(rule.choices)) continue;
        for (const choice of rule.choices) collectLabelKeys(choice?.label, keys);
      }
    }
  }
  const labels: Record<string, string> = {};
  for (const key of [...keys].sort()) {
    const text = lookup(options.lang, key);
    if (text !== undefined) labels[key] = text;
  }
  return { format: 1, system: options.system, source: options.source, packs, labels, spellLists };
}

/** Deep-merge Foundry language files in load order (later files win). */
export function mergeLang(files: Record<string, any>[]): Record<string, any> {
  const merge = (into: Record<string, any>, from: Record<string, any>) => {
    for (const [k, v] of Object.entries(from)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        into[k] = merge(
          into[k] && typeof into[k] === 'object' ? into[k] : {},
          v as Record<string, any>
        );
      } else into[k] = v;
    }
    return into;
  };
  return files.reduce((acc, f) => merge(acc, f), {} as Record<string, any>);
}
