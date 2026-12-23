import { describe, expect, it } from 'vitest';
import type { PageContent, RawPath, Subpath } from './engine';
import { DEFAULT_PARAMS } from './params';
import { normalizeStrokes, strokeBounds } from './strokes';
import { resolveVisibility, type VisibleStroke } from './visibility';

const P = DEFAULT_PARAMS.strokes;

const line = (x0: number, y0: number, x1: number, y1: number, width = 0.5, color = '#000000'): VisibleStroke => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width,
  color,
});

const pts = (strokes: VisibleStroke[]) => normalizeStrokes(strokes, P).map((s) => s.pts);

describe('normalizeStrokes', () => {
  it('gives a line a direction that does not depend on how it was drawn', () => {
    expect(pts([line(100, 10, 0, 10)])).toEqual([[0, 10, 100, 10]]);
    expect(pts([line(5, 80, 5, 20)])).toEqual([[5, 20, 5, 80]]);
  });

  it('joins collinear pieces that meet end to end', () => {
    expect(pts([line(0, 10, 40, 10), line(40, 10, 100, 10)])).toEqual([[0, 10, 100, 10]]);
  });

  it('joins collinear pieces that overlap, and swallows a duplicate', () => {
    expect(pts([line(0, 10, 60, 10), line(40, 10, 100, 10), line(0, 10, 60, 10)])).toEqual([
      [0, 10, 100, 10],
    ]);
  });

  it('says how much of a line is drawn over itself: its edges come out darker there', () => {
    const over = (strokes: VisibleStroke[]) => normalizeStrokes(strokes, P).map((s) => s.over);
    expect(over([line(0, 10, 100, 10)])).toEqual([undefined]);
    expect(over([line(0, 10, 100, 10), line(0, 10, 100, 10)])).toEqual([100]);
    expect(over([line(0, 10, 60, 10), line(40, 10, 100, 10)])).toEqual([20]);
    // End to end, it is not.
    expect(over([line(0, 10, 40, 10), line(40, 10, 100, 10)])).toEqual([undefined]);
    const curve: VisibleStroke = { kind: 'curve', pts: [0, 0, 0, 5, 5, 10, 10, 10], width: 0.5, color: '#000000' };
    expect(over([curve])).toEqual([undefined]);
    expect(over([curve, curve])[0]).toBeGreaterThan(10);
    const dashes = [0, 6, 12, 18].map((x) => line(x, 10, x + 4, 10));
    expect(over(dashes)).toEqual([undefined]);
    expect(over([...dashes, ...dashes])).toEqual([16]);
  });

  it('joins a chain given in any order', () => {
    const pieces = [line(60, 10, 100, 10), line(0, 10, 30, 10), line(30, 10, 60, 10)];
    expect(pts(pieces)).toEqual([[0, 10, 100, 10]]);
    expect(pts([...pieces].reverse())).toEqual([[0, 10, 100, 10]]);
  });

  it('joins slanted pieces', () => {
    expect(pts([line(0, 0, 30, 40), line(30, 40, 60, 80)])).toEqual([[0, 0, 60, 80]]);
  });

  it('keeps dashes apart: a gap is not a join', () => {
    expect(pts([line(0, 10, 6, 10), line(9, 10, 15, 10)])).toHaveLength(2);
  });

  it('keeps parallel lines apart, however close', () => {
    expect(pts([line(0, 10, 100, 10), line(0, 10.2, 100, 10.2)])).toHaveLength(2);
  });

  it('keeps lines that meet at an angle apart', () => {
    expect(pts([line(0, 0, 50, 0), line(50, 0, 50, 50)])).toHaveLength(2);
  });

  it('keeps lines of different width or colour apart', () => {
    expect(pts([line(0, 10, 50, 10, 0.5), line(50, 10, 100, 10, 1)])).toHaveLength(2);
    expect(pts([line(0, 10, 50, 10), line(50, 10, 100, 10, 0.5, '#ff0000')])).toHaveLength(2);
  });

  it('does not straighten a curve drawn as many short lines', () => {
    // A quarter circle of radius 100 in 1° steps: each bend is tiny, but the
    // whole is not a line.
    const arc: VisibleStroke[] = [];
    for (let i = 0; i < 90; i++) {
      const a = (i * Math.PI) / 180;
      const b = ((i + 1) * Math.PI) / 180;
      arc.push(line(100 * Math.cos(a), 100 * Math.sin(a), 100 * Math.cos(b), 100 * Math.sin(b)));
    }
    expect(normalizeStrokes(arc, P)).toHaveLength(90);
  });

  it('does not straighten a fine-grained arc either, where every link alone looks straight', () => {
    const arc: VisibleStroke[] = [];
    for (let i = 0; i < 360; i++) {
      const a = (i * Math.PI) / 720;
      const b = ((i + 1) * Math.PI) / 720;
      arc.push(line(100 * Math.cos(a), 100 * Math.sin(a), 100 * Math.cos(b), 100 * Math.sin(b)));
    }
    expect(normalizeStrokes(arc, P)).toHaveLength(360);
  });

  it('drops lines too short to compare', () => {
    expect(pts([line(0, 0, 0.01, 0)])).toEqual([]);
  });

  it('gives curves a direction too, and drops exact duplicates', () => {
    const forward: VisibleStroke = { kind: 'curve', pts: [0, 0, 0, 20, 20, 40, 40, 40], width: 0.5, color: '#000000' };
    const backward: VisibleStroke = { ...forward, pts: [40, 40, 20, 40, 0, 20, 0, 0] };
    const out = normalizeStrokes([backward, forward], P);
    expect(out).toHaveLength(1);
    expect(out[0]!.pts).toEqual(forward.pts);
  });

  it('returns the same list whatever order the strokes came in', () => {
    const strokes = [line(0, 50, 100, 50), line(20, 0, 20, 100), line(0, 10, 40, 10), line(40, 10, 90, 10)];
    expect(normalizeStrokes([...strokes].reverse(), P)).toEqual(normalizeStrokes(strokes, P));
  });

  it('handles a long slanted line met by a short piece far along it', () => {
    expect(pts([line(0, 0, 900, 600), line(900, 600, 930, 620)])).toEqual([[0, 0, 930, 620]]);
  });

  it('joins pieces of very different lengths into one line', () => {
    const pieces = [
      line(0, 10, 50, 10),
      line(50, 10, 50.5, 10),
      line(50.5, 10, 55.5, 10),
      line(55.5, 10, 56, 10),
      line(56, 10, 120, 10),
    ];
    expect(pts(pieces)).toEqual([[0, 10, 120, 10]]);
    expect(pts([...pieces].reverse())).toEqual([[0, 10, 120, 10]]);
  });

  it('joins a long line with the tiny pieces that carry it on', () => {
    const tiny = Array.from({ length: 50 }, (_, i) => line(500 + i * 0.2, 50, 500 + (i + 1) * 0.2, 50));
    expect(pts([line(0, 50, 500, 50), ...tiny])).toEqual([[0, 50, 510, 50]]);
  });

  it('finds the pieces of each line among thousands of tiny strokes in one place, quickly', () => {
    // 200 lines 0.1 pt apart, each drawn as 100 pieces of 0.2 pt, as a sheet
    // drawn in dots can be: a piece is checked against its neighbours only,
    // not against every piece in the same corner of the sheet.
    const pieces: VisibleStroke[] = [];
    for (let k = 0; k < 200; k++) {
      for (let i = 0; i < 100; i++) pieces.push(line(i * 0.2, k * 0.1, (i + 1) * 0.2, k * 0.1));
    }
    const started = performance.now();
    const out = pts(pieces);
    expect(performance.now() - started).toBeLessThan(2000);
    const y = (k: number) => Math.round(k * 0.1 * 1000) / 1000;
    expect(out).toEqual(Array.from({ length: 200 }, (_, k) => [0, y(k), 20, y(k)]));
  });
});

describe('the two ways to draw a dashed line', () => {
  const solid = { width: 0.5, color: '#000000', alpha: 1, dash: [] as number[], dashPhase: 0 };
  const path = (subpath: Subpath, dash: number[] = []): RawPath => ({
    subpaths: [subpath],
    stroke: { ...solid, dash },
    fill: null,
    order: 0,
    layerOn: true,
    clip: -1,
  });
  const canonical = (paths: RawPath[]) => {
    const content: PageContent = { texts: [], paths, clips: [], unplacedTexts: 0, images: [] };
    return normalizeStrokes(resolveVisibility(content, DEFAULT_PARAMS.visibility).strokes, P);
  };

  it('come out the same, as one line: a dash pattern, or each dash drawn as its own line', () => {
    const byPattern = canonical([path([[10, 20, 46, 20]], [6, 3])]);
    const byHand = canonical(
      [0, 9, 18, 27].map((x) => path([[10 + x, 20, 10 + x + 6, 20]])),
    );
    expect(byPattern).toHaveLength(1);
    expect(byPattern[0]!.pts).toEqual([10, 20, 43, 20]);
    const dashes = [0, 6, 9, 15, 18, 24, 27, 33];
    expect(byPattern[0]!.dashes!.map((at) => Math.round(at * 33 * 1000) / 1000)).toEqual(dashes);
    expect(byPattern).toEqual(byHand);
  });

  it('come out the same for a slanted line too', () => {
    // Direction (3, 4) / 5; dashes of 5 with gaps of 5.
    const byPattern = canonical([path([[0, 0, 15, 20]], [5, 5])]);
    const byHand = canonical([path([[0, 0, 3, 4]]), path([[6, 8, 9, 12]]), path([[12, 16, 15, 20]])]);
    expect(byPattern).toEqual(byHand);
  });

  it('the rules of a table, cut where others cross them, are drawn through', () => {
    const [heavy, light] = [{ ...solid, width: 0.72 }, { ...solid, width: 0.24 }];
    const rule = (points: number[], stroke = heavy): RawPath => ({ ...path([points]), stroke });
    const column = (x: number) => [0, 18, 36, 54].map((y) => rule([x, y + 0.36, x, y + 17.64]));
    const rows = [0, 18, 36, 54, 72].map((y) => rule([0, y, 100, y]));
    const levels = (at: number[]) => at.map((y) => [[0, y, 100, y], false]);
    const read = (paths: RawPath[]) => canonical(paths).map(({ pts, dashes }) => [pts, dashes !== undefined]);
    expect(read([...column(50), ...rows])).toEqual([...levels([0, 18, 36, 54, 72]), [[50, 0.36, 50, 71.64], false]]);
    // However high the rows are.
    const uneven = [0, 12, 60, 72, 90];
    const pieces = uneven.slice(1).map((y, n) => rule([50, uneven[n]! + 0.36, 50, y - 0.36]));
    expect(read([...pieces, ...uneven.map((y) => rule([0, y, 100, y]))])).toEqual([...levels(uneven), [[50, 0.36, 50, 89.64], false]]);
    // Not where it stops for more than the line that crosses there: an opening between two walls.
    const jambs = [rule([0, 20, 40, 20]), rule([46, 20, 100, 20]), rule([40, 0, 40, 60]), rule([46, 0, 46, 60])];
    expect(read(jambs)).toHaveLength(4);
    // The same pieces with nothing in the gaps, or only thin lines beside them, are dashes.
    expect(canonical(column(50))).toHaveLength(1);
    const beside = [18, 36, 54].map((y) => rule([0, y + 0.3, 100, y + 0.3], light));
    expect(canonical([...column(50), ...beside]).filter(({ dashes }) => dashes)).toHaveLength(1);
  });

  it('the rules of a table drawn in pieces, with short ones over the crossings, are drawn through', () => {
    // As word processors draw them: along each cell, and then where the cells meet.
    const heavy = { ...solid, width: 0.96 };
    const rule = (points: number[]): RawPath => ({ ...path([points]), stroke: heavy });
    const cells = Array.from({ length: 5 }, (_, n) => rule([34 * n, 20, 34 * n + 32.56, 20]));
    const gaps = Array.from({ length: 4 }, (_, n) => 34 * n + 32.56);
    const read = (corners: RawPath[]) =>
      canonical([...cells, ...corners])
        .filter(({ pts }) => pts[1] === pts[3])
        .map(({ pts, dashes }) => [pts, dashes !== undefined]);
    expect(read([])).toEqual([[[0, 20, 168.56, 20], true]]);
    const whole = [[[0, 20, 168.56, 20], false]];
    expect(read(gaps.map((x) => rule([x, 20, x + 1.44, 20])))).toEqual(whole);
    expect(read(gaps.flatMap((x) => [rule([x, 20, x + 0.96, 20]), rule([x + 0.48, 20, x + 1.44, 20])]))).toEqual(whole);
    // Squares over them, each a line as long as it is wide.
    const squares = gaps.flatMap((x) => [0.48, 0.96].map((at) => rule([x + at, 19.52, x + at, 20.48])));
    expect(read(squares)).toEqual(whole);
    // A dot in each gap does not close it, nor does what covers half of it.
    expect(read(gaps.map((x) => rule([x + 0.5, 20, x + 0.9, 20]))).filter(([, dashed]) => dashed)).toHaveLength(1);
    expect(read(gaps.map((x) => rule([x, 20, x + 0.72, 20]))).filter(([, dashed]) => dashed)).toHaveLength(1);
  });

  it('a chain line with a small mark on it, drawn in dots, is not drawn through', () => {
    // Its gaps are narrower than the pen, and the dots of the mark lie over them.
    const pen = { ...solid, width: 0.84 };
    const line = (points: number[]): RawPath => ({ ...path([points]), stroke: pen });
    const chain = [[50, 0, 50, 10.68], [50, 11.04, 50, 11.52], [50, 12, 50, 22.68]].map(line);
    const mark = [10.86, 11.76].flatMap((y) => [line([49.94, y, 50.06, y]), line([50, y, 50, y])]);
    const out = canonical([...chain, ...mark]).filter(({ pts }) => pts[3]! - pts[1]! > 1);
    expect(out.map(({ pts }) => pts)).toEqual([[50, 0, 50, 10.68], [50, 12, 50, 22.68]]);
  });

  it('a dashed line drawn twice, once from either end, is one', () => {
    // The outline of two rooms with one wall between them: 40 long, dashes of 1 every 1.7, on the dots of a printer.
    const dot = (v: number) => Math.round(v / 0.12) * 0.12;
    const forth = Array.from({ length: 23 }, (_, n) => [50, dot(10 + 1.7 * n), 50, dot(11 + 1.7 * n)]);
    const back = Array.from({ length: 23 }, (_, n) => [50, dot(49 - 1.7 * n), 50, dot(50 - 1.7 * n)]);
    const out = canonical([...forth, ...back].map((points) => path([points])));
    expect(out).toHaveLength(1);
    expect(out[0]!.dashes!.length).toBeGreaterThan(40);
  });

  it('a wall drawn over a dashed line is a line of its own, as long as it was drawn', () => {
    const wall = path([[31, 20, 90, 20]]);
    const out = canonical([path([[10, 20, 136, 20]], [6, 3]), wall]);
    expect(out.map(({ pts, dashes }) => [pts, dashes !== undefined])).toEqual([
      [[10, 20, 133, 20], true],
      [[31, 20, 90, 20], false],
    ]);
  });

  it('a solid line and the same line drawn in pieces come out the same', () => {
    const whole = canonical([path([[0, 5, 300, 5]])]);
    const pieces = canonical([path([[0, 5, 120, 5]]), path([[300, 5, 120, 5]])]);
    expect(whole).toEqual(pieces);
  });
});

describe('strokeBounds', () => {
  it('bounds a line and a curve', () => {
    expect(strokeBounds({ pts: [10, 40, 30, 20] })).toEqual({
      x: 10,
      y: 20,
      width: 20,
      height: 20,
    });
    const b = strokeBounds({ pts: [0, 0, 0, 20, 20, 40, 40, 40] });
    expect(b).toEqual({ x: 0, y: 0, width: 40, height: 40 });
  });
});
