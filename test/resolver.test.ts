import { describe, expect, it } from 'vitest';
import { loadIndex } from '../src/sf2e/index-loader.js';
import { Resolver } from '../src/sf2e/resolver.js';

const index = loadIndex({});

describe('Resolver', () => {
  const resolver = new Resolver(index, 'mystic');
  const slug = (r: ReturnType<Resolver['resolve']>) => ('slug' in r ? `${r.slug} (${r.step})` : r);

  it('takes an exact slug of the right kind', () => {
    expect(slug(resolver.resolve('class', 'mystic'))).toBe('mystic (exact)');
    expect(slug(resolver.resolve('item', 'laser-pistol'))).toBe('laser-pistol (exact)');
  });

  it('drops the remaster and Starfinder suffixes', () => {
    expect(slug(resolver.resolve('feat', 'glad-hand-rm'))).toBe('glad-hand (suffix)');
    expect(slug(resolver.resolve('ancestry', 'android-sf'))).toBe('android (suffix)');
    expect(slug(resolver.resolve('item', 'quilted-armor-sf'))).toBe('quilted-armor (suffix)');
  });

  it("drops the class's own suffix", () => {
    expect(slug(resolver.resolve('feat', 'cantrip-expansion-mystic'))).toBe(
      'cantrip-expansion (class suffix)'
    );
    expect(slug(resolver.resolve('class-feature', 'healing-mystic'))).toBe(
      'healing (class suffix)'
    );
  });

  it('falls back to the display name', () => {
    expect(slug(resolver.resolve('feat', 'no-such-slug', 'Glad-Hand'))).toBe('glad-hand (name)');
  });

  it('keeps kinds apart: a feat slug is no item', () => {
    expect(resolver.resolve('item', 'glad-hand-rm')).toEqual({ none: true });
  });

  it('reports what matches nothing', () => {
    expect(resolver.resolve('item', 'weapon-improvement-advanced')).toEqual({ none: true });
  });
});
