// Vendored from StilleStorm/foundry-vtt-mcp@67bcda8656090a0218b1ccc1cadd64f00436ed34:packages/mcp-server/src/tools/sf2e/build-character.ts
// (the plan schema, verbatim). Do not edit: see VENDOR.json and
// scripts/check-bridge-sync.ts.
/* eslint-disable */
import { z } from 'zod';

/** Compendium slug, e.g. "pahtra", "mystic", "laser-pistol". */
const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be a compendium slug: lower case, digits and dashes');
/**
 * The flag a question stores its answer under, e.g. "specialization", "bonusFeat": the
 * characters the system's own flags are made of (any script's letters and digits, as its
 * sluggify keeps them), so a flag from a non-English item name is valid too.
 */
const flag = z
  .string()
  .regex(
    /^[-\p{Alphabetic}\p{Mark}\p{Decimal_Number}\p{Join_Control}]+$/u,
    'must be the flag of a question (letters, digits)'
  );
/** An answer: an item slug, a value from the question's list, or an object from that list. */
const answer = z.union([z.string().min(1), z.record(z.unknown())]);
const attribute = z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']);
/** Proficiency rank: 0 untrained, 1 trained, 2 expert, 3 master, 4 legendary. */
const rank = z.number().int().min(0).max(4);
/** A spell rank as a key: 0 (a prepared caster's cantrip slots) to 10. */
const spellRank = z.string().regex(/^([0-9]|10)$/, 'must be a spell rank 0-10');

const featGroup = z.enum(['ancestry', 'class', 'skill', 'general', 'archetype']);

/**
 * A Starfinder 2e build plan: the choices a player makes on the character sheet, as
 * compendium slugs. Any source can produce it (a character builder export, a script,
 * or written by hand); the Foundry module turns it into an actor with the system's own
 * items and rules, so all numbers are computed by Foundry.
 */
export const sf2eBuildPlanSchema = z
  .object({
    name: z.string().min(1),
    level: z.number().int().min(1).max(20),
    xp: z.number().int().min(0).nullable().optional(),
    heroPoints: z.number().int().min(0).max(3).nullable().optional(),
    hpCurrent: z.number().int().min(0).nullable().optional(),
    focusCurrent: z.number().int().min(0).max(3).nullable().optional(),
    credits: z.number().int().min(0).nullable().optional(),
    upb: z.number().int().min(0).nullable().optional(),
    ancestry: slug.nullable(),
    heritage: slug.nullable(),
    background: slug.nullable(),
    class: slug.nullable(),
    keyAttribute: attribute.nullable().optional(),
    choices: z.record(slug, z.record(flag, answer)).optional(),
    boosts: z
      .object({
        ancestry: z.array(attribute).default([]),
        background: z.array(attribute).default([]),
        levels: z
          .record(
            z.enum(['1', '5', '10', '15', '20'], {
              errorMap: () => ({ message: 'characters get boosts at levels 1, 5, 10, 15 and 20' }),
            }),
            z.array(attribute).max(4)
          )
          .default({}),
        alternateAncestry: z.boolean().optional(),
        flaws: z.array(attribute).optional(),
      })
      .strict()
      .default({}),
    skillSteps: z
      .record(z.string().regex(/^[a-z][a-z-]*$/, 'must be a skill key'), rank)
      .default({}),
    loreSteps: z.record(z.string().min(1), rank).default({}),
    feats: z
      .array(
        z
          .object({
            slug,
            group: featGroup.nullable().default(null),
            level: z.number().int().min(1).max(20).nullable().default(null),
          })
          .strict()
      )
      .default([]),
    /** Feat slots the player has not chosen a feat for yet; the build leaves them empty. */
    openSlots: z
      .array(z.object({ group: featGroup, level: z.number().int().min(1).max(20) }).strict())
      .optional(),
    spellcasting: z
      .record(
        slug,
        z
          .object({
            name: z.string().min(1),
            tradition: z.enum(['arcane', 'divine', 'occult', 'primal']),
            type: z.enum(['prepared', 'spontaneous', 'innate', 'focus']),
            attribute,
            slots: z.record(spellRank, z.number().int().min(0)).optional(),
            proficiency: z.number().int().min(1).max(4).optional(),
            prepared: z.record(spellRank, z.array(slug)).optional(),
          })
          .strict()
      )
      .default({}),
    spells: z
      .array(
        z
          .object({
            slug,
            rank: z.number().int().min(0).max(10),
            entry: slug,
            signature: z.boolean().optional(),
          })
          .strict()
      )
      .default([]),
    items: z
      .array(
        z
          .object({
            slug,
            quantity: z.number().int().min(1).default(1),
            equipped: z.boolean().default(false),
            held: z.enum(['primary', 'both']).nullable().default(null),
            grade: z
              .enum([
                'commercial',
                'tactical',
                'advanced',
                'superior',
                'elite',
                'ultimate',
                'paragon',
              ])
              .nullable()
              .default(null),
            upgrades: z.array(slug).optional(),
          })
          .strict()
      )
      .default([]),
    customItems: z
      .array(
        z
          .object({
            name: z.string().min(1),
            type: z.enum(['equipment', 'consumable', 'treasure']).default('equipment'),
            description: z.string().optional(),
            quantity: z.number().int().min(1).default(1),
          })
          .strict()
      )
      .max(100)
      .optional(),
  })
  .strict();
