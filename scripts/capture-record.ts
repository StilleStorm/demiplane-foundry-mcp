/**
 * Capture a shared sheet's raw record for making fixtures (one anonymous GET):
 *
 *   tsx scripts/capture-record.ts <sheet link> <out.record.json>
 *
 * The output is a real player's data: it must be written OUTSIDE this repository (the
 * script refuses a path inside it) and only ever reach the repository through
 * scripts/anonymise-record.ts.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fetchSheet } from '../src/demiplane/fetch.js';
import { ROOT } from './vendor-lib.js';

async function main(): Promise<void> {
  const [url, output] = process.argv.slice(2);
  if (!url || !output) {
    console.error('usage: capture-record.ts <sheet link> <out.record.json>');
    process.exit(2);
  }
  if (path.resolve(output).startsWith(ROOT + path.sep)) {
    console.error(`${output} is inside the repository: raw captures must stay outside it`);
    process.exit(2);
  }
  const { record } = await fetchSheet(url);
  writeFileSync(output, `${JSON.stringify(record, null, 1)}\n`);
  console.log(`wrote ${output}: ${record.data.engines.length} engines`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
