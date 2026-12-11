/**
 * Make a test fixture from a raw capture (a real player's character):
 *
 *   tsx scripts/anonymise-record.ts <capture.record.json | page.html> <out.json> [--id <uuid>]
 *
 * Raw captures stay outside this repository (../demiplane-research/captures); only the
 * output of this script may be committed. See src/demiplane/anonymise.ts for what it
 * keeps, and test/leak.test.ts for the check.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { anonymiseRecord } from '../src/demiplane/anonymise.js';
import { recordFromPage } from '../src/demiplane/flight.js';
import { isRecord, type DemiplaneRecord } from '../src/demiplane/record.js';
import { ROOT } from './vendor-lib.js';

export function readCapture(file: string, id?: string): DemiplaneRecord {
  const text = readFileSync(file, 'utf8');
  if (file.endsWith('.html')) {
    if (!id) throw new Error('A page needs --id <character uuid>');
    return recordFromPage(text, id);
  }
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) throw new Error(`${file} is not a Demiplane character record`);
  return value;
}

function main(): void {
  const [input, output] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const idAt = process.argv.indexOf('--id');
  if (!input || !output) {
    console.error('usage: anonymise-record.ts <capture> <out.json> [--id <uuid>]');
    process.exit(2);
  }
  if (path.resolve(input).startsWith(ROOT + path.sep)) {
    console.error(`${input} is inside the repository: raw captures must stay outside it`);
    process.exit(2);
  }
  const raw = readCapture(input, idAt >= 0 ? process.argv[idAt + 1] : undefined);
  const { record, droppedKeys } = anonymiseRecord(raw);
  writeFileSync(output, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`wrote ${output}: ${record.data.engines.length} engines`);
  console.log(`dropped sheet keys: ${droppedKeys.join(', ') || 'none'}`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main();
