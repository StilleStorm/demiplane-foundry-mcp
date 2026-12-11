import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import { RecordCache } from '../src/demiplane/cache.js';
import { createServer } from '../src/server.js';
import { loadIndex } from '../src/sf2e/index-loader.js';
import { lookup } from '../src/tools/lookup.js';
import { readCharacter } from '../src/tools/read-character.js';
import { savePlan } from '../src/tools/save-plan.js';
import { savePortrait } from '../src/tools/save-portrait.js';
import { VERSION } from '../src/version.js';
import { fixtureRecord } from './helpers/golden.js';
import { pageFor } from './helpers/page.js';

const index = loadIndex({});
const dir = () => mkdtempSync(path.join(tmpdir(), 'dfm-'));
const LINK = (id: string) => `https://app.demiplane.com/nexus/starfinder2e/character-sheet/${id}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function serve(body: string | Buffer, status = 200, headers: Record<string, string> = {}) {
  return vi.fn(async () => new Response(body, { status, headers }));
}

describe('demiplane-read-character', () => {
  it('answers from memory: no second request for the same sheet; refresh fetches again', async () => {
    const record = fixtureRecord('operative');
    const fetchImpl = serve(pageFor(record));
    const cache = new RecordCache();
    const deps = { index, fetchImpl: fetchImpl as never, cache, env: {} };
    const first = await readCharacter({ url: LINK(record.uuid) }, deps);
    expect(first.source.from).toBe('fetched');
    expect(first.next).toMatch(/same url .*no new request/);
    fetchImpl.mockImplementation(async () => new Response(pageFor(record)));
    const second = await readCharacter(
      { url: LINK(record.uuid), answers: { 'choices.sniper.bonusFeat': 'scope-sight' } },
      deps
    );
    expect(second.source.from).toBe('memory');
    expect(second.complete).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await readCharacter({ url: LINK(record.uuid), refresh: true }, deps);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('save_record keeps the record for a later recordFile call', async () => {
    const record = fixtureRecord('operative');
    const out = dir();
    const env = { DEMIPLANE_OUT: out };
    const file = path.join(out, 'op.record.json');
    const first = await readCharacter(
      { url: LINK(record.uuid), save_record: file },
      { index, fetchImpl: serve(pageFor(record)) as never, env }
    );
    expect(first.savedRecord).toBe(file);
    expect(first.next).toContain(`recordFile: "${file}"`);
    expect(first.next).toMatch(/keep it local/);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(record);
    const second = await readCharacter(
      { recordFile: file, answers: { 'choices.sniper.bonusFeat': 'scope-sight' } },
      { index, env }
    );
    expect(second.source.from).toBe('file');
    expect(second.complete).toBe(true);
    // A plan file is not a record: never replaced by save_record.
    writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ name: 'x', level: 1 }));
    await expect(
      readCharacter(
        { recordFile: file, save_record: path.join(out, 'plan.json'), overwrite: true },
        { index, env }
      )
    ).rejects.toThrow(/does not hold a Demiplane record/);
  });

  it('with DEMIPLANE_OUT, reads files only from under it', async () => {
    const out = dir();
    const elsewhere = path.join(dir(), 'r.json');
    writeFileSync(elsewhere, JSON.stringify(fixtureRecord('soldier')));
    await expect(
      readCharacter({ recordFile: elsewhere }, { index, env: { DEMIPLANE_OUT: out } })
    ).rejects.toThrow(/outside DEMIPLANE_OUT/);
  });

  it('reports unknown answer ids with the valid ones', async () => {
    const d = dir();
    const file = path.join(d, 'op.json');
    writeFileSync(file, JSON.stringify(fixtureRecord('operative')));
    await expect(
      readCharacter(
        {
          recordFile: file,
          answers: { 'feats.class.9': 'x', 'choices.sniper.bonusFeat': 'scope-sight' },
        },
        { index }
      )
    ).rejects.toThrow(
      /Unknown answer id\(s\): feats\.class\.9\. .*feats\.class\.1, feats\.skill\.4/
    );
  });

  it('reads a sheet by its link: one GET, plan and report', async () => {
    const record = fixtureRecord('soldier');
    const fetchImpl = serve(pageFor(record));
    const out = await readCharacter(
      { url: LINK(record.uuid) },
      { index, fetchImpl: fetchImpl as never }
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(out.complete).toBe(true);
    expect(out.plan.class).toBe('soldier');
    expect(out.source).toEqual({
      url: LINK(record.uuid),
      characterId: record.uuid,
      sheetName: 'Test Soldier',
      from: 'fetched',
    });
    expect(out.index.version).toBe('sf2e 1.7.2');
    expect(out.portrait.available).toBe(true);
    expect(out.next).toMatch(/sf2e-build-character/);
    expect(out.next).toMatch(/ask the GM/);
  });

  it('reads a saved page or record file, with or without the link', async () => {
    const record = fixtureRecord('envoy');
    const d = dir();
    writeFileSync(path.join(d, 'page.html'), pageFor(record));
    writeFileSync(path.join(d, 'record.json'), JSON.stringify(record));
    for (const htmlFile of ['page.html', 'record.json']) {
      const out = await readCharacter({ htmlFile: path.join(d, htmlFile) }, { index });
      expect(out.plan.class).toBe('envoy');
    }
    const out = await readCharacter(
      { htmlFile: path.join(d, 'page.html'), url: LINK(record.uuid) },
      { index }
    );
    expect(out.source.url).toBe(LINK(record.uuid));
  });

  it('saves only a complete plan', async () => {
    const d = dir();
    const operative = path.join(d, 'operative.json');
    writeFileSync(operative, JSON.stringify(fixtureRecord('operative')));
    await expect(
      readCharacter({ htmlFile: operative, save_to: path.join(d, 'plan.json') }, { index })
    ).rejects.toThrow(/not complete/);
    const out = await readCharacter(
      {
        htmlFile: operative,
        answers: {
          'feats.class.1': 'mobile-aim',
          'feats.skill.4': 'quick-repair',
          'choices.sniper.bonusFeat': 'keep-them-in-your-sights',
        },
        save_to: path.join(d, 'plan.json'),
      },
      { index }
    );
    expect(out.savedTo).toBe(path.join(d, 'plan.json'));
    expect(JSON.parse(readFileSync(out.savedTo!, 'utf8'))).toEqual(
      JSON.parse(JSON.stringify(out.plan))
    );
  });

  it('refuses other links before any request', async () => {
    const fetchImpl = vi.fn();
    await expect(
      readCharacter(
        { url: 'https://example.com/character-sheet/x' },
        { index, fetchImpl: fetchImpl as never }
      )
    ).rejects.toThrow(/Not a Demiplane character-sheet link/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('demiplane-save-plan', () => {
  const soldier = () =>
    JSON.parse(readFileSync('src/vendor/bridge/fixtures/sf2e-plan-soldier.json', 'utf8'));

  it('writes a valid plan, refuses an invalid one', async () => {
    const file = path.join(dir(), 'p.json');
    await expect(
      savePlan({ plan: soldier(), filePath: file }, { index, env: {} })
    ).resolves.toEqual({ savedTo: file, problems: [] });
    await expect(
      savePlan(
        { plan: { ...soldier(), level: 40 }, filePath: path.join(dir(), 'q.json') },
        { index, env: {} }
      )
    ).rejects.toThrow(/level/);
  });

  it('refuses a plan that would not build unless allow_incomplete, like save_to', async () => {
    const plan = soldier();
    plan.feats = plan.feats.filter((f: { group: string }) => f.group !== 'class');
    const file = path.join(dir(), 'p.json');
    await expect(savePlan({ plan, filePath: file }, { index, env: {} })).rejects.toThrow(
      /would not build .*class feat slot.*allow_incomplete/
    );
    const out = await savePlan(
      { plan, filePath: file, allow_incomplete: true },
      { index, env: {} }
    );
    expect(out.savedTo).toBe(file);
    expect(out.problems.length).toBeGreaterThan(0);
  });

  it('with DEMIPLANE_OUT, writes only under it (a ~ path in a container is refused)', async () => {
    const out = dir();
    const env = { DEMIPLANE_OUT: out, HOME: '/tmp' };
    await expect(
      savePlan({ plan: soldier(), filePath: path.join(out, 'sub', 'p.json') }, { index, env })
    ).resolves.toMatchObject({ savedTo: path.join(out, 'sub', 'p.json') });
    await expect(
      savePlan({ plan: soldier(), filePath: '~/x.json' }, { index, env })
    ).rejects.toThrow(new RegExp(`outside DEMIPLANE_OUT \\(${out}\\)`));
    await expect(
      savePlan({ plan: soldier(), filePath: `${out}/../escape.json` }, { index, env })
    ).rejects.toThrow(/outside DEMIPLANE_OUT/);
  });
});

describe('demiplane-save-portrait', () => {
  const avatar = 'https://demiplane-prod-app-avatar.s3.us-west-2.amazonaws.com/x.png';

  it('saves an image from the avatar host, with the Foundry path', async () => {
    const d = dir();
    const file = path.join(d, 'Data', 'portraits', 'a.png');
    const out = await savePortrait(
      { url: avatar, filePath: file },
      { fetchImpl: serve(PNG) as never, env: { FOUNDRY_DATA: d } }
    );
    expect(out).toEqual({
      savedTo: file,
      mimeType: 'image/png',
      bytes: PNG.length,
      foundryPath: 'portraits/a.png',
    });
    expect(readFileSync(file)).toEqual(PNG);
  });

  it('refuses other hosts, http, redirects away, non-images, a wrong extension, oversize', async () => {
    const file = () => path.join(dir(), 'a.png');
    const f = (body: string | Buffer, status = 200, headers = {}) => ({
      fetchImpl: serve(body, status, headers) as never,
    });
    await expect(
      savePortrait({ url: 'https://evil.example/x.png', filePath: file() }, f(PNG))
    ).rejects.toThrow(/Demiplane image hosts/);
    await expect(
      savePortrait({ url: avatar.replace('https', 'http'), filePath: file() }, f(PNG))
    ).rejects.toThrow(/https/);
    await expect(
      savePortrait(
        { url: avatar, filePath: file() },
        f('', 302, { location: 'https://evil.example/x.png' })
      )
    ).rejects.toThrow(/Refusing to fetch https:\/\/evil.example/);
    await expect(savePortrait({ url: avatar, filePath: file() }, f('<html>'))).rejects.toThrow(
      /not a PNG/
    );
    await expect(
      savePortrait({ url: avatar, filePath: path.join(dir(), 'a.jpg') }, f(PNG))
    ).rejects.toThrow(/image\/png; save it as \.png/);
    await expect(
      savePortrait(
        { url: avatar, filePath: file() },
        f(PNG, 200, { 'content-length': String(9 * 1024 * 1024) })
      )
    ).rejects.toThrow(/larger than 8 MB/);
  });
});

describe('demiplane-lookup', () => {
  it('finds by words, type, category and level', () => {
    const out = lookup({ query: 'quick repair', type: 'feat' }, index);
    expect(out.results[0]).toMatchObject({ slug: 'quick-repair', category: 'skill', level: 1 });
    const slot = lookup(
      { slot: { group: 'class', level: 1, class: 'operative' }, limit: 3 },
      index
    );
    expect(slot.total).toBe(7);
    expect(slot.results).toHaveLength(3);
    expect(slot.nextOffset).toBe(3);
    const rest = lookup(
      { slot: { group: 'class', level: 1, class: 'operative' }, offset: 3 },
      index
    );
    expect(rest.results.map(r => r.slug)).toHaveLength(4);
    expect(rest.nextOffset).toBeUndefined();
    const narrowed = lookup({ slot: { group: 'skill', level: 4 }, query: 'repair' }, index);
    expect(narrowed.results.map(r => r.slug)).toContain('quick-repair');
    expect(() => lookup({ slot: { group: 'class', level: 1 } }, index)).toThrow(/slot.class/);
    const class1 = lookup(
      { query: 'shot', type: 'feat', category: 'class', maxLevel: 1, limit: 100 },
      index
    );
    expect(class1.results.every(r => r.category === 'class' && (r.level ?? 0) <= 1)).toBe(true);
  });
});

describe('MCP server', () => {
  it('lists the four tools and answers a call', async () => {
    const record = fixtureRecord('mystic');
    const server = createServer({
      index: () => index,
      fetchImpl: serve(pageFor(record)) as never,
      env: {},
    });
    const client = new Client({ name: 'test', version: '0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    expect(client.getServerVersion()).toMatchObject({
      name: 'demiplane-foundry-mcp',
      version: VERSION,
    });
    const listed = (await client.listTools()).tools;
    const hints = Object.fromEntries(listed.map(t => [t.name, t.annotations]));
    // Honest hints: everything that can write is not read-only.
    expect(hints['demiplane-read-character']).toMatchObject({
      readOnlyHint: false,
      openWorldHint: true,
    });
    expect(hints['demiplane-save-plan']).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
    expect(hints['demiplane-save-portrait']).toMatchObject({
      readOnlyHint: false,
      openWorldHint: true,
    });
    expect(hints['demiplane-lookup']).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    const tools = listed.map(t => t.name).sort();
    expect(tools).toEqual([
      'demiplane-lookup',
      'demiplane-read-character',
      'demiplane-save-plan',
      'demiplane-save-portrait',
    ]);
    const result = await client.callTool({
      name: 'demiplane-read-character',
      arguments: { url: LINK(record.uuid) },
    });
    const text = (result.content as { type: string; text: string }[])[0].text;
    expect(JSON.parse(text).plan.spellcasting.spontaneous.tradition).toBe('divine');
    const error = await client.callTool({ name: 'demiplane-read-character', arguments: {} });
    expect(error.isError).toBe(true);
    await client.close();
  });

  it('VERSION matches package.json', () => {
    expect(JSON.parse(readFileSync('package.json', 'utf8')).version).toBe(VERSION);
  });
});
