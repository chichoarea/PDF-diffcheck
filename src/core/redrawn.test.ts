import { describe, expect, it } from 'vitest';
import type { PageContent, RawPath, RawText, Subpath } from './engine';
import { DEFAULT_PARAMS } from './params';
import { resolveVisibility } from './visibility';

// Text under a sheet that is drawn again on top of it, judged as part of what
// can be seen on the page. Letters are 6 pt wide and 10 pt high here.

const box = (x: number, y: number, w: number, h: number): Subpath => [
  [x, y, x + w, y],
  [x + w, y, x + w, y + h],
  [x + w, y + h, x, y + h],
  [x, y + h, x, y],
];
const text = (str: string, x: number, y: number, order: number, over: Partial<RawText> = {}): RawText => ({
  str, x, y: y + 8, bbox: { x, y, width: str.length * 6, height: 10 }, angle: 0, size: 10, invisible: false,
  edges: Array.from({ length: str.length + 1 }, (_, n) => n / str.length), order, layerOn: true, clip: -1, ...over,
});
const filled = (order: number, subpaths: Subpath[], color = '#000000', over: Partial<RawPath> = {}): RawPath => ({
  subpaths, stroke: null, fill: { color, alpha: 1, evenOdd: false }, order, layerOn: true, clip: -1, ...over,
});
/** The outlines of a text's letters: a tall one and a dot beside its foot, each in the place of its letter. */
const letters = ({ str, bbox }: RawText, order: number, over: Partial<RawPath> = {}): RawPath =>
  filled(order, [...str].flatMap((letter, n) => (letter === ' ' ? [] : [box(bbox.x + 6 * n + 0.8, bbox.y + 1, 3.5, 7), box(bbox.x + 6 * n + 4.6, bbox.y + 7, 0.8, 1)])), '#000000', over);
const sheet = (order: number) => filled(order, [box(0, 0, 800, 600)], '#ffffff');

const see = (content: Partial<PageContent>) => {
  const seen = resolveVisibility({ texts: [], paths: [], clips: [], unplacedTexts: 0, images: [], ...content }, DEFAULT_PARAMS.visibility);
  return { texts: seen.texts.map(({ str }) => str), strokes: seen.strokes.length, hidden: seen.hidden.texts };
};
const three = [text('A-101', 50, 50, 0), text('2 400', 200, 50, 1), text('RC', 300, 90, 2)];

describe('text under a sheet, drawn again on top of it', () => {
  it('is seen, and its letters are no lines', () => {
    const paths = [sheet(3), ...three.map((one, n) => letters(one, 4 + n))];
    expect(see({ texts: three, paths })).toEqual({ texts: ['A-101', '2 400', 'RC'], strokes: 0, hidden: 0 });
  });

  it('hides no line under its letters, as text does not', () => {
    const line: RawPath = { subpaths: [[[0, 55, 800, 55]]], stroke: { width: 0.5, color: '#000000', alpha: 1, dash: [], dashPhase: 0 }, fill: null, order: 4, layerOn: true, clip: -1 };
    const paths = [sheet(3), line, ...three.map((one, n) => letters(one, 5 + n))];
    expect(see({ texts: three, paths })).toEqual({ texts: ['A-101', '2 400', 'RC'], strokes: 1, hidden: 0 });
  });

  it('leaves the lines that go through it lines, however short the pieces they are drawn in', () => {
    const pen = (width: number) => ({ width, color: '#000000', alpha: 1, dash: [], dashPhase: 0 });
    const lines = (order: number, y: number, width: number): RawPath => ({ subpaths: Array.from({ length: 60 }, (_, n) => [[45 + n, y, 46 + n, y]]), stroke: pen(width), fill: null, order, layerOn: true, clip: -1 });
    const paths = [sheet(3), ...three.map((one, n) => letters(one, 4 + n)), lines(9, 55, 0.5)];
    expect(see({ texts: three, paths })).toEqual({ texts: ['A-101', '2 400', 'RC'], strokes: 60, hidden: 0 });
    // Letters drawn with a pen, too: they are the ones of one pen.
    const penned = three.map((one, n) => ({ ...letters(one, 4 + n), stroke: pen(0.3), fill: null }));
    expect(see({ texts: three, paths: [sheet(3), ...penned] }).strokes).toBe(0);
    expect(see({ texts: three, paths: [sheet(3), ...penned, { ...lines(9, 55, 0.5), subpaths: lines(9, 55, 0.5).subpaths.slice(5, 11) }] }).strokes).toBe(6);
  });

  it('is not seen where nothing is drawn over the sheet, or something else is', () => {
    expect(see({ texts: three, paths: [sheet(3)] }).texts).toEqual([]);
    // Lines across, and a letter far too large.
    const other = filled(4, [box(0, 54, 800, 1), box(0, 94, 800, 1), box(48, 40, 30, 40)]);
    expect(see({ texts: three, paths: [sheet(3), other] }).texts).toEqual([]);
  });

  it('leaves out the one that was covered before the sheet was laid', () => {
    const many = Array.from({ length: 12 }, (_, n) => text(`N-${n + 10}`, 50, 40 + 20 * n, n));
    const paths = [sheet(12), ...many.slice(0, -1).map((one, n) => letters(one, 13 + n))];
    expect(see({ texts: many, paths })).toMatchObject({ texts: many.slice(0, -1).map(({ str }) => str), hidden: 1 });
  });

  it('does not take a patch over an old value for a sheet, whatever is drawn on it', () => {
    // The new value is drawn as outlines, as wide as the old one.
    const patch = filled(3, [box(195, 45, 40, 20)], '#ffffff');
    expect(see({ texts: three, paths: [patch, letters(three[1]!, 4)] }).texts).toEqual(['A-101', 'RC']);
  });

  it('is hidden again where a patch is laid over its letters', () => {
    const many = Array.from({ length: 12 }, (_, n) => text(`N-${n + 10}`, 50, 40 + 20 * n, n));
    const patch = filled(40, [box(45, 35, 40, 20)], '#ffffff');
    const paths = [sheet(12), ...many.map((one, n) => letters(one, 13 + n)), patch];
    expect(see({ texts: many, paths }).texts).toEqual(many.slice(1).map(({ str }) => str));
  });

  it('does not count letters on a layer that is off, or cut away', () => {
    expect(see({ texts: three, paths: [sheet(3), ...three.map((one, n) => letters(one, 4 + n, { layerOn: false }))] }).texts).toEqual([]);
    const clips = [{ parent: -1, subpaths: [box(700, 500, 10, 10)], evenOdd: false }];
    expect(see({ texts: three, paths: [sheet(3), ...three.map((one, n) => letters(one, 4 + n, { clip: 0 }))], clips }).texts).toEqual([]);
  });

  it('takes a letter that fills its place for a letter, not for a patch', () => {
    const block = [text('■', 50, 50, 0), text('A', 90, 50, 1)];
    const paths = [sheet(2), filled(3, [box(50.2, 50.2, 5.6, 9.6)]), letters(block[1]!, 4)];
    expect(see({ texts: block, paths }).texts).toEqual(['■', 'A']);
    // …but a patch no larger than its text covers it.
    expect(see({ texts: [block[0]!], paths: [filled(3, [box(50.2, 50.2, 5.6, 9.6)], '#ffffff')] }).texts).toEqual([]);
  });

  it('reads letters that run up the page, and ones whose places are not known', () => {
    const upright: RawText = { ...text('1350', 0, 0, 0), bbox: { x: 100, y: 200, width: 10, height: 24 }, angle: -90 };
    const drawn = filled(3, [0, 1, 2, 3].map((n) => box(101, 200 + 6 * n + 0.8, 7, 3.5)));
    const { edges: _, ...plain } = text('AB12', 300, 200, 1);
    expect(see({ texts: [upright, plain], paths: [sheet(2), drawn, letters(plain, 4)] }).texts).toEqual(['1350', 'AB12']);
  });
});
