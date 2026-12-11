import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  absolutePath,
  checkReadable,
  checkTarget,
  foundryPath,
  isSf2ePlanFile,
  sniffImageType,
  writePlanFile,
} from '../src/files/safe-write.js';

const dir = () => mkdtempSync(path.join(tmpdir(), 'dfm-'));
const PLAN = { name: 'X', level: 1, ancestry: null, heritage: null, background: null, class: null };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe('paths', () => {
  it('only absolute, ~ is home', () => {
    expect(() => absolutePath('plan.json')).toThrow(/absolute/);
    expect(() => absolutePath('./x/plan.json')).toThrow(/absolute/);
    expect(absolutePath('~/p.json')).toBe(path.join(process.env.HOME ?? '', 'p.json'));
    expect(absolutePath('/a/../b/p.json')).toBe('/b/p.json');
  });

  it('Foundry paths under Data only', () => {
    expect(foundryPath('/srv/foundry/Data/portraits/a.png', '/srv/foundry')).toBe(
      'portraits/a.png'
    );
    expect(foundryPath('/srv/foundry/Data/portraits/a.png', '/srv/foundry/Data')).toBe(
      'portraits/a.png'
    );
    expect(foundryPath('/srv/other/a.png', '/srv/foundry')).toBeNull();
    expect(foundryPath('/srv/foundry/Data/a.png', undefined)).toBeNull();
  });
});

describe('plan files', () => {
  it('writes, creating folders; refuses to replace without overwrite', async () => {
    const file = path.join(dir(), 'a', 'b', 'plan.json');
    expect(await writePlanFile(PLAN, file, false)).toBe(file);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(PLAN);
    await expect(writePlanFile(PLAN, file, false)).rejects.toThrow(/already exists/);
    await expect(writePlanFile({ ...PLAN, level: 2 }, file, true)).resolves.toBe(file);
  });

  it('never replaces another kind of file, a link or a folder', async () => {
    const d = dir();
    const other = path.join(d, 'package.json');
    writeFileSync(other, '{"name":"x","version":"1"}');
    await expect(writePlanFile(PLAN, other, true)).rejects.toThrow(
      /does not hold an sf2e build plan/
    );
    expect(readFileSync(other, 'utf8')).toBe('{"name":"x","version":"1"}');
    const link = path.join(d, 'link.json');
    symlinkSync(other, link);
    await expect(writePlanFile(PLAN, link, true)).rejects.toThrow(/not a plain file/);
    mkdirSync(path.join(d, 'dir.json'));
    await expect(writePlanFile(PLAN, path.join(d, 'dir.json'), true)).rejects.toThrow(
      /not a plain file/
    );
    await expect(writePlanFile(PLAN, path.join(d, 'plan.txt'), false)).rejects.toThrow(/\.json/);
  });

  it('recognises a plan by its fields', () => {
    expect(isSf2ePlanFile(JSON.stringify(PLAN))).toBe(true);
    expect(isSf2ePlanFile('{"name":"x","level":1,"scripts":{}}')).toBe(false);
    expect(isSf2ePlanFile('[]')).toBe(false);
    expect(isSf2ePlanFile('not json')).toBe(false);
  });
});

describe('image files', () => {
  it('sniffs PNG, JPEG, GIF, WebP', () => {
    expect(sniffImageType(PNG)).toBe('image/png');
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(Buffer.from('GIF89a'))).toBe('image/gif');
    expect(sniffImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(Buffer.from('<html>'))).toBeNull();
  });

  it('replaces an image only', async () => {
    const d = dir();
    const img = path.join(d, 'a.png');
    writeFileSync(img, PNG);
    await expect(checkTarget(img, 'image', ['.png'], true)).resolves.toBe(img);
    const text = path.join(d, 'b.png');
    writeFileSync(text, 'hello');
    await expect(checkTarget(text, 'image', ['.png'], true)).rejects.toThrow(/not an image/);
  });
});

describe('DEMIPLANE_OUT confinement, links resolved', () => {
  it('refuses writes through a link that leaves DEMIPLANE_OUT', async () => {
    const out = dir();
    const elsewhere = dir();
    symlinkSync(elsewhere, path.join(out, 'escape'));
    const env = { DEMIPLANE_OUT: out };
    await expect(
      writePlanFile(PLAN, path.join(out, 'escape', 'p.json'), false, env)
    ).rejects.toThrow(/really .*outside DEMIPLANE_OUT/);
    await expect(
      writePlanFile(PLAN, path.join(out, 'escape', 'new', 'deeper', 'p.json'), false, env)
    ).rejects.toThrow(/outside DEMIPLANE_OUT/);
    // A link that stays inside is fine.
    mkdirSync(path.join(out, 'real'));
    symlinkSync(path.join(out, 'real'), path.join(out, 'alias'));
    await expect(writePlanFile(PLAN, path.join(out, 'alias', 'p.json'), false, env)).resolves.toBe(
      path.join(realpathSync(out), 'real', 'p.json')
    );
  });

  it('confines reads to DEMIPLANE_OUT when set, links resolved', async () => {
    const out = dir();
    const elsewhere = dir();
    writeFileSync(path.join(elsewhere, 'r.json'), '{}');
    writeFileSync(path.join(out, 'r.json'), '{}');
    symlinkSync(path.join(elsewhere, 'r.json'), path.join(out, 'link.json'));
    const env = { DEMIPLANE_OUT: out };
    await expect(checkReadable(path.join(out, 'r.json'), env)).resolves.toBe(
      path.join(realpathSync(out), 'r.json')
    );
    await expect(checkReadable(path.join(elsewhere, 'r.json'), env)).rejects.toThrow(
      /outside DEMIPLANE_OUT/
    );
    await expect(checkReadable(path.join(out, 'link.json'), env)).rejects.toThrow(/really/);
    await expect(checkReadable(path.join(elsewhere, 'r.json'), {})).resolves.toBe(
      path.join(elsewhere, 'r.json')
    );
  });
});
