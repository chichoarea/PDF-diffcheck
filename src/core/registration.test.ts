import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from './params';
import type { TextEntity } from './normalize';
import { applyRegistration, registerSheets, registerStrokes, uniform, type Marks, type Registration } from './registration';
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

  it('leaves one where most lines are to the last digit where they were, though more would come near a hair further', () => {
    const start = { scale: 1, dx: 0, dy: 0 };
    const some = (from: number) => drawing().map((s, n) => (n >= from ? { ...s, pts: s.pts.map((v, i) => (i % 2 === 0 ? v + 0.12 : v)) } : s));
    expect(registerStrokes(drawing(), some(12), start, P)).toEqual(uniform(start));
    // Most of them went.
    expect(registerStrokes(drawing(), some(9), start, P).dx).toBeGreaterThan(0.05);
    // What the text gave is a hair off itself: the lines know better.
    expect(registerStrokes(drawing(), drawing(), { scale: 1, dx: 0.06, dy: 0 }, P)).toEqual(uniform(start));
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

  it('finds it on a sheet with more lines than are asked after, one of which was drawn before all others', () => {
    // Hatching: 100 × 300 short strokes, none of them quite in step with the next.
    const hatching = Array.from({ length: 30_000 }, (_, n) => {
      const [x, y] = [50 + (n % 100) * 7 + ((n * 37) % 11) / 5, 50 + Math.floor(n / 100) * 2.4 + ((n * 53) % 7) / 9];
      return line(x, y, x + 2.5, y + 1);
    });
    const start = { scale: 1, dx: 0, dy: 0 };
    const moved = { scaleX: 1, scaleY: 1, dx: 0.3, dy: -0.2 };
    const one = line(20, 20, 820, 20);
    expect(registerStrokes(hatching, [one, ...hatching], start, P)).toEqual(uniform(start));
    expect(registerStrokes(hatching, [one, ...redrawn(hatching, moved)], start, P)).toEqual(moved);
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

describe('registerSheets', () => {
  const text = (value: string, x: number, y: number): TextEntity => ({ text: value, x, y, bbox: { x, y: y - 8, width: value.length * 6, height: 10 }, angle: 0, size: 10 });
  /** Everything down and to the right by this much. */
  const shifted = ({ texts, strokes }: Marks, dx: number, dy: number): Marks => ({
    texts: texts.map((one) => text(one.text, one.x + dx, one.y + dy)),
    strokes: redrawn(strokes as StrokeEntity[], { scaleX: 1, scaleY: 1, dx, dy }),
  });
  const both = (a: Marks, b: Marks): Marks => ({ texts: [...a.texts, ...b.texts], strokes: [...a.strokes, ...b.strokes] });

  // The sheet: its frame, and a title block of four labels.
  const paper: Marks = {
    texts: [text('図面番号', 705, 566), text('A-101', 755, 566), text('縮尺', 705, 586), text('1:100', 755, 586)],
    strokes: [line(20, 20, 820, 20), line(20, 580, 820, 580), line(20, 20, 20, 580), line(820, 20, 820, 580), line(700, 550, 820, 550), line(700, 550, 700, 580), line(750, 550, 750, 580)],
  };
  // A list on it: twelve rows of 20 points, ruled.
  const list = (from: number, to: number): Marks => ({
    texts: Array.from({ length: to - from }, (_, n) => text(`M-${from + n}`, 105, 114 + 20 * (from + n))),
    strokes: Array.from({ length: to - from }, (_, n) => line(100, 100 + 20 * (from + n), 400, 100 + 20 * (from + n))),
  });

  it('goes by what is beside the tables: rows go down with one put in above them, the sheet does not', () => {
    const [older, newer] = [both(paper, list(0, 12)), both(paper, both(list(0, 2), shifted(list(2, 12), 0, 20)))];
    // Ten rows of sixteen texts say that all went down.
    expect(registerSheets(older, newer, null, P)).toMatchObject({ alignment: { anchors: 16, inliers: 10 }, registration: { dx: 0, dy: 20 } });
    expect(registerSheets(older, newer, { old: paper, new: paper }, P)).toEqual({
      alignment: { transform: { scale: 1, dx: 0, dy: 0 }, anchors: 4, inliers: 4, method: 'identity' },
      registration: uniform({ scale: 1, dx: 0, dy: 0 }),
    });
    // The frame says so also where there is no text beside the tables.
    const frame = { texts: [], strokes: paper.strokes };
    expect(registerSheets(both(frame, list(0, 12)), both(frame, both(list(0, 2), shifted(list(2, 12), 0, 20))), { old: frame, new: frame }, P).registration).toEqual(
      uniform({ scale: 1, dx: 0, dy: 0 }),
    );
  });

  it('finds where the drawing went, not the table beside it', () => {
    const plan: Marks = { texts: ['玄関', '便所', '居間', '寝室'].map((room, n) => text(room, 100 + 60 * n, 150 + 80 * n)), strokes: drawing() };
    const there = shifted(plan, 30, -10);
    const found = registerSheets(both(plan, list(0, 12)), both(there, list(0, 12)), { old: plan, new: there }, P);
    expect(found.registration).toEqual(uniform({ scale: 1, dx: 30, dy: -10 }));
  });

  // A figure of slats, all alike and four points apart, with what they are called.
  const slats: Marks = {
    texts: Array.from({ length: 12 }, (_, n) => text(`S-${n + 1}`, 80 + 150 * (n % 4), 130 + 140 * Math.floor(n / 4) + 9 * (n % 4))),
    strokes: Array.from({ length: 240 }, (_, n) => line(60 + 4 * (n % 120), 100 + 200 * Math.floor(n / 120), 60 + 4 * (n % 120), 240 + 200 * Math.floor(n / 120))),
  };
  /** The figure as it comes out wider and lower; its texts, all but so many, go with it. */
  const stretched = ({ texts, strokes }: Marks, r: Registration, staying = 0): Marks => ({
    texts: texts.map((one, n) => {
      const at = applyRegistration(r, one);
      return n < staying ? text(one.text, at.x + 7 + 5 * n, at.y - 9 + 4 * n * (n % 3)) : text(one.text, at.x, at.y);
    }),
    strokes: redrawn(strokes as StrokeEntity[], r),
  });
  const pasted: Registration = { scaleX: 1.0103, scaleY: 0.9911, dx: -3, dy: -4.4 };

  it('goes by the labels where the figure came out wider and lower: one slat looks like the next', () => {
    const { alignment, registration } = registerSheets(slats, stretched(slats, pasted), null, P);
    // One scale for both directions leaves most of the labels out of place, and the slats beside each other.
    expect(alignment.inliers).toBeLessThan(6);
    const there = redrawn(slats.strokes as StrokeEntity[], pasted);
    expect(worst(slats.strokes as StrokeEntity[], there, registerStrokes(slats.strokes, there, alignment.transform, P))).toBeGreaterThan(1);
    expect(worst(slats.strokes as StrokeEntity[], there, registration)).toBeLessThan(0.01);
    expect(registration.scaleX).toBeCloseTo(pasted.scaleX, 5);
    expect(registration.scaleY).toBeCloseTo(pasted.scaleY, 5);
    expect(registration.dx).toBeCloseTo(pasted.dx, 2);
    expect(registration.dy).toBeCloseTo(pasted.dy, 2);
    // Some labels were moved besides.
    expect(registerSheets(slats, stretched(slats, pasted, 4), null, P).registration).toEqual(registration);
  });

  it('takes no scale per direction that less than half of the labels speak for, or that is no small thing', () => {
    const kept = (newer: Marks) => {
      const found = registerSheets(slats, newer, null, P);
      expect(found.registration).toEqual(registerStrokes(slats.strokes, newer.strokes, found.alignment.transform, P));
    };
    kept(stretched(slats, pasted, 7));
    // Rows set further apart, with the same letters: that is no picture drawn higher.
    kept(stretched(slats, { scaleX: 1, scaleY: 1.12, dx: 0, dy: -10 }));
  });

  it('keeps to all of it where no line beside the tables says otherwise', () => {
    // The notes under a list were set further in; there is nothing else beside it.
    const notes: Marks = { texts: Array.from({ length: 5 }, (_, n) => text(`注${n + 1}`, 100, 400 + 15 * n)), strokes: [] };
    const [older, newer] = [both(notes, list(0, 12)), both(shifted(notes, 40, 10), list(0, 12))];
    expect(registerSheets(older, newer, { old: notes, new: shifted(notes, 40, 10) }, P)).toEqual(registerSheets(older, newer, null, P));
    expect(registerSheets(older, newer, null, P).alignment).toMatchObject({ method: 'identity', inliers: 12 });
  });
});
