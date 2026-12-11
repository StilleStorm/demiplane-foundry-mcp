# demiplane-foundry-mcp

An MCP server that reads a Starfinder Second Edition character from a **publicly
shared** Demiplane sheet link and turns it into a build plan for the
`sf2e-build-character` tool of [foundry-vtt-mcp](https://github.com/adambdooley/foundry-vtt-mcp)
(the Foundry VTT bridge).

> **The bridge tool is not merged yet.** `sf2e-build-character` is in the open pull
> request [adambdooley/foundry-vtt-mcp#141](https://github.com/adambdooley/foundry-vtt-mcp/pull/141).
> Until it is merged, run the bridge from the PR's branch,
> `feat/sf2e-character-builder-pr` of
> [StilleStorm/foundry-vtt-mcp](https://github.com/StilleStorm/foundry-vtt-mcp/tree/feat/sf2e-character-builder-pr):
> clone it, check out that branch, build it as the bridge's README describes, and install
> its Foundry module and MCP server in place of the released ones. This reader works
> without the bridge (it only makes plans), but building them needs that tool.

> **Unofficial.** This project is not affiliated with or endorsed by Demiplane or Paizo.
> Demiplane's page format is undocumented: the reader models what real sheets hold
> (`docs/demiplane-format.md`) and may break when Demiplane changes it.

- Public links only. No login, no cookies, no account: one anonymous GET of the sheet
  page per read, redirects only within `app.demiplane.com`.
- The plan is checked before you build: against the bridge's plan schema and by the
  bridge's own build check (its builder, vendored), run offline over a bundled index of
  the sf2e 1.7.2 compendium. Offline, the check stands in for Foundry with the index and
  the option lists the packs' choices use (skills, damage types, spell ranks); whatever
  depends on the actual character in Foundry (a filter on its traits, a predicate) is
  reported as a note and decided by Foundry at build time.
- What the sheet does not say is asked, never guessed.

## Tools

| tool                       | what it does                                                                                                                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `demiplane-read-character` | `{url \| recordFile \| htmlFile, answers?, refresh?, save_record?, save_to?, allow_incomplete?, overwrite?}` → `{plan, complete, openQuestions, assumptions, unmapped, warnings, offlineCheck, source, index, portrait, next}` |
| `demiplane-save-plan`      | `{plan, filePath, overwrite?, allow_incomplete?}`: writes a plan file                                                                                                                                                          |
| `demiplane-save-portrait`  | `{url, filePath, overwrite?}`: downloads the sheet's portrait (ask the GM first)                                                                                                                                               |
| `demiplane-lookup`         | `{query?, slot?, type?, category?, maxLevel?, limit?, offset?}`: searches the compendium index, or lists the feats that fit a slot                                                                                             |

### The workflow

1. `demiplane-read-character` with the sheet link (one request to Demiplane).
2. If `complete` is false, ask the user the required `openQuestions` (each has options, a
   number to `choose`, or a filter; `demiplane-lookup` with the question's `slot` lists
   the feats for a slot) and call again with `answers: { "<question id>": <answer> }`.
   - Answering fetches nothing: the server keeps a fetched record in memory for an hour,
     so the same `url` with `answers` is read from there (`source.from: "memory"`;
     `refresh: true` fetches again).
   - To answer later (another session, after a restart), pass `save_record` on the first
     read and `recordFile` afterwards. **The saved record is the player's sheet data:
     keep it local, never commit or share it, delete it when done.**
   - An unknown answer id is an error that lists the valid ones.
   - Optional questions (signature spells, feats for empty slots) can be left: an empty
     feat slot goes into `plan.openSlots` and stays open for the player in Foundry.
3. Give `plan` to the bridge: `sf2e-build-character` with `jsonPayload` (the plan as
   JSON), `dry_run: true` first, then for real.
4. If `portrait.available`, ask the GM whether to import it (and whether the token should
   be round). Only then `demiplane-save-portrait` into Foundry's Data folder.

**Saving plans.** `save_to` (on a read) and `demiplane-save-plan` write a plan only if it
would build (the bridge's schema and its build check pass); `allow_incomplete: true`
writes it anyway. An existing file is replaced only with `overwrite: true`, and only if it
is a file of the same kind (a plan, a record, an image).

**filePath vs jsonPayload.** The bridge can also read a plan from `filePath`, but only
from a file system it sees. If either server runs in docker, a host path means nothing
inside the container: pass `jsonPayload`, or save the plan into a folder mounted at the
same path in both.

### What is read

- Identity: name, level, XP, hero points, current HP and focus, credits, UPBs.
- Ancestry, heritage, background, class; free attribute boosts; alternate ancestry boosts.
  Where the sheet holds more than allowed (a left-over boost, two feats in one slot, two
  answers to one question, two classes), the reader asks which, with the sheet's order as
  a hint; it never drops one by itself. For two feats in one slot it also asks whether
  the others are kept as bonus feats or dropped; a feat in a slot the class does not have,
  in a row the reader does not know, or picked by an item with no question for it is
  asked the same way (keep as a bonus feat, or drop).
- Class-feature picks (a mystic's connection, a soldier's fighting style) and values picked
  inside feats (Predatory's claw), as answers to the items' questions.
- Feats in their slots; bonus feats (ancestry paragon, added by hand, picked by a feature).
- Skill and Lore ranks: `rank = (trained by any source ? 1 : 0) + increases`.
- Spontaneous (mystic, witchwarper) and prepared (technomancer) spellcasting, with the
  repertoire, connection/paradox spells and the initial focus spell.
- Items with quantity, grade, installed upgrades, worn/held (an off-hand item is held in
  one hand, with a warning naming it); homebrew items from the free text equipment, one
  per line, and each part of a bracketed list (`[a], [b], c`).

### Assumed (and said so in `assumptions`)

- Slot tables of the caster classes (Demiplane stores no spellcasting entry). The
  technomancer's and witchwarper's tables are reconstructed from the bridge's examples and
  not yet checked against a Demiplane sheet.
- The Free Archetype variant when the sheet fills archetype slots.
- Feats Demiplane itself records outside the slots (ancestry paragon feats, feats added
  by hand, a feat a feature such as Adaptive Talent gives) as bonus feats.

### Not read (gaps, reported in `warnings` / `unmapped`)

- Archetype spellcasting (Basic/Expert … Spellcasting): its spells are listed as unmapped.
- Renamed items and Lores, manual overrides (Bulk, proficiencies), languages, notes.
- Companions, drones and deities.

## Running it

There are no runtime dependencies beyond Node 20+ and the npm packages.

```sh
npm ci && npm run build
node dist/src/index.js                      # MCP server over stdio
node dist/src/index.js read <link|/abs/page.html|/abs/record.json> [--answers '<json>'] [--out /abs/plan.json]
node dist/src/index.js lookup "quick repair" --type feat
```

Without Node on the host, in docker:

```sh
scripts/dev.sh npm ci && scripts/dev.sh npm run build
claude mcp add demiplane -- "$PWD/scripts/mcp-server.sh"   # register with Claude Code
scripts/mcp-call.sh --list                                 # or call a tool directly
scripts/mcp-call.sh demiplane-read-character '{"url":"https://app.demiplane.com/nexus/starfinder2e/character-sheet/<id>"}'
```

`scripts/mcp-server.sh` mounts the repository read-only and `DEMIPLANE_OUT` (default
`~/demiplane-out`) read-write at its host path. With `DEMIPLANE_OUT` set, the server
writes plans, records and portraits only under it and refuses any other path (`~` in the
container is not your home folder) with a message naming it. `FOUNDRY_DATA` (the folder holding Foundry's `Data/`) is mounted too when set, and
then `demiplane-save-portrait` returns the path Foundry uses.

Environment:

- `SF2E_PACKS`: read the compendium from an installed system's `packs/` folder instead of
  the bundled index (e.g. a newer sf2e release).
- `SF2E_INDEX`: a generated index file.
- `FOUNDRY_DATA`: see above.

## Development

```sh
npm run lint && npm run format:check && npm run typecheck && npm test && npm run build
npm run vendor:check                       # the vendored bridge files match VENDOR.json
npx tsx scripts/generate-index.ts --download --check   # the index regenerates byte for byte
npm run golden:update                      # after a deliberate mapping change; review the diff
```

- `src/vendor/bridge/` is the bridge's builder, plan schema and example plans, pinned in
  `VENDOR.json`; `scripts/check-bridge-sync.ts --ref <commit> --update` moves the pin.
- Tests run on anonymised records (`test/fixtures/records/`). Raw captures hold real
  players' data and never enter the repository: `scripts/anonymise-record.ts` makes
  fixtures from them, and `test/leak.test.ts` (with `DEMIPLANE_CAPTURES=<dir>`) checks
  nothing identifying survives.
- The launchers run `node:22-slim` pinned by digest in `scripts/node-image.sh`; to move
  it, pull the tag, put the new digest there (the file says how) and rerun the checks.
- Lint runs with no warnings. The `no-unsafe-*` and `no-explicit-any` rules are off only
  where code walks untyped Foundry or Demiplane JSON (`src/sf2e/`, `src/mapping/`,
  `src/demiplane/record.ts`, scripts, tests). The vendored bridge code is linted too, but
  without formatting and the `any` rules, because it stays byte for byte as upstream has it.

## Licence and attribution

The code is MIT (see `LICENSE`). The files in `src/vendor/bridge/` come from
[foundry-vtt-mcp](https://github.com/adambdooley/foundry-vtt-mcp) and stay under its MIT
licence, `src/vendor/bridge/LICENSE` (Copyright (c) 2025 Adam Dooley), which the built
package keeps next to them (`dist/src/vendor/bridge/LICENSE`).

The bundled index (`data/sf2e-index.json.gz`) is extracted from the Starfinder Second
Edition system for Foundry VTT (sf2e 1.7.2) without any descriptions or other game text.
Its game content is Paizo Inc.'s, used as the system uses it (its README: with
permission under the Paizo / Foundry Gaming agreement, game mechanics under the OGL 1.0a;
it also ships the ORC License for the Starfinder Second Edition rules); its English
option labels come from the system's localisation files (Apache License 2.0). Paizo's
Reserved Material (trademarks and proper nouns) remains Paizo's. Starfinder is a
trademark of Paizo Inc.; this project is not affiliated with or endorsed by Paizo or
Demiplane. Details: `data/NOTICE.md`.
