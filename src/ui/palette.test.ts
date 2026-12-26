import { describe, expect, it } from 'vitest';
import { OVERLAY_COLORS, PALETTES } from '../core/overlay';
import css from './app.css?raw';
import { choosePalette, withPalette } from './palette';

describe('choosePalette', () => {
  it('takes the usual colours unless the address asks for the others', () => {
    expect(choosePalette('')).toBe('usual');
    expect(choosePalette('?lang=ja')).toBe('usual');
    expect(choosePalette('?lang=ja&colors=support')).toBe('support');
    expect(choosePalette('?colors=')).toBe('usual');
    expect(choosePalette('?colors=pink')).toBe('usual');
  });
});

describe('withPalette', () => {
  it('writes the choice into the address, and leaves the rest', () => {
    expect(withPalette('https://example.test/tool/?lang=ja#top', 'support')).toBe('https://example.test/tool/?lang=ja&colors=support#top');
  });

  it('takes it out again: the usual colours need no word', () => {
    expect(withPalette('https://example.test/tool/?lang=ja&colors=support', 'usual')).toBe('https://example.test/tool/?lang=ja');
    expect(withPalette('https://example.test/tool/', 'usual')).toBe('https://example.test/tool/');
  });
});

describe('the colours of the page', () => {
  const rules = {
    usual: css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {'))),
    support: css.slice(css.indexOf(":root[data-palette='support'] {"), css.indexOf('}', css.indexOf(":root[data-palette='support'] {"))),
  };
  const colour = (rule: string, name: string) => {
    const hex = new RegExp(`--${name}: #([0-9a-f]{6});`).exec(rule)?.[1];
    return hex && [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  };

  it('are those of the overlay picture: the squares that say what its colours mean', () => {
    for (const palette of PALETTES) {
      const of = (name: string) => colour(rules[palette], name) ?? colour(rules.usual, name);
      expect(of('added'), palette).toEqual(OVERLAY_COLORS[palette].newOnly);
      expect(of('removed'), palette).toEqual(OVERLAY_COLORS[palette].oldOnly);
    }
  });
});
