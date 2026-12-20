import { describe, expect, it } from 'vitest';
import { diffStrokes, groupStrokeChanges, type StrokeChange } from './diffStrokes';
import { DEFAULT_PARAMS } from './params';
import type { StrokeEntity } from './strokes';

const P = DEFAULT_PARAMS.strokes;
const DIAGONAL = Math.hypot(1190.55, 841.89);

const line = (x0: number, y0: number, x1: number, y1: number, width = 0.5, color = '#000000'): StrokeEntity => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width,
  color,
});
const curve = (x: number, y: number): StrokeEntity => ({
  kind: 'curve',
  pts: [x, y, x, y + 20, x + 20, y + 40, x + 40, y + 40],
  width: 0.5,
  color: '#000000',
});
const shift = (s: StrokeEntity, dx: number, dy: number): StrokeEntity => ({
  ...s,
  pts: s.pts.map((v, i) => v + (i % 2 === 0 ? dx : dy)),
});
/** Four lines around (x, y)–(x+w, y+h). */
const box = (x: number, y: number, w: number, h: number): StrokeEntity[] => [
  line(x, y, x + w, y),
  line(x, y + h, x + w, y + h),
  line(x, y, x, y + h),
  line(x + w, y, x + w, y + h),
];

const run = (older: StrokeEntity[], newer: StrokeEntity[], params = P) =>
  diffStrokes(older, newer, DIAGONAL, params);
const kinds = (changes: StrokeChange[]) => changes.map((c) => c.kind).sort();
const of = (changes: StrokeChange[], kind: StrokeChange['kind']) => changes.filter((c) => c.kind === kind);
const r = (pts: readonly number[] | null) => pts?.map((v) => +v.toFixed(2)) ?? null;

describe('diffStrokes', () => {
  it('keeps a line that stayed where it was on the sheet while the drawing moved', () => {
    // A border and a wall; the drawing (the wall) moved by (20, 10), the border did not.
    const border = line(10, 10, 1180, 10);
    const wall = line(100, 100, 400, 100);
    const old = [border, wall];
    const inNew = old.map((s) => shift(s, 20, 10));
    const d = diffStrokes(inNew, [border, shift(wall, 20, 10)], DIAGONAL, P, old);
    expect(d.changes).toEqual([]);
    expect(d.unchanged).toBe(2);
    expect(d.kept.map((k) => [r(k.was), r(k.now)])).toEqual([[[30, 20, 1200, 20], [10, 10, 1180, 10]]]);
  });

  it('has nothing kept when the drawing is given only once', () => {
    const d = run([line(0, 0, 10, 0)], [line(0, 0, 10, 0)]);
    expect(d.kept).toEqual([]);
  });

  it('reports nothing for identical drawings', () => {
    const drawing = [...box(100, 100, 300, 200), line(100, 200, 400, 200), curve(50, 50)];
    const d = run(drawing, drawing.map((s) => ({ ...s, pts: [...s.pts] })));
    expect(d.changes).toEqual([]);
    expect(d.unchanged).toBe(6);
  });

  it('ignores jitter below the position tolerance', () => {
    const d = run([line(0, 10, 100, 10)], [line(0.1, 10.1, 100.1, 9.9)]);
    expect(d.changes).toEqual([]);
  });

  it('reports a new line and a line that is gone', () => {
    const base = box(100, 100, 300, 200);
    const added = run(base, [...base, line(250, 100, 250, 300)]);
    expect(kinds(added.changes)).toEqual(['added']);
    expect(r(added.changes[0]!.now)).toEqual([250, 100, 250, 300]);
    const removed = run([...base, line(250, 100, 250, 300)], base);
    expect(kinds(removed.changes)).toEqual(['removed']);
    expect(r(removed.changes[0]!.was)).toEqual([250, 100, 250, 300]);
  });

  it('reports only the new part of a line that was made longer', () => {
    const d = run([line(0, 10, 100, 10)], [line(0, 10, 150, 10)]);
    expect(kinds(d.changes)).toEqual(['added']);
    expect(r(d.changes[0]!.now)).toEqual([100, 10, 150, 10]);
  });

  it('reports only the missing part of a line that was made shorter', () => {
    const d = run([line(20, 0, 20, 300)], [line(20, 0, 20, 220)]);
    expect(kinds(d.changes)).toEqual(['removed']);
    expect(r(d.changes[0]!.was)).toEqual([20, 220, 20, 300]);
  });

  it('reports the opening cut into a wall line, not a new line beside it', () => {
    const d = run([line(0, 10, 100, 10)], [line(0, 10, 40, 10), line(60, 10, 100, 10)]);
    expect(kinds(d.changes)).toEqual(['removed']);
    expect(r(d.changes[0]!.was)).toEqual([40, 10, 60, 10]);
  });

  it('reports both ends when a slanted line moved along itself', () => {
    // Direction (3, 4) / 5: from 0–100 to 50–150 along the line.
    const d = run([line(0, 0, 60, 80)], [line(30, 40, 90, 120)]);
    expect(kinds(d.changes)).toEqual(['added', 'removed']);
    expect(r(of(d.changes, 'removed')[0]!.was)).toEqual([0, 0, 30, 40]);
    expect(r(of(d.changes, 'added')[0]!.now)).toEqual([60, 80, 90, 120]);
  });

  it('reports the same line in another width or colour as changed', () => {
    const d = run([line(0, 10, 100, 10, 0.25)], [line(0, 10, 100, 10, 1)]);
    expect(kinds(d.changes)).toEqual(['changed']);
    const e = run([curve(10, 10)], [{ ...curve(10, 10), color: '#ff0000' }]);
    expect(kinds(e.changes)).toEqual(['changed']);
  });

  it('classifies a stroke with nothing near it that sits elsewhere as moved only', () => {
    const d = run([line(100, 100, 160, 130)], [line(140, 80, 200, 110)]);
    expect(kinds(d.changes)).toEqual(['moved']);
    expect(r(d.changes[0]!.was)).toEqual([100, 100, 160, 130]);
    expect(r(d.changes[0]!.now)).toEqual([140, 80, 200, 110]);
  });

  it('classifies a whole detail that moved together as moved only', () => {
    const detail = [...box(100, 100, 80, 60), line(100, 100, 180, 160), curve(120, 110)];
    const frame = box(0, 0, 1000, 700);
    const d = run([...frame, ...detail], [...frame, ...detail.map((s) => shift(s, 300, 40))]);
    expect(kinds(d.changes)).toEqual(Array(6).fill('moved'));
  });

  it('does not fold a wall line that moved on its own: its neighbours stayed', () => {
    // A room; the right-hand wall moves 30 to the right and the top and
    // bottom walls grow to meet it.
    const older = [line(0, 0, 200, 0), line(0, 100, 200, 100), line(0, 0, 0, 100), line(200, 0, 200, 100)];
    const newer = [line(0, 0, 230, 0), line(0, 100, 230, 100), line(0, 0, 0, 100), line(230, 0, 230, 100)];
    const d = run(older, newer);
    expect(of(d.changes, 'moved')).toEqual([]);
    expect(of(d.changes, 'removed').map((c) => r(c.was))).toEqual([[200, 0, 200, 100]]);
    expect(of(d.changes, 'added').map((c) => r(c.now)).sort()).toEqual(
      [
        [200, 0, 230, 0],
        [200, 100, 230, 100],
        [230, 0, 230, 100],
      ].sort(),
    );
  });

  it('does not fold a dashed line that moved across lines that stayed', () => {
    const dashes = (y: number) => Array.from({ length: 20 }, (_, i) => line(i * 9, y, i * 9 + 6, y));
    const crossing = [line(40, 0, 40, 200), line(120, 0, 120, 200)];
    const d = run([...crossing, ...dashes(50)], [...crossing, ...dashes(80)]);
    // The dashes next to the crossing lines are reported; nothing is lost.
    expect(of(d.changes, 'removed').length).toBeGreaterThan(0);
    expect(of(d.changes, 'added').length).toBe(of(d.changes, 'removed').length);
    expect(of(d.changes, 'moved').length + of(d.changes, 'added').length).toBe(20);
  });

  it('folds a dashed line that moved with nothing else around', () => {
    const dashes = (y: number) => Array.from({ length: 20 }, (_, i) => line(i * 9, y, i * 9 + 6, y));
    const d = run(dashes(50), dashes(80));
    expect(kinds(d.changes)).toEqual(Array(20).fill('moved'));
    expect(d.changes.every((c) => c.now![1]! - c.was![1]! === 30 && c.now![0] === c.was![0])).toBe(true);
  });

  it('prefers "changed in place" to "moved": a longer line here, a new one there', () => {
    const older = [line(0, 0, 100, 0)];
    const newer = [line(0, 0, 150, 0), line(0, 300, 100, 300)];
    const d = run(older, newer);
    expect(of(d.changes, 'moved')).toEqual([]);
    expect(of(d.changes, 'added').map((c) => r(c.now)).sort()).toEqual(
      [
        [0, 300, 100, 300],
        [100, 0, 150, 0],
      ].sort(),
    );
  });

  it('pairs the two identical sides of a box each with its own image', () => {
    // Top and bottom are the same stroke 30 apart; the box moves 70 down.
    // Top→bottom' and bottom→top' would cost the same total distance.
    const frame = box(0, 0, 1000, 700);
    const d = run([...frame, ...box(100, 100, 50, 30)], [...frame, ...box(100, 170, 50, 30)]);
    expect(kinds(d.changes)).toEqual(Array(4).fill('moved'));
    expect(d.changes.every((c) => c.now![1]! - c.was![1]! === 70)).toBe(true);
  });

  it('pairs moved twins by least total squared distance, not nearest first', () => {
    // Same-shape lines along x: nearest-first would pair b→c and leave a→d.
    const older = [line(0, 0, 0, 10), line(40, 0, 40, 10)];
    const newer = [line(30, 0, 30, 10), line(100, 0, 100, 10)];
    const d = run(older, newer);
    const moves = of(d.changes, 'moved').map((c) => [c.was![0], c.now![0]]).sort((a, b) => a[0]! - b[0]!);
    expect(moves).toEqual([
      [0, 30],
      [40, 100],
    ]);
  });

  it('accounts for every stroke', () => {
    const older = [...box(0, 0, 100, 100), line(500, 500, 560, 500), curve(300, 300)];
    const newer = [...box(0, 0, 100, 100), line(500, 520, 560, 520), line(700, 0, 700, 50)];
    const d = run(older, newer);
    expect(d.unchanged).toBe(4);
    expect(kinds(d.changes)).toEqual(['added', 'moved', 'removed']);
  });

  it('stays fast and exact enough on thousands of identical dashes', () => {
    const dashes = (dy: number) => {
      const out: StrokeEntity[] = [];
      for (let row = 0; row < 40; row++) {
        for (let i = 0; i < 100; i++) out.push(line(i * 9, row * 20 + dy, i * 9 + 6, row * 20 + dy));
      }
      return out;
    };
    const start = performance.now();
    const d = run(dashes(0), dashes(1.5));
    expect(performance.now() - start).toBeLessThan(4000);
    expect(of(d.changes, 'moved')).toHaveLength(4000);
    expect(d.changes.every((c) => c.now![0] === c.was![0])).toBe(true);
    expect(d.gate).not.toBeNull();
  });
});

describe('groupStrokeChanges', () => {
  const added = (s: StrokeEntity): StrokeChange => ({ kind: 'added', was: null, now: s.pts, width: s.width });
  const removed = (s: StrokeEntity): StrokeChange => ({ kind: 'removed', was: s.pts, now: null, width: s.width });
  const moved = (s: StrokeEntity, dx: number, dy: number): StrokeChange => ({
    kind: 'moved',
    was: s.pts,
    now: shift(s, dx, dy).pts,
    width: s.width,
  });
  const brief = (changes: StrokeChange[]) =>
    groupStrokeChanges(changes, P).map((g) => [g.kind, g.count]);

  it('lists strokes that touch as one item', () => {
    const groups = groupStrokeChanges(box(100, 100, 80, 60).map(added), P);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ kind: 'added', count: 4, was: null });
    expect(groups[0]!.now).toEqual({ x: 100, y: 100, width: 80, height: 60 });
  });

  it('lists the dashes of one dashed line as one item', () => {
    const dashes = Array.from({ length: 10 }, (_, i) => added(line(i * 9, 10, i * 9 + 6, 10)));
    expect(brief(dashes)).toEqual([['added', 10]]);
  });

  it('keeps changes that are apart as separate items', () => {
    expect(brief([added(line(0, 0, 50, 0)), added(line(0, 100, 50, 100))])).toEqual([
      ['added', 1],
      ['added', 1],
    ]);
  });

  it('never mixes kinds, however close', () => {
    const out = brief([added(line(0, 0, 50, 0)), removed(line(0, 1, 50, 1))]);
    expect(out.sort()).toEqual([
      ['added', 1],
      ['removed', 1],
    ]);
  });

  it('keeps moves by different amounts apart', () => {
    const out = groupStrokeChanges(
      [moved(line(0, 0, 50, 0), 10, 0), moved(line(0, 1, 50, 1), 10, 0), moved(line(0, 2, 50, 2), 0, 40)],
      P,
    );
    expect(out.map((g) => g.count).sort()).toEqual([1, 2]);
    const pair = out.find((g) => g.count === 2)!;
    expect(pair.was).toEqual({ x: 0, y: 0, width: 50, height: 1 });
    expect(pair.now).toEqual({ x: 10, y: 0, width: 50, height: 1 });
  });

  it('orders items top to bottom, left to right', () => {
    const out = groupStrokeChanges(
      [added(line(300, 200, 350, 200)), added(line(0, 200, 50, 200)), added(line(100, 20, 150, 20))],
      P,
    );
    expect(out.map((g) => g.now!.x)).toEqual([100, 0, 300]);
  });
});
