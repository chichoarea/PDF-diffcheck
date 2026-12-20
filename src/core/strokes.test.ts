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

  it('come out the same: a dash pattern, or each dash drawn as its own line', () => {
    const byPattern = canonical([path([[10, 20, 46, 20]], [6, 3])]);
    const byHand = canonical(
      [0, 9, 18, 27].map((x) => path([[10 + x, 20, 10 + x + 6, 20]])),
    );
    expect(byPattern).toHaveLength(4);
    expect(byPattern).toEqual(byHand);
  });

  it('come out the same for a slanted line too', () => {
    // Direction (3, 4) / 5; dashes of 5 with gaps of 5.
    const byPattern = canonical([path([[0, 0, 15, 20]], [5, 5])]);
    const byHand = canonical([path([[0, 0, 3, 4]]), path([[6, 8, 9, 12]]), path([[12, 16, 15, 20]])]);
    expect(byPattern).toEqual(byHand);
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
