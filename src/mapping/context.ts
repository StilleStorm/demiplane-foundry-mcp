/**
 * What the mappers share: the record, the index, the plan being built and the report.
 *
 * The report separates what the caller has to know:
 * - openQuestions: what the record does not say and the plan needs (or, optional, could
 *   use). Each id is the plan path the answer goes to; the caller passes answers back by id.
 * - assumptions: what the reader derived rather than read (slot tables, connection spells).
 * - unmapped: Demiplane content with no compendium match (dropped from the plan).
 * - warnings: what the plan cannot carry or what looked inconsistent.
 */
import type { DemiplaneEngine, RecordView } from '../demiplane/record.js';
import type { IndexedDoc, Sf2eIndex } from '../sf2e/index-loader.js';
import { Resolver, type ResolveKind } from '../sf2e/resolver.js';

export interface OpenQuestion {
  /** The plan path the answer goes to, e.g. "choices.sniper.bonusFeat", "feats.class.1". */
  id: string;
  question: string;
  options?: string[];
  /** The answer is a list of this many of the options. */
  choose?: number;
  /** When the options are too many to list: what an answer must be. */
  filter?: string;
  /** Not needed to build; the plan is complete without it. */
  optional?: boolean;
}

export interface Unmapped {
  /** Where it was on the sheet: "feat", "item", "spell"... */
  kind: string;
  demiplane: string;
  reason: string;
}

export class Report {
  openQuestions: OpenQuestion[] = [];
  assumptions: string[] = [];
  unmapped: Unmapped[] = [];
  warnings: string[] = [];
}

export interface PlanFeat {
  slug: string;
  group: 'ancestry' | 'class' | 'skill' | 'general' | 'archetype' | null;
  level: number | null;
}

export interface PlanItem {
  slug: string;
  quantity: number;
  equipped: boolean;
  held: 'primary' | 'both' | null;
  grade: string | null;
  upgrades?: string[];
}

export interface PlanDraft {
  name: string;
  level: number;
  xp: number | null;
  heroPoints: number | null;
  hpCurrent: number | null;
  focusCurrent: number | null;
  credits: number | null;
  upb: number | null;
  ancestry: string | null;
  heritage: string | null;
  background: string | null;
  class: string | null;
  keyAttribute?: string | null;
  choices: Record<string, Record<string, unknown>>;
  boosts: {
    ancestry: string[];
    background: string[];
    levels: Record<string, string[]>;
    alternateAncestry?: boolean;
    flaws?: string[];
  };
  skillSteps: Record<string, number>;
  loreSteps: Record<string, number>;
  feats: PlanFeat[];
  /** Feat slots the player has not chosen yet (the build leaves them empty). */
  openSlots?: { group: NonNullable<PlanFeat['group']>; level: number }[];
  spellcasting: Record<string, Record<string, unknown>>;
  spells: { slug: string; rank: number; entry: string; signature?: boolean }[];
  items: PlanItem[];
  customItems?: { name: string; type: 'equipment'; quantity?: number }[];
}

/** A builder engine resolved to a compendium entry. */
export interface ResolvedEngine {
  engine: DemiplaneEngine;
  kind: string;
  demiplaneSlug: string;
  entry: IndexedDoc;
}

export class MapContext {
  readonly report = new Report();
  readonly resolver: Resolver;
  /** demiplaneEngineId -> the compendium entry it resolved to. */
  readonly resolved = new Map<string, ResolvedEngine>();
  classEngineId: string | null = null;
  classEntry: IndexedDoc | null = null;
  freeArchetype = false;
  /** Question ids the mapping looked up an answer for (answered or asked). */
  readonly consulted = new Set<string>();
  /** Item questions the sheet answers more than once: id -> the item and the values. */
  readonly choiceConflicts = new Map<string, { item: string; values: Set<string> }>();

  constructor(
    readonly view: RecordView,
    readonly index: Sf2eIndex,
    readonly plan: PlanDraft,
    readonly answers: Record<string, unknown>
  ) {
    this.resolver = new Resolver(index);
  }

  /** An answer the caller gave for a question id, or undefined. */
  answer(id: string): unknown {
    this.consulted.add(id);
    return Object.prototype.hasOwnProperty.call(this.answers, id) ? this.answers[id] : undefined;
  }

  ask(question: OpenQuestion): void {
    if (!this.report.openQuestions.some(q => q.id === question.id)) {
      this.report.openQuestions.push(question);
    }
  }

  /**
   * Resolve a Demiplane slug of a kind. Ambiguous: a question (id resolve.<kind>.<slug>)
   * unless answered; nothing: unmapped. Returns the entry or null.
   */
  resolve(kind: ResolveKind, demiplaneSlug: string, name?: string | null): IndexedDoc | null {
    const result = this.resolver.resolve(kind, demiplaneSlug, name);
    if ('slug' in result) return result.entry;
    if ('ambiguous' in result) {
      const id = `resolve.${kind}.${demiplaneSlug}`;
      const given = this.answer(id);
      if (typeof given === 'string' && result.ambiguous.includes(given)) {
        return this.index.find(given).find(e => e.slug === given) ?? null;
      }
      this.ask({
        id,
        question: `Demiplane's ${kind} "${demiplaneSlug}" matches more than one compendium ${kind}: which one?`,
        options: result.ambiguous,
      });
      return null;
    }
    this.report.unmapped.push({
      kind,
      demiplane: demiplaneSlug,
      reason: `no ${kind} in ${this.index.version} matches it`,
    });
    return null;
  }

  /** Remember a builder engine's resolution, by its engine id. */
  remember(engine: DemiplaneEngine, kind: string, demiplaneSlug: string, entry: IndexedDoc): void {
    if (engine.demiplaneEngineId && !this.resolved.has(engine.demiplaneEngineId)) {
      this.resolved.set(engine.demiplaneEngineId, { engine, kind, demiplaneSlug, entry });
    }
  }
}
