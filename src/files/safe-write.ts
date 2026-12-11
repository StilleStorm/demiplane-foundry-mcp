/**
 * Writing the files the tools make: a plan (.json) or a portrait (an image). The rules are
 * the bridge's (sf2e-export-character's planFile): an absolute path (~ is the home
 * folder), the right extension, an existing file only with overwrite and only a plain
 * file of the same kind (an earlier plan, an image), so a write can never destroy any
 * other file. Missing folders are created.
 */
import { lstat, mkdir, open, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { sf2eBuildPlanSchema } from '../vendor/bridge/plan-schema.js';

export const MAX_PLAN_FILE_SIZE = 10 * 1024 * 1024;
const PLAN_KEYS = new Set(Object.keys(sf2eBuildPlanSchema.shape));

export function isSf2ePlanFile(content: string): boolean {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return false;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.name === 'string' &&
    typeof record.level === 'number' &&
    Object.keys(record).every(key => PLAN_KEYS.has(key))
  );
}

export const IMAGE_TYPES: Record<string, string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
};

/** The image type of the first bytes (PNG, JPEG, GIF, WebP), or null. */
export function sniffImageType(bytes: Buffer): string | null {
  const starts = (...b: number[]) => b.every((x, i) => bytes[i] === x);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (
    bytes.length >= 12 &&
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/** An absolute path, ~ expanded; anything else is refused. */
export function absolutePath(filePath: string): string {
  const expanded = /^~(?=$|[\\/])/.test(filePath)
    ? path.join(homedir(), filePath.slice(1))
    : filePath;
  if (!path.isAbsolute(expanded)) {
    throw new Error(
      `filePath must be an absolute path (or start with ~ for the home folder): ${filePath}`
    );
  }
  return path.resolve(expanded);
}

type Kind = 'plan' | 'image' | 'record';

/**
 * Where this server may write. With DEMIPLANE_OUT set (the docker launcher sets it to the
 * one folder it mounts read-write), only under it, and portraits also under FOUNDRY_DATA:
 * anywhere else is the container's own file system, lost when it exits. Unset: anywhere.
 */
export function writeRoots(kind: Kind, env: NodeJS.ProcessEnv): string[] | null {
  if (!env.DEMIPLANE_OUT) return null;
  const roots = [env.DEMIPLANE_OUT];
  if (kind === 'image' && env.FOUNDRY_DATA) roots.push(env.FOUNDRY_DATA);
  return roots.map(r => path.resolve(absolutePath(r)));
}

function inside(file: string, root: string): boolean {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * The path with every symbolic link resolved: the real path of its nearest existing
 * ancestor plus the rest. A link inside DEMIPLANE_OUT that points elsewhere is elsewhere.
 */
export async function realPath(file: string): Promise<string> {
  const rest: string[] = [];
  let current = path.resolve(file);
  for (;;) {
    try {
      return path.join(await realpath(current), ...rest.reverse());
    } catch (error) {
      if (!isMissing(error)) throw error;
      const parent = path.dirname(current);
      if (parent === current) return path.join(current, ...rest.reverse());
      rest.push(path.basename(current));
      current = parent;
    }
  }
}

async function confine(file: string, roots: string[], what: string, why: string): Promise<string> {
  const real = await realPath(file);
  const realRoots = await Promise.all(roots.map(r => realPath(r)));
  if (!realRoots.some(root => inside(real, root))) {
    throw new Error(
      `${file}${real !== file ? ` (really ${real})` : ''} is outside ${what} (${roots.join(', ')}): ${why}`
    );
  }
  return real;
}

/**
 * A file a tool reads (htmlFile, recordFile): with DEMIPLANE_OUT set, only under it
 * (symbolic links resolved). Returns the real path.
 */
export async function checkReadable(filePath: string, env: NodeJS.ProcessEnv): Promise<string> {
  const file = absolutePath(filePath);
  if (!env.DEMIPLANE_OUT) return file;
  return confine(
    file,
    [path.resolve(absolutePath(env.DEMIPLANE_OUT))],
    'DEMIPLANE_OUT',
    'this server reads saved pages and records only from there. Put the file under it.'
  );
}

/**
 * Check where a file may go. `extensions`: what the name must end with. Returns the path.
 */
export async function checkTarget(
  filePath: string,
  kind: Kind,
  extensions: string[],
  overwrite: boolean,
  env: NodeJS.ProcessEnv = process.env
): Promise<string> {
  const roots = writeRoots(kind, env);
  const file = roots
    ? await confine(
        absolutePath(filePath),
        roots,
        roots.length > 1 ? 'DEMIPLANE_OUT and FOUNDRY_DATA' : 'DEMIPLANE_OUT',
        'the only place this server writes to (elsewhere the file would stay inside the ' +
          'container and be lost). Use a path under it.'
      )
    : absolutePath(filePath);
  if (!extensions.includes(path.extname(file).toLowerCase())) {
    throw new Error(`The ${kind} file must end with ${extensions.join(' or ')}: ${file}`);
  }
  let stats;
  try {
    stats = await lstat(file);
  } catch (error) {
    if (isMissing(error)) return file;
    throw new Error(`Could not check ${file}: ${messageOf(error)}`);
  }
  if (!overwrite) throw new Error(`${file} already exists; pass overwrite: true to replace it`);
  if (!stats.isFile()) {
    throw new Error(`${file} is not a plain file (a link or a folder); it is not replaced`);
  }
  if (kind === 'plan') {
    const content = stats.size <= MAX_PLAN_FILE_SIZE ? await readFile(file, 'utf8') : '';
    if (!isSf2ePlanFile(content)) {
      throw new Error(
        `${file} does not hold an sf2e build plan, so it is not replaced even with overwrite: ` +
          'true; choose another file name'
      );
    }
  } else if (kind === 'record') {
    const content = stats.size <= MAX_PLAN_FILE_SIZE ? await readFile(file, 'utf8') : '';
    let ok = false;
    try {
      const value = JSON.parse(content) as { uuid?: unknown; data?: { engines?: unknown } };
      ok = typeof value.uuid === 'string' && Array.isArray(value.data?.engines);
    } catch {
      ok = false;
    }
    if (!ok) {
      throw new Error(
        `${file} does not hold a Demiplane record, so it is not replaced even with overwrite: true`
      );
    }
  } else {
    const handle = await open(file, 'r');
    const head = Buffer.alloc(16);
    try {
      await handle.read(head, 0, 16, 0);
    } finally {
      await handle.close();
    }
    if (!sniffImageType(head)) {
      throw new Error(
        `${file} is not an image, so it is not replaced even with overwrite: true; choose another file name`
      );
    }
  }
  return file;
}

/** Write after checkTarget: folders created, an existing file never raced (wx). */
export async function writeChecked(
  file: string,
  data: string | Buffer,
  overwrite: boolean
): Promise<void> {
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data, { flag: overwrite ? 'w' : 'wx' });
  } catch (error) {
    if (codeOf(error) === 'EEXIST')
      throw new Error(`${file} already exists; pass overwrite: true to replace it`);
    throw new Error(`Could not write ${file}: ${messageOf(error)}`);
  }
}

export async function writePlanFile(
  plan: unknown,
  filePath: string,
  overwrite: boolean,
  env: NodeJS.ProcessEnv = process.env
): Promise<string> {
  const file = await checkTarget(filePath, 'plan', ['.json'], overwrite, env);
  await writeChecked(file, `${JSON.stringify(plan, null, 2)}\n`, overwrite);
  return file;
}

/**
 * Where Foundry finds a file under its data folder (FOUNDRY_DATA: the folder holding
 * Data/, or Data/ itself): the path relative to Data, or null when outside it.
 */
export function foundryPath(file: string, foundryData: string | undefined): string | null {
  if (!foundryData) return null;
  const root = path.resolve(absolutePath(foundryData));
  const data = path.basename(root) === 'Data' ? root : path.join(root, 'Data');
  const rel = path.relative(data, file);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

function codeOf(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
}

/** The path (or a parent of it) does not exist. */
function isMissing(error: unknown): boolean {
  const code = codeOf(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
