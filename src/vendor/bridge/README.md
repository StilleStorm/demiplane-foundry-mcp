# Vendored from the bridge

These files come from [foundry-vtt-mcp](https://github.com/adambdooley/foundry-vtt-mcp)
(PR #141, the `sf2e-build-character` tool), pinned to the commit in `VENDOR.json` with
their sha256. Do not edit them: `scripts/check-bridge-sync.ts` checks the pins (CI) and,
with `--ref <commit> --update`, moves them to another commit.

- `sf2e-character-builder.ts`: the builder, verbatim. Its `prepare()` runs offline over
  the bundled index (`src/sf2e/offline-check.ts`) to check a plan the way the bridge does.
- `plan-schema.ts`: the plan schema (`sf2eBuildPlanSchema`) cut out of
  `build-character.ts`, verbatim under a generated header.
- `fixtures/`: the bridge's example plans and their README, used as conformance tests.

`LICENSE` is the bridge's licence (MIT, Copyright (c) 2025 Adam Dooley), copied as is; `foundry-globals.d.ts`
and this README are this project's. None of these three is pinned.
