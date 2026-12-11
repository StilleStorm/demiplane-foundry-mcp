/**
 * The Demiplane character record, as embedded in a shared sheet's page. Demiplane does
 * not document it; docs/demiplane-format.md describes what is known.
 *
 * The record stores builder choices as "engines": DemiplaneEngine entries name a rule
 * file (`tabula/<kind>/<slug>.eng` for content, `core/...` or `shared/...` for selections)
 * with its arguments; CustomDemiplaneEngine entries are sheet values by key (name, level,
 * equipped flags, credits...). Every engine has a per-character `demiplaneEngineId` that
 * other engines refer to (parentEngine, sourceRow prefixes, "<id>-is-equipped" keys).
 */

export interface DemiplaneEngine {
  id?: string;
  name: string;
  /** "DemiplaneEngine" (builder) or "CustomDemiplaneEngine" (sheet value). */
  type?: string;
  args?: Record<string, any> | null;
  value?: unknown;
  demiplaneEngineId?: string;
  saveType?: string;
  storeType?: string;
}

export interface DemiplaneRecord {
  id?: string;
  /** The id in sheet links. */
  uuid: string;
  name?: string | null;
  level?: number | null;
  avatar_url?: string | null;
  nexus?: { slug?: string } | null;
  formated_data?: { format?: Record<string, unknown> } | null;
  data: { engines: DemiplaneEngine[] };
  [key: string]: unknown;
}

export const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

export function isRecord(value: unknown): value is DemiplaneRecord {
  const v = value as DemiplaneRecord | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.uuid === 'string' &&
    Array.isArray(v.data?.engines)
  );
}

/** `tabula/feat/glad-hand-rm.eng` -> { kind: "feat", slug: "glad-hand-rm" }. */
export function tabula(name: string): { kind: string; slug: string } | null {
  const m = /^tabula\/([^/]+)\/(.+)\.eng$/.exec(name);
  return m ? { kind: m[1], slug: m[2] } : null;
}

/** Read access to a record's engines. */
export class RecordView {
  readonly engines: DemiplaneEngine[];
  /** Custom (sheet) values by key. */
  readonly custom = new Map<string, unknown>();
  /** Builder engines by their demiplaneEngineId (the first one; ABC-granted items share it). */
  readonly byEngineId = new Map<string, DemiplaneEngine>();

  constructor(readonly record: DemiplaneRecord) {
    this.engines = record.data.engines;
    for (const e of this.engines) {
      if (e.type === 'CustomDemiplaneEngine') this.custom.set(e.name, e.value);
      else if (e.demiplaneEngineId && !this.byEngineId.has(e.demiplaneEngineId)) {
        this.byEngineId.set(e.demiplaneEngineId, e);
      }
    }
  }

  /** The builder (non-custom) engines. */
  get builder(): DemiplaneEngine[] {
    return this.engines.filter(e => e.type !== 'CustomDemiplaneEngine');
  }

  /** Builder engines of one tabula kind. */
  ofKind(kind: string): { engine: DemiplaneEngine; slug: string }[] {
    const out: { engine: DemiplaneEngine; slug: string }[] = [];
    for (const engine of this.builder) {
      const t = tabula(engine.name);
      if (t?.kind === kind) out.push({ engine, slug: t.slug });
    }
    return out;
  }

  number(key: string): number | null {
    const raw = this.custom.get(key);
    const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
  }

  text(key: string): string | null {
    const raw = this.custom.get(key);
    return typeof raw === 'string' && raw.trim() !== '' ? raw : null;
  }
}
