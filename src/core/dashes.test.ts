import { describe, expect, it } from 'vitest';
import { dashedLines, type Piece } from './dashes';
import { DEFAULT_PARAMS } from './params';

const P = DEFAULT_PARAMS.strokes;

const piece = (x0: number, y0: number, x1: number, y1: number): Piece => ({
  x0,
  y0,
  x1,
  y1,
  length: Math.hypot(x1 - x0, y1 - y0),
});
/** Dashes along a level line from x on: how long each is, with the same gap between them. */
const row = (x: number, y: number, lengths: readonly number[], gap: number): Piece[] => {
  const out: Piece[] = [];
  let at = x;
  for (const length of lengths) {
    out.push(piece(at, y, at + length, y));
    at += length + gap;
  }
  return out;
};
const times = (n: number, length: number) => Array.from({ length: n }, () => length);
/** What a printer driver does to a drawing: every end on the nearest of its dots. */
const onRaster = (pieces: readonly Piece[], step = 0.12): Piece[] =>
  pieces.map(({ x0, y0, x1, y1 }) => {
    const at = (v: number) => Math.round(v / step) * step;
    return piece(at(x0), at(y0), at(x1), at(y1));
  });
/** The same dashes along a slanted line from (x, y) on, towards (ux, uy). */
const slanted = (x: number, y: number, [ux, uy]: readonly [number, number], lengths: readonly number[], gap: number): Piece[] =>
  row(0, 0, lengths, gap).map(({ x0, x1 }) => piece(x + x0 * ux, y + x0 * uy, x + x1 * ux, y + x1 * uy));

const run = (pieces: readonly Piece[]) => dashedLines(pieces, P);
const r = (v: number) => Math.round(v * 100) / 100;
/** From where to where a dashed line goes, whichever end it was found from. */
const ends = ({ x0, y0, x1, y1 }: Piece) => {
  const [a, b] = [[r(x0), r(y0)], [r(x1), r(y1)]] as const;
  return a[0]! < b[0]! || (a[0] === b[0] && a[1]! <= b[1]!) ? [...a, ...b] : [...b, ...a];
};

describe('dashedLines', () => {
  it('takes dashes that lie along one line, evenly apart, for one line', () => {
    const { dashed, rest } = run(row(10, 50, times(6, 3), 1.5));
    expect(rest).toEqual([]);
    expect(dashed).toHaveLength(1);
    expect(ends(dashed[0]!.line)).toEqual([10, 50, 35.5, 50]);
    // Where each dash is, in points from the start.
    expect(dashed[0]!.dashes.map(r)).toEqual([0, 3, 4.5, 7.5, 9, 12, 13.5, 16.5, 18, 21, 22.5, 25.5]);
  });

  it('takes a chain line for one: long and short dashes, the same gap between them', () => {
    const { dashed, rest } = run(row(0, 0, [12, 3, 3, 12, 3, 3, 12], 1.5));
    expect(rest).toEqual([]);
    expect(dashed.map(({ line }) => ends(line))).toEqual([[0, 0, 57, 0]]);
  });

  it('lets the first and the last dash be of another length: a line ends where it ends', () => {
    const { dashed } = run(row(0, 0, [1.2, 3, 3, 3, 4.4], 1.5));
    expect(dashed.map(({ line }) => ends(line))).toEqual([[0, 0, 20.6, 0]]);
    // Where a gap would have come at the end, two dashes are drawn as one.
    expect(run(row(0, 0, [7.4, 3, 3, 3, 3], 1.5)).dashed.map(({ line }) => ends(line))).toEqual([[0, 0, 25.4, 0]]);
    // What is longer than that is a line of its own.
    const wall = piece(-20, 0, -1.5, 0);
    expect(run([wall, ...row(0, 0, [3, 3, 3, 3], 1.5)])).toMatchObject({ dashed: [{ line: { x0: 0, x1: 16.5 } }], rest: [wall] });
  });

  it('reads dashes a printer driver put on its dots, slanted ones too', () => {
    const direction = [Math.cos(0.7), Math.sin(0.7)] as const;
    const { dashed, rest } = run(onRaster(slanted(100, 100, direction, [11.4, 2.8, 2.8, 11.4, 2.8, 2.8, 11.4], 1.44)));
    expect(rest).toEqual([]);
    expect(dashed).toHaveLength(1);
    const { dashed: short } = run(onRaster(slanted(100, 100, [Math.cos(1.2), Math.sin(1.2)], times(40, 0.84), 0.84)));
    expect(short).toHaveLength(1);
    expect(short[0]!.dashes).toHaveLength(80);
  });

  it('reads a line that is all but plumb, whichever way each dash was turned', () => {
    // x goes back by a dot now and then: a dash there starts at its lower end.
    const pieces = onRaster(slanted(100, 100, [-0.01, Math.sqrt(1 - 0.0001)], times(30, 2.88), 1.44));
    const turned = pieces.map((one) => (one.x1 < one.x0 ? piece(one.x1, one.y1, one.x0, one.y0) : one));
    const { dashed, rest } = run(turned);
    expect(rest).toEqual([]);
    expect(dashed).toHaveLength(1);
  });

  it('gives a dashed line the ends it has, in the order of a line drawn through', () => {
    const { dashed } = run(row(10, 50, times(6, 3), 1.5).reverse());
    expect([dashed[0]!.line.x0, dashed[0]!.line.x1]).toEqual([10, 35.5]);
  });

  it('leaves a line drawn through along a dashed one, and lines that are none of its dashes', () => {
    // A wall drawn over a grid line: the dashes go on under it.
    const wall = piece(20.3, 50, 90.4, 50);
    const across = piece(40, 0, 40, 100);
    const { dashed, rest } = run([...row(0, 50, times(30, 3), 1.5), wall, across]);
    expect(dashed.map(({ line }) => ends(line))).toEqual([[0, 50, 133.5, 50]]);
    expect(rest).toEqual([wall, across]);
  });

  it('tells two dashed lines that lie over one another apart', () => {
    // Two edges drawn along the same line, each with dashes from its own start.
    const { dashed, rest } = run([...row(0, 0, times(30, 3), 1.5), ...row(31, 0, times(12, 3), 1.5)]);
    expect(rest).toEqual([]);
    expect(dashed.map(({ line }) => ends(line)).sort((a, b) => a[0]! - b[0]!)).toEqual([
      [0, 0, 133.5, 0],
      [31, 0, 83.5, 0],
    ]);
  });

  it('takes a dash drawn twice for one', () => {
    const { dashed, rest } = run([...row(0, 0, times(6, 3), 1.5), ...row(0, 0, times(6, 3), 1.5)]);
    expect(rest).toEqual([]);
    expect(dashed).toHaveLength(1);
  });

  it('ends a dashed line where a dash is missing', () => {
    const dashes = row(0, 0, times(12, 3), 1.5);
    dashes.splice(5, 1);
    const { dashed } = run(dashes);
    expect(dashed.map(({ line }) => ends(line)).sort((a, b) => a[0]! - b[0]!)).toEqual([
      [0, 0, 21, 0],
      [27, 0, 52.5, 0],
    ]);
  });

  it('is no dashed line: two pieces, pieces unevenly apart, or of all lengths', () => {
    const two = row(0, 0, times(2, 3), 1.5);
    expect(run(two)).toEqual({ dashed: [], rest: two });
    const uneven = [piece(0, 0, 3, 0), piece(4, 0, 7, 0), piece(10, 0, 13, 0), piece(14.5, 0, 17.5, 0), piece(21, 0, 24, 0)];
    expect(run(uneven).dashed).toEqual([]);
    // The tops of boxes of one row, a list of words underlined: even gaps alone do not make dashes.
    const words = row(0, 0, [20, 11, 31, 16, 25, 40], 5);
    expect(run(words).dashed).toEqual([]);
  });

  it('is no dashed line: pieces further apart than the dashes of a drawing are', () => {
    expect(run(row(0, 0, times(5, 60), 30)).dashed).toEqual([]);
  });

  it('is no dashed line: the pieces of an arc', () => {
    const arc: Piece[] = [];
    for (let i = 0; i < 40; i++) {
      const [a, b] = [(i * 0.09), (i * 0.09) + 0.06];
      arc.push(piece(50 * Math.cos(a), 50 * Math.sin(a), 50 * Math.cos(b), 50 * Math.sin(b)));
    }
    expect(run(arc)).toEqual({ dashed: [], rest: arc });
  });

  it('does not depend on the order the dashes came in', () => {
    const pieces = [...row(0, 0, times(9, 3), 1.5), ...row(4, 12, [12, 3, 12, 3, 12], 1.5), piece(0, 0, 0, 40)];
    const sorted = (list: ReturnType<typeof run>) => list.dashed.map(({ line }) => ends(line)).sort((a, b) => a[1]! - b[1]!);
    expect(sorted(run([...pieces].reverse()))).toEqual(sorted(run(pieces)));
  });

  it('finds the dashes among thousands of lines, quickly', () => {
    const pieces: Piece[] = [];
    for (let k = 0; k < 300; k++) pieces.push(...row(k % 7, k * 2.7, times(100, 0.84), 0.84));
    const started = performance.now();
    const { dashed, rest } = run(onRaster(pieces));
    expect(performance.now() - started).toBeLessThan(4000);
    expect(rest).toEqual([]);
    expect(dashed).toHaveLength(300);
  });
});
