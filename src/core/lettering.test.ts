import { describe, expect, it } from 'vitest';
import type { NotedText, PageContent, RawPath, RawText, Subpath } from './engine';
import { mistaken } from './lettering';
import { DEFAULT_PARAMS } from './params';
import { uniform } from './registration';
import { resolveVisibility } from './visibility';

// Text whose letters are drawn. Every letter here is a stroke down and one to
// the side, 4 pt wide and 8 pt high, 6 pt from one to the next: which letter it
// is, is in how long its foot is.

const pen = (width = 0.5, color = '#000000') => ({ width, color, alpha: 1, dash: [], dashPhase: 0 });
const penned = (order: number, subpaths: Subpath[], over: Partial<RawPath> = {}): RawPath => ({ subpaths, stroke: pen(), fill: null, order, layerOn: true, clip: -1, ...over });
const drawn = (str: string, x: number, y: number, up = false): Subpath[] =>
  [...str].flatMap((letter, n) => {
    if (letter === ' ') return [];
    const foot = 1 + (letter.codePointAt(0)! % 13) / 4;
    const at = (px: number, py: number): [number, number] => (up ? [x + 8 - py, y - 6 * n - px] : [x + 6 * n + px, y + 8 - py]);
    return [[[...at(0, 8), ...at(0, 0)]], [[...at(0, 0), ...at(foot, 0)]]];
  });
/** Text that is not painted, over letters from (x, y) on: a little below them, as programs put it. */
const under = (str: string, x: number, y: number, over: Partial<RawText> = {}): RawText => ({
  str, x, y: y + 8, bbox: { x, y: y + 2, width: str.length * 6, height: 8 }, angle: 0, size: 8, invisible: true, order: 0, layerOn: true, clip: -1, ...over,
});
const note = (str: string, x: number, y: number, width = str.length * 6, height = 8): NotedText => ({ str, bbox: { x: Math.floor(x - 1.5), y: Math.floor(y - 1.5), width: Math.ceil(width + 3), height: Math.ceil(height + 3) } });
const page = (content: Partial<PageContent>): PageContent => ({ texts: [], paths: [], clips: [], unplacedTexts: 0, images: [], ...content });
const NOTHING = new Set<never>();
const read = (content: PageContent, isPicture = false) => resolveVisibility(content, DEFAULT_PARAMS.visibility, { unread: NOTHING, isPicture });
const told = (content: PageContent, isPicture = false) => {
  const { texts, strokes } = read(content, isPicture);
  return { texts: texts.map(({ str }) => str), strokes: strokes.length };
};
const across: Subpath = [[0, 54, 400, 54]];

describe('text whose letters are drawn', () => {
  it('is read by the text under it that is not painted, where that is asked for', () => {
    const content = page({ texts: [under('A-101', 50, 50)], paths: [penned(1, drawn('A-101', 50, 50)), penned(2, [across])] });
    expect(told(content)).toEqual({ texts: ['A-101'], strokes: 1 });
    expect(read(content).texts[0]!.bbox).toEqual({ x: 49.75, y: 49.75, width: 28, height: 8.5 });
    const seen = resolveVisibility(content, DEFAULT_PARAMS.visibility);
    expect([seen.texts.length, seen.strokes.length, seen.lettered.length]).toEqual([0, 11, 0]);
  });

  it('is read by what AutoCAD notes of it, level or running up', () => {
    const paths = [penned(1, drawn('SECTION', 50, 50)), penned(2, drawn('GRID 4', 200, 150, true)), penned(3, [across])];
    const { texts, strokes } = read(page({ noted: [note('SECTION', 50, 50), note('GRID 4', 200, 114, 8, 36)], paths }));
    expect(texts.map(({ str, angle, size }) => [str, angle, Math.round(size)])).toEqual([['GRID 4', -90, 8], ['SECTION', 0, 8]]);
    expect(strokes).toHaveLength(1);
  });

  it('takes a note of several lines for one text, as large as one of its lines', () => {
    const paths = [penned(1, [...drawn('FIELD VERIFY', 50, 50), ...drawn('ALL OF THESE', 50, 64), ...drawn('DIMENSIONS', 50, 78)])];
    const [text] = read(page({ noted: [note('FIELD VERIFY ALL OF THESE DIMENSIONS', 50, 50, 72, 36)], paths })).texts;
    expect([text!.angle, Math.round(text!.size), text!.whole]).toEqual([0, 8, true]);
  });

  it('is as large as its letters mostly are, whatever a bracket or a fraction reaches out', () => {
    const paths = [penned(1, [...drawn('PLATE', 50, 50), [[84, 46, 84, 62]]])];
    const [text] = read(page({ noted: [note('PLATE)', 50, 47, 36, 14)], paths })).texts;
    expect([Math.round(text!.size), Math.round(text!.bbox.height)]).toEqual([8, 17]);
  });

  it('has the letters that lie in its line, also those that reach into the box of the next one', () => {
    // What is under the stroke of a fraction ends below the top of the next line.
    const under: Subpath = [[80, 57, 80, 61]];
    const paths = [penned(1, [...drawn('PLATE', 50, 50), under, ...drawn('WELD', 50, 64)])];
    const content = page({ noted: [note('PLATE 2', 50, 50, 40, 10), note('WELD', 50, 58, 34, 14)], paths });
    const { lettered } = read(content);
    expect(lettered.find(({ text }) => text.str === 'PLATE 2')!.letters).toContain(under);
    expect(lettered.find(({ text }) => text.str === 'WELD')!.letters).toHaveLength(8);
  });

  it('is not read where nothing is drawn in its place, or only lines that go through it', () => {
    expect(told(page({ texts: [under('A-101', 50, 50)], noted: [note('RC', 50, 90)], paths: [penned(1, [across, [[0, 94, 400, 94]]])] }))).toEqual({ texts: [], strokes: 2 });
  });

  it('is not read where a slanted note has a box that is mostly of other things', () => {
    const slope: Subpath[] = Array.from({ length: 12 }, (_, n) => [[50 + 4 * n, 100 - 4 * n, 53 + 4 * n, 97 - 4 * n]]);
    expect(told(page({ noted: [note('EDGE OF SLAB', 50, 50, 50, 52)], paths: [penned(1, slope)] })).texts).toEqual([]);
  });

  it('is not read where letters are drawn for only a few of the texts that are not painted', () => {
    const names = ['R12', 'C7', 'U3', 'R14'].map((str, n) => under(str, 50, 100 + 20 * n));
    const content = page({ texts: [under('A-101', 50, 50), ...names], paths: [penned(1, drawn('A-101', 50, 50))] });
    expect(told(content)).toEqual({ texts: [], strokes: 10 });
  });

  it('is not read on a scan: there it is what a machine made of it', () => {
    const content = page({ texts: [under('A-101', 50, 50)], paths: [penned(1, drawn('A-101', 50, 50))] });
    expect(told(content, true)).toEqual({ texts: [], strokes: 10 });
  });

  it('is not read where a fill hides it, nor twice where it is written there as well', () => {
    const cover: RawPath = { subpaths: [[[40, 40, 100, 40], [100, 40, 100, 70], [100, 70, 40, 70], [40, 70, 40, 40]]], stroke: null, fill: { color: '#ffffff', alpha: 1, evenOdd: false }, order: 5, layerOn: true, clip: -1 };
    expect(told(page({ noted: [note('A-101', 50, 50)], paths: [penned(1, drawn('A-101', 50, 50)), cover] }))).toEqual({ texts: [], strokes: 0 });
    const painted = under('A-101', 50, 48, { invisible: false });
    expect(told(page({ texts: [painted], noted: [note('A-101', 50, 50)], paths: [penned(1, drawn('A-101', 50, 50))] })).texts).toEqual(['A-101']);
  });
});

describe('what the letters say against it', () => {
  const sheetOf = (content: PageContent) => ({ content, ...read(content) });
  const without = (older: PageContent, newer: PageContent) => {
    const { old, new: now, widths } = mistaken(sheetOf(older), sheetOf(newer), uniform({ scale: 1, dx: 0, dy: 0 }), DEFAULT_PARAMS);
    return { old: [...old].map(({ str }) => str), new: [...now].map(({ str }) => str), widths };
  };
  /** Texts one below the other: what is drawn, and what is noted of it if that is something else, or null. */
  const list = (rows: [string, (string | null)?][], over: Partial<RawPath> = {}, x = 50) =>
    page({
      noted: rows.flatMap(([str, says = str], n) => (says === null ? [] : [{ ...note(str, x, 50 + 20 * n), str: says }])),
      paths: rows.map(([str], n) => penned(n, drawn(str, x, 50 + 20 * n), over)),
    });
  const NONE = { old: [], new: [], widths: false };

  it('is nothing where both are the same, or one was changed, moved, added or taken away', () => {
    expect(without(list([['A-101'], ['RC 200']]), list([['A-101'], ['RC 250']]))).toEqual(NONE);
    expect(without(list([['A-101'], ['RC 200']]), list([['A-101']]))).toEqual(NONE);
    expect(without(list([['A-101'], ['RC 200']]), list([['A-101'], ['RC 200']], {}, 200))).toEqual(NONE);
  });

  it('is what a note leaves out: two that read the same and are drawn otherwise, in one place or not', () => {
    const [was, now] = [['PL 1/2 X 7', 'PL X 7'], ['PL 5/8 X 7', 'PL X 7']] as [string, string][];
    expect(without(list([['A-101'], was!]), list([['A-101'], now!]))).toEqual({ old: ['PL X 7'], new: ['PL X 7'], widths: false });
    expect(without(list([was!]), list([now!], {}, 200))).toEqual({ old: ['PL X 7'], new: ['PL X 7'], widths: false });
  });

  it('is what one sheet says of letters the other says nothing of, the same or changed ones', () => {
    expect(without(list([['A-101'], ['RC 200']]), list([['A-101'], ['RC 200', null]]))).toEqual({ old: ['RC 200'], new: [], widths: false });
    expect(without(list([['A-101'], ['RC 250', null]]), list([['A-101'], ['RC 200']]))).toEqual({ old: [], new: ['RC 200'], widths: false });
    // …and all of it, where the other says nothing at all, or next to nothing.
    const other = list([['A-101', null], ['RC 200', null], ['RC 300', null]]);
    const some = list([['A-101'], ['RC 200'], ['RC 300'], ['GRID']]);
    const titled = (sheet: PageContent) => ({ ...sheet, texts: [under('TITLE', 300, 300)], paths: [...sheet.paths, penned(9, drawn('TITLE', 300, 300))] });
    expect(without(titled(some), titled(other)).old).toEqual(['A-101', 'RC 200', 'RC 300', 'GRID']);
    expect(without(list([['A-101'], ['RC 200']]), list([['A-101', null]]))).toEqual({ old: ['A-101', 'RC 200'], new: [], widths: false });
  });

  it('is the same letters that are said to be something else', () => {
    expect(without(list([['A-101'], ['RC 200']]), list([['A-101'], ['RC 200', 'RC 2OO']]))).toEqual({ old: ['RC 200'], new: ['RC 2OO'], widths: false });
  });

  it('is another pen, but not where the whole sheet was put out with other pens', () => {
    const rows = Array.from({ length: 24 }, (_, n): [string] => [`NOTE ${n}`]);
    const one = list(rows);
    one.paths[3] = { ...one.paths[3]!, stroke: pen(1) };
    expect(without(list(rows), one)).toEqual({ old: ['NOTE 3'], new: ['NOTE 3'], widths: false });
    expect(without(list(rows), list(rows, { stroke: pen(1) }))).toEqual({ old: [], new: [], widths: true });
  });
});
