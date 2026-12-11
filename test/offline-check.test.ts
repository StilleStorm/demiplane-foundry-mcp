import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadIndex } from '../src/sf2e/index-loader.js';
import { PF2E_CONFIG } from '../src/sf2e/config.js';
import { offlineCheck } from '../src/sf2e/offline-check.js';

const index = loadIndex({});
const soldier = () =>
  JSON.parse(readFileSync('src/vendor/bridge/fixtures/sf2e-plan-soldier.json', 'utf8'));

describe('offline build check', () => {
  it('has every CONFIG.PF2E list a ChoiceSet of the index takes options from', () => {
    const used = new Set<string>();
    for (const e of index.all) {
      for (const r of (e.doc.system.rules ?? []) as {
        key?: string;
        choices?: { config?: string };
      }[]) {
        if (r?.key === 'ChoiceSet' && typeof r.choices?.config === 'string')
          used.add(r.choices.config);
      }
    }
    expect([...used].sort()).toEqual(Object.keys(PF2E_CONFIG).sort());
  });

  it('finds a slug the compendium does not have', async () => {
    const plan = soldier();
    plan.feats[0].slug = 'no-such-feat-xyz';
    const check = await offlineCheck(index, plan);
    expect(check.ok).toBe(false);
    expect(check.problems.join('\n')).toContain('no-such-feat-xyz');
  });

  it('finds an empty feat slot', async () => {
    const plan = soldier();
    plan.feats = plan.feats.filter((f: { group: string }) => f.group !== 'class');
    const check = await offlineCheck(index, plan);
    expect(check.problems.some(p => p.includes('class feat slot'))).toBe(true);
  });

  it('archetype slots need the Free Archetype variant', async () => {
    const plan = soldier();
    plan.feats.push({ slug: 'quick-swap', group: 'archetype', level: 2 });
    expect((await offlineCheck(index, plan)).problems.join('\n')).toMatch(/archetype/i);
  });

  it('restores the globals and runs one check at a time', async () => {
    const g = globalThis as Record<string, unknown>;
    expect(g.game).toBeUndefined();
    const results = await Promise.all([
      offlineCheck(index, soldier()),
      offlineCheck(index, soldier()),
    ]);
    expect(results.map(r => r.ok)).toEqual([true, true]);
    expect(g.game).toBeUndefined();
    expect(g.CONFIG).toBeUndefined();
    expect(g.fromUuid).toBeUndefined();
  });
});
