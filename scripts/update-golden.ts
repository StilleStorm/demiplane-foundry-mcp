/**
 * Writes test/fixtures/expected/<class>.json: what the reader makes of each anonymised
 * record (plan and report). Run after a deliberate change, then review the diff:
 *   scripts/dev.sh npx tsx scripts/update-golden.ts
 */
import { writeFileSync } from 'node:fs';
import { loadIndex } from '../src/sf2e/index-loader.js';
import { readRecord } from '../src/read.js';
import { CLASSES, expectedFile, fixtureRecord } from '../test/helpers/golden.js';

const index = loadIndex({});
for (const name of CLASSES) {
  const result = await readRecord(fixtureRecord(name), index);
  writeFileSync(expectedFile(name), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`${name}: complete=${result.complete}, ${result.openQuestions.length} question(s)`);
}
