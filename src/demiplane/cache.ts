/**
 * Records this server has fetched, kept in memory (never on disk) so that answering a
 * sheet's questions does not fetch it again: by sheet id, for an hour, at most 20.
 */
import type { DemiplaneRecord } from './record.js';

export class RecordCache {
  private readonly records = new Map<string, { record: DemiplaneRecord; at: number }>();

  constructor(
    readonly ttlMs = 60 * 60 * 1000,
    readonly max = 20,
    private readonly now: () => number = Date.now
  ) {}

  get(characterId: string): DemiplaneRecord | null {
    const hit = this.records.get(characterId);
    if (!hit) return null;
    if (this.now() - hit.at > this.ttlMs) {
      this.records.delete(characterId);
      return null;
    }
    return hit.record;
  }

  set(characterId: string, record: DemiplaneRecord): void {
    this.records.delete(characterId);
    this.records.set(characterId, { record, at: this.now() });
    while (this.records.size > this.max) {
      this.records.delete(this.records.keys().next().value as string);
    }
  }
}
