/**
 * Equipment. Every tabula/item engine is one copy (its quantity in the sheet value
 * "<engine id>--quantity"); a grade is a separate engine (metaItemType item-grade, slug
 * "(weapon|armor)-improvement-<grade>", parentItemID = the item's engine id), and so is
 * an installed upgrade (metaItemType item-rune). The sheet values "<engine id>-is-equipped"
 * and character_hand_{primary,offhand,both}_equipped-id say what is worn and held. An
 * item an ancestry grants on Demiplane (args.sourceData) has a composite equipped key.
 *
 * Equipped and held follow the system's usage (the vendored usageOf): a held item is
 * equipped only in hands; the system has no off hand, so the off hand is one hand.
 */
import { usageOf } from '../vendor/bridge/sf2e-character-builder.js';
import type { DemiplaneEngine } from '../demiplane/record.js';
import { UUID } from '../demiplane/record.js';
import type { IndexedDoc } from '../sf2e/index-loader.js';
import type { MapContext, PlanItem } from './context.js';

const GRADES = ['commercial', 'tactical', 'advanced', 'superior', 'elite', 'ultimate', 'paragon'];

interface Copy {
  engine: DemiplaneEngine;
  entry: IndexedDoc;
  item: PlanItem;
}

export function mapItems(ctx: MapContext): void {
  const { plan, report, view } = ctx;
  const hands = new Map<string, 'primary' | 'offhand' | 'both'>();
  for (const hand of ['primary', 'offhand', 'both'] as const) {
    for (const key of [
      `character_hand_${hand}_equipped-id`,
      `character_hand_${hand}_equipped_id`,
    ]) {
      const id = view.text(key);
      if (id && id !== 'na') hands.set(id, hand);
    }
  }

  const copies = new Map<string, Copy>();
  const metas: DemiplaneEngine[] = [];
  const order: Copy[] = [];
  for (const { engine, slug } of view.ofKind('item')) {
    const args = engine.args ?? {};
    if (args.metaItemType) {
      metas.push(engine);
      continue;
    }
    if (/^(weapon|armor|shield)-improvement-[a-z]+$/.test(slug)) {
      // A grade left on the sheet without its item (seen after an item was removed).
      report.warnings.push(`A grade (${slug}) on the sheet belongs to no item; left out`);
      continue;
    }
    const entry = ctx.resolve('item', slug, (args.name as string) || null);
    if (!entry) continue;
    const granted = args.sourceData as { category?: string; name?: string } | undefined;
    if (granted?.category && skipGranted(ctx, entry, granted)) continue;

    const id = engine.demiplaneEngineId ?? '';
    const quantity = view.number(`${id}--quantity`) ?? 1;
    const equippedKey = granted
      ? [...view.custom.keys()].find(k =>
          new RegExp(`^${id}_${slug}-${UUID.source}-is-equipped$`).test(k)
        )
      : `${id}-is-equipped`;
    const equipped =
      (equippedKey ? view.number(equippedKey) : null) === 1 ||
      (granted && args.startsEquipped === true);
    const copy: Copy = {
      engine,
      entry,
      item: {
        slug: entry.slug,
        quantity: Math.max(1, Math.trunc(quantity)),
        equipped: false,
        held: null,
        grade: null,
      },
    };
    applyEquipped(ctx, copy, !!equipped, granted ? undefined : hands.get(id));
    if (granted) copies.set(`${id}:${slug}`, copy);
    else copies.set(id, copy);
    order.push(copy);
  }

  for (const engine of metas) {
    const args = engine.args ?? {};
    const slug = String(args.slug ?? '');
    const parent = copies.get(String(args.parentItemID ?? args.parentEngine ?? ''));
    if (args.metaItemType === 'item-grade') {
      const m = /^(weapon|armor|shield)-improvement-([a-z]+)$/.exec(slug);
      if (!m || !GRADES.includes(m[2])) {
        report.unmapped.push({ kind: 'grade', demiplane: slug, reason: 'not a known item grade' });
      } else if (!parent) {
        report.warnings.push(`A ${m[2]} grade (${slug}) belongs to no item on the sheet; left out`);
      } else if (!('grade' in parent.entry.doc.system)) {
        report.warnings.push(
          `${parent.entry.doc.name} has no grade in the system; ${m[2]} is left out`
        );
      } else parent.item.grade = m[2]!;
      continue;
    }
    if (args.metaItemType === 'item-rune') {
      const entry = ctx.resolve('item', slug, (args.name as string) || null);
      if (!entry) continue;
      if (!parent) {
        report.warnings.push(
          `${entry.doc.name} is installed in an item that is not on the sheet; carried instead`
        );
        order.push({ engine, entry, item: loose(entry) });
        continue;
      }
      if (usageOf(entry.doc).kind !== 'install') {
        report.warnings.push(`${entry.doc.name} is not an upgrade in the system; carried instead`);
        order.push({ engine, entry, item: loose(entry) });
        continue;
      }
      (parent.item.upgrades ??= []).push(entry.slug);
      continue;
    }
    report.unmapped.push({
      kind: 'item',
      demiplane: `${slug} (${String(args.metaItemType)})`,
      reason: 'unknown item kind',
    });
  }

  // Separate copies of the same carried item make one stack.
  for (const { item } of order) {
    const same = plan.items.find(
      m =>
        m.slug === item.slug &&
        !m.equipped &&
        !item.equipped &&
        m.held === null &&
        item.held === null &&
        m.grade === item.grade &&
        !m.upgrades?.length &&
        !item.upgrades?.length
    );
    if (same) same.quantity += item.quantity;
    else plan.items.push(item);
  }
}

function loose(entry: IndexedDoc): PlanItem {
  return { slug: entry.slug, quantity: 1, equipped: false, held: null, grade: null };
}

/**
 * An item Demiplane's ancestry (heritage...) adds by itself: skipped when the Foundry item
 * grants it too, else kept as an item.
 */
function skipGranted(
  ctx: MapContext,
  entry: IndexedDoc,
  granted: { category?: string; name?: string }
): boolean {
  const kind = granted.category as 'ancestry' | 'heritage' | 'background' | 'class';
  const owner = ctx.plan[kind] ? ctx.index.first(ctx.plan[kind], t => t === kind) : undefined;
  const grants = new Set<string>();
  for (const g of Object.values<any>(owner?.doc.system.items ?? {}))
    if (g?.uuid) grants.add(g.uuid);
  for (const r of (owner?.doc.system.rules ?? []) as any[]) {
    if (r?.key === 'GrantItem' && typeof r.uuid === 'string') grants.add(r.uuid);
  }
  if (grants.has(entry.uuid)) {
    ctx.report.assumptions.push(
      `${entry.doc.name}: granted by ${owner!.doc.name} in Foundry too; not listed`
    );
    return true;
  }
  ctx.report.assumptions.push(
    `${entry.doc.name}: Demiplane's ${granted.name ?? kind} grants it, the Foundry ${kind} does not; listed as an item`
  );
  return false;
}

function applyEquipped(
  ctx: MapContext,
  copy: Copy,
  equipped: boolean,
  hand: 'primary' | 'offhand' | 'both' | undefined
): void {
  const { item, entry } = copy;
  const usage = usageOf(entry.doc);
  const name = entry.doc.name;
  switch (usage.kind) {
    case 'held':
      if (hand) {
        item.held = usage.hands === 2 || hand === 'both' ? 'both' : 'primary';
        item.equipped = true;
        if (usage.hands !== 2 && hand === 'offhand') {
          ctx.report.warnings.push(
            `${name} is held in the off hand on the sheet; the plan can only say primary (held in one hand)`
          );
        }
        if (usage.hands === 2 && hand !== 'both') {
          ctx.report.warnings.push(
            `${name} needs two hands; the sheet holds it in one, the plan in both`
          );
        }
      } else if (equipped) {
        ctx.report.assumptions.push(`${name}: equipped on the sheet but in no hand, so carried`);
      }
      break;
    case 'slot':
    case 'implanted':
      item.equipped = equipped;
      if (hand) ctx.report.warnings.push(`${name} is held on the sheet but is worn in Foundry`);
      break;
    case 'install':
      if (equipped || hand) {
        ctx.report.assumptions.push(
          `${name} is an upgrade the sheet does not install in an item; carried, not installed`
        );
      }
      break;
    default:
      if (hand)
        ctx.report.warnings.push(`${name} is held on the sheet; the system only carries it`);
  }
}
