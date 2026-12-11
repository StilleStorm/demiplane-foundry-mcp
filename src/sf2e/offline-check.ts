/**
 * Runs the bridge's own plan check (the vendored builder's prepare(), what a dry run of
 * sf2e-build-character does) offline: over the index instead of a Foundry world. The
 * builder reads Foundry globals; a small stand-in provides just those:
 *
 * - game.packs: the index's packs, with getIndex() returning slug and tags;
 * - fromUuid: the index's documents (a copy each time, as toObject() gives);
 * - CONFIG.PF2E: the option lists ChoiceSets use (skills, damage types, ranks; config.ts);
 * - game.pf2e.settings.variants.fa: the Free Archetype variant (off unless asked);
 * - game.system.id: "sf2e".
 *
 * The globals are set only while a check runs, one check at a time.
 */
import {
  Sf2eCharacterBuilder,
  type Sf2eBuildPlan,
} from '../vendor/bridge/sf2e-character-builder.js';
import type { Sf2eIndex } from './index-loader.js';
import { PF2E_CONFIG } from './config.js';

export interface OfflineCheck {
  ok: boolean;
  problems: string[];
  needsManualChoice: {
    item: string;
    slug: string;
    flag: string;
    options?: string[];
    filter?: string;
    reason?: string;
  }[];
  notes: string[];
}

function fakeGame(index: Sf2eIndex, freeArchetype: boolean): Record<string, unknown> {
  const packs = Object.entries(index.data.packs).map(([name, docs]) => ({
    documentName: 'Item',
    collection: `sf2e.${name}`,
    metadata: { system: 'sf2e', packageName: 'sf2e', name },
    getIndex: () =>
      Promise.resolve(
        docs.map(d => ({
          _id: d._id,
          uuid: `Compendium.sf2e.${name}.Item.${d._id}`,
          name: d.name,
          type: d.type,
          system: {
            slug: d.system.slug ?? null,
            traits: { otherTags: d.system.traits?.otherTags ?? [] },
          },
        }))
      ),
  }));
  // Foundry's order of the system's packs.
  const order = index.all.map(e => e.pack).filter((p, i, a) => a.indexOf(p) === i);
  packs.sort((a, b) => order.indexOf(a.metadata.name) - order.indexOf(b.metadata.name));
  return {
    system: { id: 'sf2e' },
    packs,
    pf2e: { settings: { variants: { fa: freeArchetype } } },
  };
}

let queue: Promise<unknown> = Promise.resolve();

export function offlineCheck(
  index: Sf2eIndex,
  plan: Sf2eBuildPlan,
  options: { freeArchetype?: boolean } = {}
): Promise<OfflineCheck> {
  const run = async (): Promise<OfflineCheck> => {
    const g = globalThis as any;
    const saved = { game: g.game, CONFIG: g.CONFIG, fromUuid: g.fromUuid };
    g.game = fakeGame(index, options.freeArchetype ?? false);
    g.CONFIG = { PF2E: structuredClone(PF2E_CONFIG) };
    g.fromUuid = (uuid: string) => {
      const entry = index.byUuid.get(uuid);
      return Promise.resolve(entry ? { toObject: () => structuredClone(entry.doc) } : null);
    };
    try {
      const report = await new Sf2eCharacterBuilder(structuredClone(plan), {
        dryRun: true,
      }).prepare();
      return {
        ok: report.ok,
        problems: report.problems,
        needsManualChoice: report.needsManualChoice,
        notes: report.notes,
      };
    } finally {
      g.game = saved.game;
      g.CONFIG = saved.CONFIG;
      g.fromUuid = saved.fromUuid;
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
