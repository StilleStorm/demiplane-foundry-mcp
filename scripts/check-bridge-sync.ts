/**
 * Keeps the files vendored from the bridge (foundry-vtt-mcp) in step with it.
 *
 *   tsx scripts/check-bridge-sync.ts
 *       Offline: every vendored file is exactly what VENDOR.json pins (CI runs this).
 *   tsx scripts/check-bridge-sync.ts --ref <ref> [--repo <owner/name>] [--source <dir>] [--update]
 *       Compares the bridge at <ref> with the pins and lists what changed (drift). The
 *       files are read from <dir> (a checkout or `git archive` of that ref) or else
 *       downloaded from raw.githubusercontent.com. With --update, rewrites the vendored
 *       files and VENDOR.json to that ref.
 *
 * Exit code 1 on any mismatch or drift.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, readManifest, sha256, vendoredContent, type VendorManifest } from './vendor-lib.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function checkOffline(manifest: VendorManifest): string[] {
  const errors: string[] = [];
  const { bridge } = manifest;
  if (!/^[0-9a-f]{40}$/.test(bridge.ref)) errors.push(`ref ${bridge.ref} is not a full commit id`);
  for (const file of bridge.files) {
    if (!/^[0-9a-f]{64}$/.test(file.sha256)) errors.push(`${file.path}: sha256 is not pinned`);
    if (file.mode === 'watch') continue;
    const target = path.join(ROOT, file.to!);
    if (!existsSync(target)) {
      errors.push(`${file.to} is missing`);
      continue;
    }
    const content = readFileSync(target, 'utf8');
    if (file.mode === 'verbatim') {
      if (sha256(content) !== file.sha256) errors.push(`${file.to} differs from its pin`);
      continue;
    }
    // An extract: the header and the region; the region's source is not here, so check
    // that the file still has the generated shape and was not edited since (its own hash).
    const body = content.split('\n').slice(6).join('\n');
    if (!content.startsWith(`// Vendored from ${bridge.repo}@${bridge.ref}:${file.path}\n`)) {
      errors.push(`${file.to}: its header does not name the pinned ref`);
    }
    if (sha256(body) !== file.extractSha256) {
      errors.push(`${file.to}: its content differs from the pinned extract`);
    }
  }
  return errors;
}

async function readSource(ref: string, repo: string, file: string, dir?: string) {
  if (dir) return readFileSync(path.join(dir, file), 'utf8');
  const url = `https://raw.githubusercontent.com/${repo}/${ref}/${file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

async function main(): Promise<void> {
  const manifest = readManifest();
  const ref = arg('--ref');
  if (!ref) {
    const errors = checkOffline(manifest);
    for (const e of errors) console.error(`vendor: ${e}`);
    console.log(
      errors.length === 0
        ? `vendor: ${manifest.bridge.files.length} files match ${manifest.bridge.ref}`
        : `vendor: ${errors.length} problem(s)`
    );
    process.exit(errors.length === 0 ? 0 : 1);
  }
  const dir = arg('--source');
  // --repo: read from another repository (upstream master once the PR is merged).
  const repo = arg('--repo') ?? manifest.bridge.repo;
  if (process.argv.includes('--update') && repo !== manifest.bridge.repo) {
    throw new Error('--update only from the pinned repository (VENDOR.json bridge.repo)');
  }
  const update = process.argv.includes('--update');
  const { bridge } = manifest;
  const drift: string[] = [];
  for (const file of bridge.files) {
    const source = await readSource(ref, repo, file.path, dir);
    const hash = sha256(source);
    if (hash !== file.sha256) drift.push(`${file.path} (${file.mode})`);
    if (!update) continue;
    file.sha256 = hash;
    if (file.mode === 'watch') continue;
    const content = vendoredContent(source, file, ref, bridge.repo);
    const target = path.join(ROOT, file.to!);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    if (file.mode === 'extract') {
      const body = content.split('\n').slice(6).join('\n');
      file.extractSha256 = sha256(body);
    }
  }
  if (update) {
    bridge.ref = ref;
    writeFileSync(path.join(ROOT, 'VENDOR.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`vendor: updated to ${ref} (${drift.length} file(s) changed)`);
  }
  for (const d of drift) console.log(`drift: ${d}`);
  if (!update && drift.length > 0) {
    console.log(
      `vendor: the bridge at ${ref} differs from the pin ${bridge.ref}; review, then run with --update`
    );
    process.exit(1);
  }
  if (!update) console.log(`vendor: no drift between ${bridge.ref} and ${ref}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
