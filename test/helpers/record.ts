/** Synthetic Demiplane records for mapper tests: builder engines and sheet values. */
import type { DemiplaneEngine, DemiplaneRecord } from '../../src/demiplane/record.js';

let n = 0;
export const eid = (): string => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;

export function engine(
  name: string,
  args: Record<string, unknown> = {},
  id = eid()
): DemiplaneEngine {
  return { id: eid(), name, args, type: 'DemiplaneEngine', demiplaneEngineId: id };
}
export const tab = (kind: string, slug: string, args: Record<string, unknown> = {}, id?: string) =>
  engine(`tabula/${kind}/${slug}.eng`, { slug, ...args }, id);
export const value = (name: string, v: unknown): DemiplaneEngine => ({
  name,
  value: v,
  type: 'CustomDemiplaneEngine',
});
export const boost = (attr: string, sourceRow: string) =>
  engine('core/selection/attribute/boost.eng', { slug: attr, sourceRow });
export const skill = (slug: string, sourceRow: string, extra: Record<string, unknown> = {}) =>
  engine('core/selection/skill/increase/index.eng', { slug, name: slug, sourceRow, ...extra });

export function record(level: number, engines: DemiplaneEngine[]): DemiplaneRecord {
  return {
    uuid: '00000000-0000-4000-8000-000000000000',
    data: {
      engines: [value('character_name', 'Synthetic'), value('character_level', level), ...engines],
    },
  };
}
