import { describe, expect, it } from 'vitest';
import type { RawText } from '../engine';
import { flowRuns } from '../flow/runs';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { cutAtRules } from './cut';
import { cellAt, findTables } from './grid';

const params = DEFAULT_PARAMS.tables;
const A4 = { width: 595, height: 842 };

const line = (x0: number, y0: number, x1: number, y1: number): VisibleStroke => ({ kind: 'line', pts: [x0, y0, x1, y1], width: 0.5, color: '#000000' });

/** A grid of rules: these across, these down. */
const grid = (xs: number[], ys: number[]) => [
  ...ys.map((y) => line(xs[0]!, y, xs.at(-1)!, y)),
  ...xs.map((x) => line(x, ys[0]!, x, ys.at(-1)!)),
];

/** A run of these pieces, each beginning at its x and 5 points a character wide, as one text: a space between any two. */
function run(y: number, ...pieces: [x: number, text: string][]): RawText {
  const [x, end] = [pieces[0]![0], pieces.at(-1)![0] + 5 * pieces.at(-1)![1].length];
  const at: number[] = [];
  for (const [from, text] of pieces) {
    if (at.length > 0) at.push(at.at(-1)! + 5);
    at.push(...[...text].map((_, n) => from + 5 * n));
  }
  return {
    str: pieces.map(([, text]) => text).join(' '),
    x,
    y: y + 9,
    bbox: { x, y, width: end - x, height: 10 },
    angle: 0,
    size: 10,
    order: 1,
    layerOn: true,
    clip: -1,
    invisible: false,
    edges: [...at.map((from) => (from - x) / (end - x)), 1],
  };
}

const XS = [50, 100, 150, 250];
const YS = [100, 120, 140, 160];
const HEAD = [run(105, [55, 'Post']), run(105, [105, 'Corner']), run(105, [155, 'Fixing'])];
const cut = (texts: RawText[]) => cutAtRules(texts, findTables(grid(XS, YS), flowRuns(texts, 0), 0, A4, params, true), params);

describe('cutAtRules', () => {
  it('cuts a run of text that goes on over a rule into the next cell, at the space the rule is in', () => {
    // What the file has in one go, or the engine took for one: the end of one cell and the start of the next.
    const texts = [...HEAD, run(125, [55, 'P1']), run(125, [140, '-'], [152, '1.00']), run(145, [55, 'P2'], [103, 'x'], [160, '0.90'])];
    const pieces = cut(texts)!;
    expect(pieces.map((text) => text.str)).toEqual(['Post', 'Corner', 'Fixing', 'P1', '-', '1.00', 'P2', 'x', '0.90']);
    expect(pieces.slice(0, 4)).toEqual(texts.slice(0, 4));
    expect(pieces[5]).toMatchObject({ x: 152, y: 134, size: 10, bbox: { x: 152, y: 125, width: 20, height: 10 } });
    expect(pieces[5]!.edges!.map((edge) => Math.round(edge * 1000))).toEqual([0, 250, 500, 750, 1000]);
    expect(pieces[4]!.bbox).toEqual({ x: 140, y: 125, width: 5, height: 10 });
    const [table] = findTables(grid(XS, YS), flowRuns(pieces, 0), 0, A4, params, true);
    expect([1, 2].map((row) => [0, 1, 2].map((column) => cellAt(table!, row, column).text))).toEqual([
      ['P1', '-', '1.00'],
      ['P2', 'x', '0.90'],
    ]);
  });

  it('cuts where the rule only touches the end of a word', () => {
    // The rule at 100 a point into the last letter: it is drawn there in one edition and a point further on in the other.
    expect(cut([...HEAD, run(125, [91, 'P1'], [110, 'x']), run(145, [55, 'P2'])])!.map((text) => text.str).slice(3)).toEqual(['P1', 'x', 'P2']);
  });

  it('leaves whole what no rule is in a space of: a word or a figure wider than its cell, a cell over several columns', () => {
    const wide = [...HEAD, run(125, [80, '12,345.67']), run(145, [55, 'P2'])];
    expect(cut(wide)).toBeNull();
    // Over the second and the third column no rule: the words are of one cell.
    const strokes = [...grid(XS, YS).filter(({ pts }) => pts[0] !== 150 || pts[2] !== 150), line(150, 100, 150, 120), line(150, 140, 150, 160)];
    const texts = [...HEAD, run(125, [55, 'P1']), run(125, [120, 'as'], [152, 'before']), run(145, [55, 'P2'])];
    expect(cutAtRules(texts, findTables(strokes, flowRuns(texts, 0), 0, A4, params, true), params)).toBeNull();
    // Nor where the engine does not know where its characters are, or it is turned.
    const { edges: _, ...unknown } = run(125, [140, '-'], [152, '1.00']);
    expect(cut([...HEAD, unknown, run(145, [55, 'P2'])])).toBeNull();
    expect(cut([...HEAD, { ...run(125, [140, '-'], [152, '1.00']), angle: 90 }, run(145, [55, 'P2'])])).toBeNull();
    // Beside the tables, and at their sides: over the one on the left, none on the right.
    expect(cut([...HEAD, run(125, [40, 'A'], [55, 'P1']), run(145, [155, '0.90'], [270, 'B'])])!.map((text) => text.str).slice(3)).toEqual(['A', 'P1', '0.90', 'B']);
    expect(cut([...HEAD, run(125, [55, 'P1']), run(300, [140, '-'], [152, '1.00'])])).toBeNull();
  });
});
