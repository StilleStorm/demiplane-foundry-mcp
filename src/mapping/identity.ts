/** Name, level and the sheet's current values. */
import type { MapContext } from './context.js';

export function mapIdentity(ctx: MapContext): void {
  const { view, plan, report } = ctx;
  const record = view.record;
  const recordName = record.name?.trim() ? record.name.trim() : null;
  plan.name = view.text('character_name') ?? recordName ?? 'Imported Character';
  const level = view.number('character_level') ?? record.level ?? null;
  if (level === null || !Number.isInteger(level) || level < 1 || level > 20) {
    report.warnings.push(`The sheet's level (${String(level)}) is not 1-20; level 1 is used`);
    plan.level = 1;
  } else plan.level = level;

  const count = (key: string, field: 'xp' | 'hpCurrent' | 'credits' | 'upb', max?: number) => {
    const n = view.number(key);
    if (n === null) return;
    if (!Number.isInteger(n) || n < 0 || (max !== undefined && n > max)) {
      report.warnings.push(`${key} = ${n} is not a valid ${field}; left out`);
      return;
    }
    plan[field] = n;
  };
  count('exp', 'xp');
  count('character_hit-points_current', 'hpCurrent');
  count('character_currency_credits', 'credits');
  count('character_currency_upb', 'upb');
  for (const [key, field] of [
    ['character_hero-points', 'heroPoints'],
    ['character_focus_current', 'focusCurrent'],
  ] as const) {
    const n = view.number(key);
    if (n === null) continue;
    if (!Number.isInteger(n) || n < 0 || n > 3) {
      report.warnings.push(`${key} = ${n} is outside 0-3; left out`);
    } else plan[field] = n;
  }
  const coins = ['copper', 'silver', 'gold', 'platinum']
    .map(c => [c, view.number(`character_currency_${c}`) ?? 0] as const)
    .filter(([, n]) => n > 0);
  if (coins.length > 0) {
    report.warnings.push(
      `The sheet has ${coins.map(([c, n]) => `${n} ${c}`).join(', ')}: Starfinder characters ` +
        'carry credits and UPBs only, so these are not in the plan'
    );
  }
}
