/** Files of the package's data folder (the bundled index and the curated overlay). */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let dataDir: string | null = null;

/** The package's data folder, found from this module (src/ or dist/src/). */
export function packageDataDir(): string {
  if (dataDir) return dataDir;
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    if (existsSync(path.join(dir, 'data', 'sf2e-source.json'))) {
      dataDir = path.join(dir, 'data');
      return dataDir;
    }
    dir = path.dirname(dir);
  }
  throw new Error('The package data folder (data/) is missing');
}

export function overlayFile(name: string): string {
  return path.join(packageDataDir(), 'overlay', name);
}
