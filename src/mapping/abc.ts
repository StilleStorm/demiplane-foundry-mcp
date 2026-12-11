/** Ancestry, heritage, background and class (tabula/<kind>/<slug>.eng). */
import type { MapContext } from './context.js';

const KINDS = ['class', 'ancestry', 'heritage', 'background'] as const;

export function mapAbc(ctx: MapContext): void {
  // Class first: other slugs may carry its suffix ("healing-mystic").
  for (const kind of KINDS) {
    const found = ctx.view.ofKind(kind);
    if (found.length === 0) {
      ctx.ask({
        id: kind,
        question: `The sheet has no ${kind}. Which ${kind} (compendium slug)?`,
        filter: `a ${kind} slug`,
      });
      const given = ctx.answer(kind);
      if (typeof given === 'string') ctx.plan[kind] = given;
      continue;
    }
    let pick = found[0];
    if (found.length > 1) {
      // More than one: ask which (by Demiplane slug), never take the first.
      const given = ctx.answer(kind);
      const chosen = found.find(f => f.slug === given);
      if (!chosen) {
        ctx.ask({
          id: kind,
          question: `The sheet has ${found.length} ${kind} entries (${found.map(f => f.slug).join(', ')}): which is the character's?`,
          options: found.map(f => f.slug),
        });
        continue;
      }
      pick = chosen;
    }
    const { engine, slug } = pick;
    const entry = ctx.resolve(kind, slug, engine.args?.name as string | undefined);
    if (!entry) continue;
    ctx.plan[kind] = entry.slug;
    ctx.remember(engine, kind, slug, entry);
    if (kind === 'class') {
      ctx.classEngineId = engine.demiplaneEngineId ?? null;
      ctx.classEntry = entry;
      ctx.resolver.setClass(entry.slug);
    }
  }
}
