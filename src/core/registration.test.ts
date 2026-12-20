import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from './params';
import { applyRegistration, registerStrokes, uniform, type Registration } from './registration';
import type { StrokeEntity } from './strokes';

const P = DEFAULT_PARAMS.align;

const line = (x0: number, y0: number, x1: number, y1: number): StrokeEntity => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width: 0.5,
  color: '#000000',
});

/** A drawing: a grid of walls with some diagonals, about 480 × 640 points. */
const drawing = (): StrokeEntity[] => {
  const out: StrokeEntity[] = [];
  for (let i = 0; i <= 8; i++) out.push(line(60 + i * 60, 100, 60 + i * 60, 740));
  for (let j = 0; j <= 8; j++) out.push(line(60, 100 + j * 80, 540, 100 + j * 80));
  for (let k = 0; k < 6; k++) out.push(line(60 + k * 60, 100 + k * 80, 120 + k * 60, 180 + k * 80));
  return out;
};

const redrawn = (strokes: StrokeEntity[], r: Registration): StrokeEntity[] =>
  strokes.map((s) => ({
    ...s,
    pts: s.pts.map((v, i) => (i % 2 === 0 ? v * r.scaleX + r.dx : v * r.scaleY + r.dy)),
  }));

/** The largest distance between a registered old line end and its new one. */
const worst = (older: StrokeEntity[], newer: StrokeEntity[], r: Registration) =>
  Math.max(
    ...older.map((s, n) => {
      const p = applyRegistration(r, { x: s.pts[0]!, y: s.pts[1]! });
      return Math.hypot(p.x - newer[n]!.pts[0]!, p.y - newer[n]!.pts[1]!);
    }),
  );

describe('registerStrokes', () => {
  it('leaves a drawing that already lines up exactly as it is', () => {
    const start = { scale: 1, dx: 0, dy: 0 };
    expect(registerStrokes(drawing(), drawing(), start, P)).toEqual(uniform(start));
    const moved = { scale: 0.9, dx: 12, dy: -7 };
    const there = redrawn(drawing(), uniform(moved));
    expect(registerStrokes(drawing(), there, moved, P)).toEqual(uniform(moved));
  });

  it('finds a scale that differs a little between the two directions', () => {
    // What the text gave: one scale for both directions, a fraction of a point off.
    const start = { scale: 0.945, dx: 16.9, dy: 7.8 };
    const truth = { scaleX: 0.9435, scaleY: 0.9459, dx: 17.3, dy: 7.4 };
    const there = redrawn(drawing(), truth);
    expect(worst(drawing(), there, uniform(start))).toBeGreaterThan(0.25);
    const found = registerStrokes(drawing(), there, start, P);
    expect(found.scaleX).toBeCloseTo(truth.scaleX, 4);
    expect(found.scaleY).toBeCloseTo(truth.scaleY, 4);
    expect(worst(drawing(), there, found)).toBeLessThan(0.05);
  });

  it('is not misled by lines that were added or taken away', () => {
    const start = { scale: 1, dx: 0, dy: 0 };
    const truth = { scaleX: 1.0012, scaleY: 0.9991, dx: -0.4, dy: 0.3 };
    const old = drawing();
    const there = [...redrawn(old, truth).slice(3), line(70, 110, 300, 400), line(300, 110, 310, 700)];
    const found = registerStrokes(old, there, start, P);
    expect(found.scaleX).toBeCloseTo(truth.scaleX, 4);
    expect(found.scaleY).toBeCloseTo(truth.scaleY, 4);
    expect(found.dx).toBeCloseTo(truth.dx, 2);
    expect(found.dy).toBeCloseTo(truth.dy, 2);
  });

  it('keeps what it was given when there is too little to go by', () => {
    const start = { scale: 1, dx: 0, dy: 0 };
    const few = [line(0, 0, 100, 0), line(0, 0, 0, 100)];
    expect(registerStrokes(few, redrawn(few, { scaleX: 1.001, scaleY: 1, dx: 0.3, dy: 0 }), start, P)).toEqual(
      uniform(start),
    );
    expect(registerStrokes([], [], start, P)).toEqual(uniform(start));
  });

  it('keeps what it was given when the lines have nothing to do with each other', () => {
    const start = { scale: 1, dx: 0, dy: 0 };
    const other = drawing().map((s, n) => line(s.pts[0]! + 17 + n, s.pts[1]! + 23, s.pts[2]! + 31, s.pts[3]! + 11 + n));
    expect(registerStrokes(drawing(), other, start, P)).toEqual(uniform(start));
  });
});
