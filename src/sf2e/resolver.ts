/**
 * Demiplane slug -> Foundry compendium slug.
 *
 * Demiplane names its content like the system does, with a few habits of its own: a
 * remaster suffix ("glad-hand-rm"), a Starfinder suffix ("android-sf", "quilted-armor-sf"),
 * a class suffix on class-specific copies ("cantrip-expansion-mystic", "healing-mystic").
 * The steps, first unique hit wins: the exact slug; the slug without -rm/-sf/-sf2e; without
 * -<class>; the sluggified display name; the name, ignoring case; a curated alias
 * (data/overlay/aliases.json). Several different slugs at one step is ambiguous: the reader
 * asks rather than guesses.
 */
import { readFileSync } from 'node:fs';
import { KIND_TYPES, sluggify } from '../vendor/bridge/sf2e-character-builder.js';
import type { IndexedDoc, Sf2eIndex } from './index-loader.js';
import { overlayFile } from './overlay.js';

export type ResolveKind =
  | 'ancestry'
  | 'heritage'
  | 'background'
  | 'class'
  | 'feat'
  | 'spell'
  | 'item'
  | 'class-feature'
  | 'deity';

export type Resolution =
  { slug: string; entry: IndexedDoc; step: string } | { ambiguous: string[] } | { none: true };

export function kindFilter(kind: ResolveKind): (e: IndexedDoc) => boolean {
  if (kind === 'class-feature') {
    return e => e.doc.type === 'feat' && e.doc.system.category === 'classfeature';
  }
  if (kind === 'deity') return e => e.doc.type === 'deity';
  const ok = KIND_TYPES[kind];
  return e => ok(e.doc.type);
}

type Aliases = Partial<Record<ResolveKind, Record<string, string>>>;
let aliases: Aliases | null = null;
function loadAliases(): Aliases {
  aliases ??= JSON.parse(readFileSync(overlayFile('aliases.json'), 'utf8')) as Aliases;
  return aliases;
}

const SUFFIXES = /-(rm|sf2e|sf)$/;

export class Resolver {
  private byName = new Map<string, IndexedDoc[]>();

  constructor(
    private index: Sf2eIndex,
    private classSlug: string | null = null
  ) {
    for (const e of index.all) {
      const key = e.doc.name.toLowerCase();
      const list = this.byName.get(key) ?? [];
      list.push(e);
      this.byName.set(key, list);
    }
  }

  setClass(classSlug: string | null): void {
    this.classSlug = classSlug;
  }

  private pick(entries: IndexedDoc[], step: string): Resolution | null {
    const slugs = [...new Set(entries.map(e => e.slug))];
    if (slugs.length === 1) return { slug: slugs[0], entry: entries[0], step };
    if (slugs.length > 1) return { ambiguous: slugs.sort() };
    return null;
  }

  resolve(kind: ResolveKind, demiplaneSlug: string, name?: string | null): Resolution {
    const fits = kindFilter(kind);
    const bySlug = (slug: string) => (this.index.bySlug.get(slug) ?? []).filter(fits);
    const candidates: [string, () => IndexedDoc[]][] = [
      ['exact', () => bySlug(demiplaneSlug)],
      [
        'suffix',
        () => (SUFFIXES.test(demiplaneSlug) ? bySlug(demiplaneSlug.replace(SUFFIXES, '')) : []),
      ],
      [
        'class suffix',
        () => {
          const cls = this.classSlug;
          const base = demiplaneSlug.replace(SUFFIXES, '');
          return cls && base.endsWith(`-${cls}`) ? bySlug(base.slice(0, -cls.length - 1)) : [];
        },
      ],
      ['name', () => (name ? bySlug(sluggify(name)) : [])],
      [
        'name, any case',
        () => (name ? (this.byName.get(name.toLowerCase()) ?? []).filter(fits) : []),
      ],
      [
        'alias',
        () => {
          const alias = loadAliases()[kind]?.[demiplaneSlug];
          return alias ? bySlug(alias) : [];
        },
      ],
    ];
    for (const [step, get] of candidates) {
      const hit = this.pick(get(), step);
      if (hit) return hit;
    }
    return { none: true };
  }
}
