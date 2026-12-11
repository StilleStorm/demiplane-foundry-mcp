import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DemiplaneRecord } from '../../src/demiplane/record.js';

export const CLASSES = ['envoy', 'mystic', 'operative', 'soldier'] as const;
export const FIXTURES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'fixtures'
);

export function fixtureRecord(name: string): DemiplaneRecord {
  return JSON.parse(
    readFileSync(path.join(FIXTURES, 'records', `${name}.json`), 'utf8')
  ) as DemiplaneRecord;
}

export function expectedFile(name: string): string {
  return path.join(FIXTURES, 'expected', `${name}.json`);
}
