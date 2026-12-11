import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pageFor } from './helpers/page.js';
import { describe, expect, it, vi } from 'vitest';
import { fetchSheet } from '../src/demiplane/fetch.js';
import { findRecord, flightStream, recordFromPage } from '../src/demiplane/flight.js';
import { RecordView, tabula, type DemiplaneRecord } from '../src/demiplane/record.js';
import { parseSheetUrl } from '../src/demiplane/url.js';

const fixture = JSON.parse(
  readFileSync(path.join(__dirname, 'fixtures/records/mystic.json'), 'utf8')
) as DemiplaneRecord;

describe('parseSheetUrl', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  it('normalises a sheet link', () => {
    expect(
      parseSheetUrl(
        ` https://app.demiplane.com/nexus/Starfinder2e/character-sheet/${id.toUpperCase()}/?tab=1 `
      )
    ).toEqual({
      nexus: 'starfinder2e',
      characterId: id,
      url: `https://app.demiplane.com/nexus/starfinder2e/character-sheet/${id}`,
    });
  });
  it('refuses other hosts, plain http and other games', () => {
    expect(() =>
      parseSheetUrl(`http://app.demiplane.com/nexus/starfinder2e/character-sheet/${id}`)
    ).toThrow(/Not a Demiplane/);
    expect(() =>
      parseSheetUrl(`https://evil.example/nexus/starfinder2e/character-sheet/${id}`)
    ).toThrow(/Not a Demiplane/);
    expect(() =>
      parseSheetUrl(`https://app.demiplane.com/nexus/pathfinder2e/character-sheet/${id}`)
    ).toThrow(/only knows Starfinder 2e/);
    expect(() =>
      parseSheetUrl('https://app.demiplane.com/nexus/starfinder2e/character-sheet/123')
    ).toThrow();
  });
});

describe('flight extraction', () => {
  it('finds the record in a chunked page', () => {
    const html = pageFor(fixture);
    expect(flightStream(html)).toContain('"uuid":"');
    const record = recordFromPage(html, fixture.uuid);
    expect(record).toEqual(fixture);
  });

  it('skips objects that only mention the id', () => {
    const stream = `{"ref":{"uuid":"${fixture.uuid}"}} ${JSON.stringify(fixture)}`;
    expect(findRecord(stream, fixture.uuid)?.data.engines.length).toBe(fixture.data.engines.length);
  });

  it('says why when there is no record', () => {
    expect(() => recordFromPage('<html></html>', fixture.uuid)).toThrow(/no Demiplane sheet data/);
    expect(() => recordFromPage(pageFor(fixture), '00000000-0000-4000-8000-00000000ffff')).toThrow(
      /private or removed/
    );
  });

  // The real page of a shared sheet, kept outside the repository (it is a player's data).
  const page = process.env.DEMIPLANE_PAGE;
  it.runIf(page && existsSync(page))(
    'reads a real captured page (DEMIPLANE_PAGE, DEMIPLANE_PAGE_ID)',
    () => {
      const record = recordFromPage(readFileSync(page!, 'utf8'), process.env.DEMIPLANE_PAGE_ID!);
      expect(record.data.engines.length).toBeGreaterThan(50);
    }
  );
});

describe('RecordView', () => {
  const view = new RecordView(fixture);
  it('indexes engines and sheet values', () => {
    expect(view.ofKind('class').map(c => c.slug)).toEqual(['mystic']);
    expect(view.number('character_level')).toBe(4);
    expect(view.text('character_name')).toBe('Test Mystic');
    expect(tabula('tabula/class-feature/healing-mystic.eng')).toEqual({
      kind: 'class-feature',
      slug: 'healing-mystic',
    });
  });
});

describe('fetchSheet', () => {
  const link = `https://app.demiplane.com/nexus/starfinder2e/character-sheet/${fixture.uuid}`;

  it('makes one anonymous GET and reads the record', async () => {
    const fetchImpl = vi.fn(async () => new Response(pageFor(fixture), { status: 200 }));
    const { record } = await fetchSheet(link, fetchImpl as unknown as typeof fetch);
    expect(record.uuid).toBe(fixture.uuid);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const init = (fetchImpl.mock.calls[0] as unknown as [URL, RequestInit])[1];
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('manual');
    expect(JSON.stringify(init.headers)).not.toMatch(/cookie|authorization/i);
  });

  it('follows a redirect only within app.demiplane.com', async () => {
    const away = vi.fn(
      async () =>
        new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } })
    );
    await expect(fetchSheet(link, away as unknown as typeof fetch)).rejects.toThrow(/Refusing/);
    let n = 0;
    const within = vi.fn(async () =>
      n++ === 0
        ? new Response(null, { status: 301, headers: { location: `${link}/` } })
        : new Response(pageFor(fixture), { status: 200 })
    );
    await expect(fetchSheet(link, within as unknown as typeof fetch)).resolves.toBeTruthy();
  });

  it('explains a missing sheet', async () => {
    const missing = vi.fn(async () => new Response('nope', { status: 404 }));
    await expect(fetchSheet(link, missing as unknown as typeof fetch)).rejects.toThrow(/HTTP 404/);
  });
});
