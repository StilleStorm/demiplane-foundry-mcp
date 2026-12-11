# Demiplane's Starfinder 2e sheet format (as read)

Demiplane does not document this format. What follows is what four level 4 sheets
(envoy, mystic, operative, soldier, captured December 2026) hold, and how the reader uses
it. `test/format.test.ts` fails when a record has an engine or a row shape not listed
here; `test/fixtures/records/` holds the anonymised records.

## The page

A shared sheet (`https://app.demiplane.com/nexus/starfinder2e/character-sheet/<uuid>`)
is a Next.js page. Its data is in the React flight stream: script tags
`self.__next_f.push([1,"<chunk>"])`, whose string chunks, concatenated, are rows
`<id>:<json>`. The character record is the JSON object with `"uuid":"<sheet id>"` and
`data.engines` (`src/demiplane/flight.ts`). A private or removed sheet has no such object.

The record's own fields: `uuid`, `name`, `level`, `avatar_url`, `nexus.slug`
(`starfinder2e`), `formated_data`, `data.engines`, and account fields the reader never
uses (user ids, timestamps, links).

## Engines

`data.engines` is a list of two kinds:

- **DemiplaneEngine** (`type: "DemiplaneEngine"`): a builder pick. `name` is the engine
  (`tabula/<kind>/<slug>.eng` for content, `core/...` or `shared/...` for selections),
  `args` its arguments, `demiplaneEngineId` the id other engines point to
  (`args.parentEngine`, `args.parentItemID`, or the prefix of a `sourceRow`).
- **CustomDemiplaneEngine**: a sheet value; `name` is the key, `value` the value.

`<U>` below stands for a uuid, `N` for a number.

### Content (`tabula/<kind>/<slug>.eng`)

Slugs are Demiplane's: mostly the compendium slug, sometimes with `-rm` (remastered),
`-sf2e`, `-sf`, a class suffix, or a name-only match (`src/sf2e/resolver.ts`).

| kind                              | `args.sourceRow`                                                                                                    | reading                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `ancestry`, `background`, `class` | none                                                                                                                | the ABC item                                                                                             |
| `heritage`                        | `ancestry-heritage`                                                                                                 | the heritage                                                                                             |
| `class-feature`                   | the asking feature's slug (`connection`, `leadership-style`, `operatives-specialization`, `soldier-fighting-style`) | answers that feature's ChoiceSet (the one whose options hold this feature)                               |
| `feat`                            | `ancestry-feats`, `ancestry-feat-level-N(-rm)`                                                                      | ancestry slot                                                                                            |
| `feat`                            | `class-feat-level-N(-rm)`, `<class>-feats-level-N`                                                                  | class slot                                                                                               |
| `feat`                            | `skill-feat-level-N(-rm)`, `specialized-skill-set-level-N`                                                          | skill slot                                                                                               |
| `feat`                            | `general-feat-level-N(-rm)`                                                                                         | general slot                                                                                             |
| `feat`                            | `archetype-feat-level-N(-rm)`                                                                                       | archetype slot (Free Archetype variant)                                                                  |
| `feat`                            | `ancestry-paragon-feat-level-N`                                                                                     | bonus feat of level N (the Ancestry Paragon variant, sheet value `preferences--enable-ancestry-paragon`) |
| `feat`                            | `manual-sheet-drawer`                                                                                               | bonus feat added by hand                                                                                 |
| `feat`                            | `<U>_select-feat-<...>`                                                                                             | picked by the item of engine `<U>` (Sniper, Ancestral Paragon): answers its ChoiceSet; a bonus feat      |
| `feat`                            | `<classU>_..._<feature>-<U>_select-feat-<...>-level-N-<U>`                                                          | picked by a class feature (Adaptive Talent); a bonus feat of level N                                     |
| `spell`                           | `builder-spell-section--<feature>--<rank>` (`args.parentSpellFeature`, `args.selectionRank`)                        | a repertoire spell of that spellcasting                                                                  |
| `spell`                           | `<U>_select-spell-<...>` with `args.sourceType: "select-spell"`                                                     | a spell a feat picked (Cantrip Expansion)                                                                |
| `item`                            | `manual-sheet-drawer` or none                                                                                       | one copy of an item; quantity in the sheet value `<U>--quantity`                                         |
| `item`                            | with `args.metaItemType: "item-grade"`, slug `(weapon\|armor\|shield)-improvement-<grade>`                          | the grade of item `args.parentItemID`                                                                    |
| `item`                            | with `args.metaItemType: "item-rune"`                                                                               | an upgrade installed in item `args.parentItemID`                                                         |
| `item`                            | with `args.sourceData` (`category: "ancestry"`)                                                                     | an item the ancestry grants on Demiplane (the android's Basic Environmental Protection)                  |

Items with `args.id: null` and only a slug also occur (left over after an item was
removed or a kit unpacked): an item is kept as carried, a grade without an item is dropped
with a warning.

### Selections

| engine                                            | `args`                                                                                                        | reading                                                                                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `core/character.eng`                              |                                                                                                               | the character itself; nothing to read                                                                                                    |
| `core/selection/attribute/boost.eng`              | `slug` (attribute name), `sourceRow`: `ancestry-boosts`, `background-boosts`, `attribute-boosts-level-N(-rm)` | a free boost; fixed boosts are not stored                                                                                                |
| `core/selection/skill/increase/index.eng`         | `slug`, `name`, `sourceRow`: `skill-increase-level-N(-rm)`                                                    | a skill increase (+1 rank)                                                                                                               |
| same                                              | `sourceRow`: `skill-training-<class>`                                                                         | a class's free skill training                                                                                                            |
| same                                              | `sourceRow`: `<U>_..._select-skill-<...>`                                                                     | a skill trained by the item of engine `<U>` (a background, a feature; the envoy's class skill, which also answers the class's ChoiceSet) |
| same                                              | `args.newLore: true`, `name: "<Name>-lore"`                                                                   | a Lore the player named                                                                                                                  |
| `shared/selection/generic-choice/index.eng`       | `choiceID`, `slug: "<choiceID or parent slug>-<value>"`, `name`, `parentEngine`                               | a value picked inside a feat (Predatory: claw; Terrain Stalker: rubble): answers the feat's ChoiceSet by value or label                  |
| `core/selection/skill/custom-selection/index.eng` | `skill`, `parentEngine`                                                                                       | a skill picked inside an item (not seen in the captures; read the same way)                                                              |

### Skill ranks

Demiplane stores picks, not ranks. A skill's final rank (`plan.skillSteps`, what the
builder stores on the actor) is

    rank = (trained by any fixed source or a training engine ? 1 : 0) + increases

where a fixed source is an ABC item's `trainedSkills` or an `ActiveEffectLike` rule that
upgrades `system.skills.<skill>.rank` on any item the plan grants (a heritage, a class
feature, a feat; an answer such as `{item|flags.system.rulesSelections.skill}` resolved
through the plan's choices). A skill trained only by a fixed source is left out: the
build trains it anyway. An increase on a skill nothing trains only trains it.

Additional Lore (and feats that grant it for a named Lore, `data/overlay/lore-feats.json`)
is trained, expert at 3, master at 7 and legendary at 15.

## Sheet values the reader uses

| key                                                                                | use                                                    |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `character_name`, `character_level`, `exp`                                         | name, level, XP                                        |
| `character_hero-points`, `character_hit-points_current`, `character_focus_current` | current values                                         |
| `character_currency_credits`, `character_currency_upb`                             | credits, UPBs (copper/silver/gold/platinum: a warning) |
| `ancestry-boost-option`                                                            | `two-boosts`: alternate ancestry boosts                |
| `<U>-is-equipped`, `<ancestryU>_<slug>-<U>-is-equipped`                            | worn or equipped                                       |
| `character_hand_{primary,offhand,both}_equipped-id`                                | the engine held in each hand                           |
| `<U>--quantity`                                                                    | quantity of an item copy                               |
| `character_spell-feature_<feature>_spell-slots_rank-N_current`                     | slots left; a check of the slot table                  |
| `character_other-items-freetext`                                                   | homebrew items, one per line                           |
| `character_avatar` (and the record's `avatar_url`)                                 | the portrait link                                      |

Reported as not in the plan (counted, never copied): renamed items
(`<U>-override-name`), manual armor and weapon overrides, attack proficiency overrides,
upgrade slot overrides, renamed background Lores, the typed language list, magazine
state. Everything else (notes, appearance, layout) is counted as "not read".

## What Demiplane does not store

The reader asks instead of guessing (`openQuestions`, ids are plan paths):

- the key attribute of a class that offers a choice (`keyAttribute`);
- a chosen ancestry flaw (`boosts.flaws`);
- missing boost levels (`boosts.levels.N`);
- more picks than a set allows (`boosts.ancestry`, `boosts.background`, `boosts.levels.N`
  with `choose`; two feats in one slot, `feats.<group>.<level>`; two answers to one item
  question, `choices.<item>.<flag>`; two ABC entries of a kind, `ancestry` etc.). The
  envoy's sheet, switched to alternate ancestry boosts, still holds a third ancestry boost;
- feats for empty slots (`feats.<group>.<level>`, optional: the slot goes to
  `plan.openSlots` and stays open for the player);
- questions only Foundry's items ask (`choices.<item>.<flag>`, from the bridge's own
  check), e.g. Sniper's bonus feat;
- signature spells (`spells.signature.<rank>`, optional);
- what a prepared caster prepares (`spellcasting.prepared.prepared.<rank>`);
- an ambiguous slug (`resolve.<kind>.<slug>`).

Spellcasting entries are not stored either: they come from the class's caster profile
(`src/sf2e/profiles/casters.ts`), the tradition from the build (a mystic connection's
flag), connection and epiphany spells from the feature's text (the index's spell lists).
