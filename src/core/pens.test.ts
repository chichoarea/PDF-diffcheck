import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from './params';
import { patternOf, pensOf } from './pens';
import type { StrokeEntity } from './strokes';

const P = DEFAULT_PARAMS.strokes;

const line = (x0: number, y0: number, x1: number, y1: number, width = 0.24, color = '#000000'): StrokeEntity => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width,
  color,
});
/** A level dashed line: dashes and gaps in turn, from x on. */
const dashed = (x: number, y: number, lengths: readonly number[], gap: number, width = 0.24): StrokeEntity => {
  const at: number[] = [];
  let end = 0;
  for (const length of lengths) {
    at.push(end, end + length);
    end += length + gap;
  }
  const length = end - gap;
  return { ...line(x, y, x + length, y, width), dashes: at.map((one) => one / length) };
};
const times = (n: number, length: number) => Array.from({ length: n }, () => length);
/** A drawing: thin lines, bold ones, and a few dashed ones. */
const drawing = (thin: number, bold: number) => [
  ...Array.from({ length: 40 }, (_, i) => line(0, i * 5, 100, i * 5, thin)),
  ...Array.from({ length: 10 }, (_, i) => line(i * 10, 300, i * 10, 400, bold)),
];

describe('patternOf', () => {
  it('is the longest dash between the first and the last, and the gap', () => {
    const of = (stroke: StrokeEntity) => {
      const { dash, gap } = patternOf(stroke)!;
      return [Math.round(dash * 100) / 100, Math.round(gap * 100) / 100];
    };
    expect(of(dashed(0, 0, [4, 3, 3, 3, 1], 1.5))).toEqual([3, 1.5]);
    expect(of(dashed(0, 0, [12, 3, 3, 12, 3, 3, 14], 1.5))).toEqual([12, 1.5]);
    expect(patternOf(line(0, 0, 10, 0))).toBeNull();
  });
});

describe('pensOf', () => {
  it('finds nothing where the lines are as wide as they were', () => {
    const pens = pensOf(drawing(0.24, 0.84), drawing(0.24, 0.84), P);
    expect([pens.widths, pens.dashes]).toEqual([false, false]);
    expect(pens.usual(0.24, 0.84, false)).toBe(false);
  });

  it('finds that the whole sheet was put out with other pens, and which became which', () => {
    const pens = pensOf(drawing(0.24, 0.84), drawing(0.375, 0.84), P);
    expect(pens.widths).toBe(true);
    expect(pens.usual(0.24, 0.375, false)).toBe(true);
    expect(pens.usual(0.84, 0.84, false)).toBe(true);
    expect(pens.usual(0.24, 0.84, false)).toBe(false);
  });

  it('takes a few lines drawn wider for what they are: lines drawn wider', () => {
    const older = drawing(0.24, 0.84);
    const newer = older.map((stroke, i) => (i < 6 ? { ...stroke, width: 0.84 } : stroke));
    expect(pensOf(older, newer, P).widths).toBe(false);
  });

  describe('where the lines of one pen only are a dot of the printer wider now', () => {
    /** Three hundred thin lines, and thirty of the walls: fewer than tell of a whole sheet. */
    const sheet = (thin: number, wall: number) => [
      ...Array.from({ length: 300 }, (_, i) => line((i % 20) * 6, Math.floor(i / 20) * 5, (i % 20) * 6 + 4, Math.floor(i / 20) * 5, thin)),
      ...Array.from({ length: 30 }, (_, i) => line(i * 10, 300, i * 10, 400, wall)),
    ];

    it('finds that pen, and says nothing of the others', () => {
      // With coarser dots 0.6 comes out as 0.72, and 0.36 as 0.48.
      for (const [was, now] of [[0.36, 0.48], [0.6, 0.72], [0.72, 0.6]] as const) {
        const pens = pensOf(sheet(0.24, was), sheet(0.24, now), P);
        expect([pens.widths, pens.whole]).toEqual([true, false]);
        expect(pens.usual(was, now, false)).toBe(true);
        expect(pens.usual(now, was, false)).toBe(false);
        expect(pens.usual(0.24, 0.36, false)).toBe(false);
      }
      // The whole sheet: then no width says anything.
      expect(pensOf(sheet(0.24, 0.6), sheet(0.36, 0.72), P).whole).toBe(true);
    });

    it('believes the same of a pen with a few lines then, and of no pen without', () => {
      const frame = (width: number) => [0, 1, 2, 3].map((k) => line(-20, 500 + k, 700, 500 + k, width));
      const pens = pensOf([...sheet(0.24, 0.6), ...frame(1.2)], [...sheet(0.24, 0.72), ...frame(1.32)], P);
      expect(pens.usual(1.2, 1.32, false)).toBe(true);
      expect(pensOf([...sheet(0.24, 0.6), ...frame(1.2)], [...sheet(0.24, 0.6), ...frame(1.32)], P).widths).toBe(false);
    });

    it('finds none where some of its lines are as they were, or where they are much wider: somebody drew them so', () => {
      const some = sheet(0.24, 0.72).map((stroke, i) => (i >= 324 ? { ...stroke, width: 0.6 } : stroke));
      expect(pensOf(sheet(0.24, 0.6), some, P).widths).toBe(false);
      expect(pensOf(sheet(0.24, 0.6), sheet(0.24, 1.2), P).widths).toBe(false);
    });
  });

  it('does not count lines that lie over one another: which became which is not known there', () => {
    const older = drawing(0.24, 0.84).flatMap((stroke) => [stroke, { ...stroke, width: 0.6 }]);
    const newer = drawing(0.24, 0.84).flatMap((stroke) => [stroke, { ...stroke, width: 1.2 }]);
    expect(pensOf(older, newer, P).widths).toBe(false);
  });

  it('finds that the lines of the whole sheet are dashed otherwise, and how', () => {
    // The ends of a dashed line are where its last dash is: they differ a little.
    const older = Array.from({ length: 6 }, (_, i) => dashed(0, i * 20, times(23, 3), 1.5));
    const newer = Array.from({ length: 6 }, (_, i) => dashed(0, i * 20, times(10, 8.7), 1.5));
    const pens = pensOf(older, newer, P);
    expect([pens.widths, pens.dashes]).toEqual([false, true]);
    // How long a dash of the other version is for a line dashed like this one.
    expect(pens.dashIn('new', patternOf(older[0]!)!).dash).toBeCloseTo(8.7);
    expect(pens.dashIn('old', patternOf(newer[0]!)!).dash).toBeCloseTo(3);
  });

  it('hears of lines that are not where they were from those who know them: the rules of a table set anew', () => {
    const rules = (width: number, dash: number, at: number) => [
      ...Array.from({ length: 30 }, (_, i) => line(0, at + i * 12, 400, at + i * 12, width)),
      dashed(0, at + 400, times(20, dash), 1.5, width),
    ];
    const [was, now] = [rules(0.24, 3, 0), rules(0.375, 8.7, 6)];
    const known = was.map((stroke, i) => [stroke, now[i]!] as const);
    // What else is on the sheet: too little to tell by itself.
    const [older, newer] = [[line(0, 500, 9, 500)], [line(0, 500, 9, 500, 0.375)]];
    expect(pensOf(older, newer, P).widths).toBe(false);
    const pens = pensOf(older, newer, P, known);
    expect([pens.widths, pens.dashes]).toEqual([true, true]);
    expect(pens.usual(0.24, 0.375, false)).toBe(true);
    expect(pens.dashIn('new', patternOf(was[30]!)!).dash).toBeCloseTo(8.7);
  });

  it('takes one line dashed otherwise for what it is', () => {
    const same = Array.from({ length: 6 }, (_, i) => dashed(0, i * 20, times(23, 3), 1.5));
    const newer = same.map((stroke, i) => (i === 2 ? dashed(0, 40, times(10, 8.7), 1.5) : stroke));
    expect(pensOf(same, newer, P).dashes).toBe(false);
  });
});
