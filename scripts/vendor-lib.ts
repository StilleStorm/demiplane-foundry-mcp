/**
 * Shared by scripts/check-bridge-sync.ts and the vendor tests: what is vendored from the
 * bridge (foundry-vtt-mcp), how each file is derived from its source, and the pins.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface VendorFile {
  /** Path in the bridge repository. */
  path: string;
  /** verbatim: copied byte for byte; extract: a marked region, verbatim, under a header;
   * watch: not copied, only pinned (logic adapted by hand; drift means: re-check it). */
  mode: 'verbatim' | 'extract' | 'watch';
  /** Where the copy lives in this repository (verbatim and extract). */
  to?: string;
  /** sha256 of the source file at the pinned ref. */
  sha256: string;
  /** extract: the region starts at the first line starting with `start`, and ends at the
   * first line equal to `end` after the first line starting with `after`. */
  start?: string;
  after?: string;
  end?: string;
  /** extract: sha256 of the vendored file without its six header lines. */
  extractSha256?: string;
  note?: string;
}

export interface VendorManifest {
  bridge: {
    repo: string;
    upstream: string;
    pullRequest: string;
    branch: string;
    ref: string;
    files: VendorFile[];
  };
}

export function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

export function readManifest(): VendorManifest {
  return JSON.parse(readFileSync(path.join(ROOT, 'VENDOR.json'), 'utf8')) as VendorManifest;
}

/** The region of a source file an extract entry copies, verbatim. */
export function extractRegion(source: string, file: VendorFile): string {
  const lines = source.split('\n');
  const start = lines.findIndex(l => l.startsWith(file.start!));
  const after = lines.findIndex((l, i) => i >= start && l.startsWith(file.after!));
  const end = lines.findIndex((l, i) => i > after && l === file.end);
  if (start < 0 || after < 0 || end < 0) {
    throw new Error(`${file.path}: the extract markers are not found; update VENDOR.json`);
  }
  return `${lines.slice(start, end + 1).join('\n')}\n`;
}

/** The vendored file's expected content for a source file. */
export function vendoredContent(source: string, file: VendorFile, ref: string, repo: string) {
  if (file.mode === 'verbatim') return source;
  if (file.mode !== 'extract') throw new Error(`${file.path} is not copied`);
  return (
    `// Vendored from ${repo}@${ref}:${file.path}\n` +
    `// (the plan schema, verbatim). Do not edit: see VENDOR.json and\n` +
    `// scripts/check-bridge-sync.ts.\n` +
    `/* eslint-disable */\n` +
    `import { z } from 'zod';\n\n${extractRegion(source, file)}`
  );
}
