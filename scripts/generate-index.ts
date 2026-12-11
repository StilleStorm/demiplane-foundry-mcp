/**
 * Generates data/sf2e-index.json.gz from the sf2e system release pinned in
 * data/sf2e-source.json.
 *
 *   tsx scripts/generate-index.ts --zip <system.zip>      from a downloaded release zip
 *   tsx scripts/generate-index.ts --download              downloads the pinned zip first
 *   tsx scripts/generate-index.ts --system <dir>          from an installed system folder
 *   ... --check     regenerate and compare with the committed index (its JSON, byte for
 *                   byte); exit 1 if they differ
 *   ... --out <f>   write elsewhere
 *
 * The zip must match the pinned sha256, and an installed system must be the pinned version.
 */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { buildIndexData, mergeLang } from '../src/sf2e/index-build.js';
import { readPackDocuments } from '../src/sf2e/leveldb.js';
import { ROOT, sha256 } from './vendor-lib.js';
import { zipEntries, zipRead } from './zip.js';

interface SourcePin {
  id: string;
  version: string;
  download: string;
  sha256: string;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** The English language files a system.json lists, merged in order. */
function readLang(systemJson: any, read: (file: string) => string): Record<string, any> {
  const files = (systemJson.languages ?? [])
    .filter((l: any) => l.lang === 'en')
    .map((l: any) => JSON.parse(read(l.path)) as Record<string, any>);
  return mergeLang(files);
}

/** Extract a release zip's packs and language files into a folder laid out like a system. */
function unpackZip(zipFile: string, pin: SourcePin): string {
  const zip = readFileSync(zipFile);
  const hash = sha256(zip);
  if (hash !== pin.sha256) {
    throw new Error(`${zipFile}: sha256 ${hash} is not the pinned ${pin.sha256}`);
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'sf2e-system-'));
  for (const entry of zipEntries(zip)) {
    if (entry.name.endsWith('/')) continue;
    if (!/^(packs\/|lang\/|system\.json$)/.test(entry.name)) continue;
    if (entry.name.includes('..')) throw new Error(`zip: unsafe path ${entry.name}`);
    const out = path.join(dir, entry.name);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, zipRead(zip, entry));
  }
  return dir;
}

async function main(): Promise<void> {
  const pin = JSON.parse(
    readFileSync(path.join(ROOT, 'data/sf2e-source.json'), 'utf8')
  ) as SourcePin;
  let systemDir = arg('--system');
  let cleanup: string | null = null;
  let zipFile = arg('--zip');
  if (process.argv.includes('--download')) {
    const response = await fetch(pin.download);
    if (!response.ok) throw new Error(`${pin.download}: HTTP ${response.status}`);
    const dir = mkdtempSync(path.join(tmpdir(), 'sf2e-zip-'));
    zipFile = path.join(dir, 'system.zip');
    writeFileSync(zipFile, Buffer.from(await response.arrayBuffer()));
  }
  if (zipFile) {
    systemDir = unpackZip(zipFile, pin);
    cleanup = systemDir;
  }
  if (!systemDir) throw new Error('Pass --zip <system.zip>, --download or --system <dir>');

  const systemJson = JSON.parse(readFileSync(path.join(systemDir, 'system.json'), 'utf8'));
  if (systemJson.id !== pin.id || systemJson.version !== pin.version) {
    throw new Error(
      `${systemDir} is ${systemJson.id} ${systemJson.version}, not the pinned ${pin.id} ${pin.version}`
    );
  }
  const data = buildIndexData({
    readPack: name => {
      const dir = path.join(systemDir, 'packs', name);
      return existsSync(dir) ? readPackDocuments(dir) : null;
    },
    lang: readLang(systemJson, file => readFileSync(path.join(systemDir, file), 'utf8')),
    system: { id: pin.id, version: pin.version, download: pin.download, sha256: pin.sha256 },
    source: `${pin.id} ${pin.version} release (${pin.download})`,
  });
  if (cleanup) rmSync(cleanup, { recursive: true, force: true });

  const json = JSON.stringify(data);
  const out = arg('--out') ?? path.join(ROOT, 'data/sf2e-index.json.gz');
  const docs = Object.values(data.packs).reduce((n, p) => n + p.length, 0);
  if (process.argv.includes('--check')) {
    const committed = gunzipSync(readFileSync(out)).toString('utf8');
    if (committed !== json) {
      console.error(`index: ${out} differs from the index generated from the pinned release`);
      process.exit(1);
    }
    console.log(`index: ${out} matches the pinned release (${docs} documents)`);
    return;
  }
  const gz = gzipSync(json, { level: 9 });
  writeFileSync(out, gz);
  console.log(
    `index: ${docs} documents, ${Object.keys(data.labels).length} labels, ` +
      `${Object.keys(data.spellLists).length} spell lists; ${json.length} bytes, ${gz.length} gzipped`
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
