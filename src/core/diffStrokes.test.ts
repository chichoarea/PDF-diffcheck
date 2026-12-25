import { describe, expect, it } from 'vitest';
import { diffStrokes, groupStrokeChanges, type StrokeChange } from './diffStrokes';
import { DEFAULT_PARAMS } from './params';
import { normalizeStrokes, type StrokeEntity } from './strokes';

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
    const d = diffStrokes(inNew, [border, shift(wall, 20, 10)], DIAGONAL, P, { original: old });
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

  it('says nothing of a line that came out a dot of a fine printer wider, and of the next pen that it is one', () => {
    // 1200 dots to the inch are 0.06 points each; the pens nearest each other are 0.13 and 0.18 mm.
    expect(run([line(100, 100, 400, 100, 0.96)], [line(100, 100, 400, 100, 1.02)]).changes).toEqual([]);
    expect(kinds(run([line(100, 100, 400, 100, 0.37)], [line(100, 100, 400, 100, 0.51)]).changes)).toEqual(['changed']);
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

  it('sees that a frame moved where one side of it now lies where another was', () => {
    // The frame of a title, down by just its height; and one to the right by its width.
    const down = run(box(100, 50, 120, 10), box(100, 60, 120, 10));
    expect(down.changes.map((c) => [c.kind, r(c.was), r(c.now)])).toEqual(
      expect.arrayContaining([
        ['moved', [100, 50, 220, 50], [100, 60, 220, 60]],
        ['moved', [100, 60, 220, 60], [100, 70, 220, 70]],
        ['moved', [100, 50, 100, 60], [100, 60, 100, 70]],
        ['moved', [220, 50, 220, 60], [220, 60, 220, 70]],
      ]),
    );
    expect([down.changes.length, down.unchanged]).toEqual([4, 0]);
    // Up by a little more than its height: the one side is near where the other was.
    expect(run(box(100, 60, 120, 10), box(100, 49.6, 120, 10)).changes.map((c) => [c.kind, r(c.was)![1]! - r(c.now)![1]!])).toEqual(Array(4).fill(['moved', expect.closeTo(10.4)]));
    expect(kinds(run(box(100, 50, 10, 120), box(110, 50, 10, 120)).changes)).toEqual(Array(4).fill('moved'));
    // One that touches what stayed went and came, all of it.
    const wall = line(100, 0, 100, 200);
    expect(kinds(run([wall, ...box(100, 50, 120, 10)], [wall, ...box(100, 60, 120, 10)]).changes)).not.toContain('moved');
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

  it('takes a mark for one thing: where one of its lines touches what stayed, all of it went and came', () => {
    // A triangle that stands on a wall with its tip, moved along the wall; and one beside it that stands free.
    const wall = line(0, 100, 400, 100);
    const mark = (x: number, tip: number) => [line(x - 5, tip - 9, x + 5, tip - 9), line(x - 5, tip - 9, x, tip), line(x, tip, x + 5, tip - 9)];
    const d = run([wall, ...mark(50, 99.5), ...mark(300, 80)], [wall, ...mark(90, 99.5), ...mark(340, 80)]);
    expect(of(d.changes, 'removed').map((c) => r(c.was))).toEqual(expect.arrayContaining([[45, 90.5, 55, 90.5]]));
    expect([of(d.changes, 'removed').length, of(d.changes, 'added').length, of(d.changes, 'moved').length]).toEqual([3, 3, 3]);
    expect(groupStrokeChanges(d.changes, P).map((group) => [group.kind, group.count])).toEqual([['moved', 3], ['changed', 3]]);
  });

  it('keeps a large detail that moved as moved, where one of its lines touches what stayed', () => {
    const wall = line(0, 100, 900, 100);
    const detail = (x: number) => Array.from({ length: 30 }, (_, n) => line(x + 6 * n, n % 2 ? 60 : 90, x + 6 * (n + 1), n % 2 ? 90 : 60)).concat(line(x, 90, x, 99.8));
    const d = run([wall, ...detail(20)], [wall, ...detail(320)]);
    expect([of(d.changes, 'removed').length, of(d.changes, 'added').length, of(d.changes, 'moved').length]).toEqual([1, 1, 30]);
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

describe('diffStrokes: what does not show', () => {
  // A drawing put out again by CAD: the same lines, cut and joined otherwise,
  // a little off where they were. None of that shows on the sheet.
  const rows = [0, 20, 40].map((y) => line(0, y, 100, y, 0.48));

  it('takes a line broken where others cross it for the line it was', () => {
    const d = run([...rows, line(50, 0, 50, 40, 0.48)], [...rows, line(50, 0.24, 50, 19.76, 0.48), line(50, 20.24, 50, 39.76, 0.48)]);
    expect(d.changes).toEqual([]);
    // What differs is still given, for the pictures: it is accounted for.
    expect(d.alike.length).toBeGreaterThan(0);
  });

  it('takes a line less than half a point off for the line it was, and gives both for the pictures', () => {
    const d = run([...rows, line(0, 70, 100, 70)], [...rows, line(0, 70.4, 100, 70.4)]);
    expect(d.changes).toEqual([]);
    expect(d.alike.map((a) => r(a.pts)).sort()).toEqual([
      [0, 70, 100, 70],
      [0, 70.4, 100, 70.4],
    ]);
    expect(kinds(run([line(0, 70, 100, 70)], [line(0, 73, 100, 73)]).changes)).toEqual(['moved']);
    expect(run([curve(10, 60)], [shift(curve(10, 60), 0.3, 0)]).changes).toEqual([]);
  });

  it('says how far off a line is drawn that was only rounded to the dots of a printer otherwise', () => {
    const d = run([...rows, line(0, 70, 100, 70)], [...rows, line(0, 70.12, 100, 70.12)]);
    expect([d.changes, d.unchanged]).toEqual([[], 4]);
    expect(d.alike.map((a) => [r(a.pts), +a.off!.toFixed(2)])).toEqual([
      [[0, 70, 100, 70], 0.12],
      [[0, 70.12, 100, 70.12], 0.12],
    ]);
    // Of what the numbers of a file leave open nothing is said.
    expect(run(rows, rows.map((s) => shift(s, 0.004, 0.004))).alike).toEqual([]);
  });

  it('takes a piece at a corner, and the end of a line a little longer, for nothing', () => {
    const corner = [line(0, 10, 100, 10), line(100, 10, 100, 60)];
    expect(run([...corner, line(100.2, 9.88, 100.2, 10.12)], corner).changes).toEqual([]);
    expect(run([...corner, line(0, 30, 100, 30)], [...corner, line(0, 30, 100.4, 30)]).changes).toEqual([]);
  });

  it('takes black put out as another black for the same colour', () => {
    expect(run([line(0, 0, 100, 0, 0.5, '#2c2e35')], [line(0, 0, 100, 0, 0.5, '#000000')]).changes).toEqual([]);
  });

  it('still reports what shows: a line taken out beside one that stayed, a dot on its own, another colour', () => {
    const removed = run([line(0, 10, 100, 10), line(0, 10.4, 100, 10.4)], [line(0, 10, 100, 10)]);
    expect(removed.changes.map((c) => [c.kind, r(c.was)])).toEqual([['removed', [0, 10.4, 100, 10.4]]]);
    const dot = run(rows, [...rows, line(50, 60, 50.1, 60)]);
    expect(kinds(dot.changes)).toEqual(['added']);
    // Red where black was, about where it was: the line changed.
    const red = run([...rows, line(0, 70, 100, 70)], [...rows, line(0, 70.4, 100, 70.4, 0.5, '#ff0000')]);
    expect(kinds(red.changes)).toEqual(['changed']);
    // Red beside black that stayed: a new line.
    const beside = run([...rows, line(0, 70, 100, 70)], [...rows, line(0, 70, 100, 70), line(0, 70.4, 100, 70.4, 0.5, '#ff0000')]);
    expect(kinds(beside.changes)).toEqual(['added']);
  });

  it('still reports a new line drawn across close hatching', () => {
    // Hatching at 45°, 1.5 apart: every point of it is near a hatch line.
    const hatch = Array.from({ length: 60 }, (_, k) => line(k * 1.5, 0, k * 1.5 + 40, 40, 0.18));
    const d = run(hatch, [...hatch, line(45, 20, 75, 20, 0.18)]);
    expect(d.changes.map((c) => [c.kind, r(c.now)])).toEqual([['added', [45, 20, 75, 20]]]);
  });

  it('still reports a figure of drawn text that changed (1 → 7)', () => {
    const one = [line(100, 100, 100, 105, 0.25)];
    const seven = [line(98.5, 100, 101.5, 100, 0.25), line(101.5, 100, 100, 105, 0.25)];
    expect(run(one, seven).changes.length).toBeGreaterThan(0);
  });

  it('still reports a grey line made lighter', () => {
    const d = run([line(0, 10, 100, 10, 0.5, '#808080')], [line(0, 10, 100, 10, 0.5, '#c0c0c0')]);
    expect(kinds(d.changes)).toEqual(['changed']);
  });

  it('reports a line made longer by the part that is new, where it shows', () => {
    const d = run([...rows, line(0, 70, 100, 70)], [...rows, line(0, 70.3, 130, 70.3)]);
    expect(d.changes.map((c) => [c.kind, r(c.now)])).toEqual([['added', [100, 70.3, 130, 70.3]]]);
    // Where the two lie along each other they are drawn otherwise: for the pictures.
    expect(d.alike.map((a) => r(a.pts)).sort()).toEqual([
      [0, 70, 100, 70],
      [0, 70.3, 130, 70.3],
    ]);
  });

  it('takes a piece at a corner drawn thinner for nothing: the lines that meet there cover it', () => {
    const corner = [line(0, 10, 100, 10, 0.48), line(100, 10, 100, 60, 0.48)];
    const d = run([...corner, line(100, 9.76, 100.48, 9.76, 0.48)], [...corner, line(100, 9.76, 100.48, 9.76, 0.24)]);
    expect(d.changes).toEqual([]);
    expect(d.alike.length).toBe(2);
  });

  it('takes a line drawn twice for the line it is, and says that the pictures differ there', () => {
    const once = [line(0, 10, 100, 10), line(0, 50, 100, 50)];
    const d = run([{ ...once[0]!, over: 100 }, once[1]!], once);
    expect(d.changes).toEqual([]);
    expect(d.alike.map((a) => r(a.pts))).toEqual([
      [0, 10, 100, 10],
      [0, 10, 100, 10],
    ]);
  });

  it('reports a line made thinner a fraction of a point off as changed, not as one gone and one new', () => {
    const d = run([line(0, 10, 100, 10, 0.48)], [line(0.14, 9.78, 100.14, 9.78, 0.36)]);
    expect(kinds(d.changes)).toEqual(['changed']);
  });

  it('does not fold rules that end under a border as moved when the rows were laid out anew', () => {
    // A table: a wide border, rules ending under its ink. Two rows went down by 5.
    const border = line(0, 0, 0, 100, 1.34);
    const rule = (y: number) => line(0.6, y, 90, y, 0.17);
    const d = run([border, ...[10, 20, 30, 40].map(rule)], [border, ...[10, 25, 35, 40].map(rule)]);
    expect(of(d.changes, 'moved')).toEqual([]);
    expect(kinds(d.changes)).toEqual(['added', 'added', 'removed', 'removed']);
  });
});

describe('diffStrokes: dashed lines', () => {
  /** A level dashed line from x on: dashes this long, the same gap between them. */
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
  const said = (changes: readonly StrokeChange[]) => changes.map((c) => [c.kind, r(c.was), r(c.now)]);
  /** Grid lines dashed the same way, for a sheet to have some. */
  const grid = (n: number, dash: number, gap: number) =>
    Array.from({ length: 6 }, (_, i) => dashed(0, 200 + i * 20, times(n, dash), gap));

  it('takes a dashed line for one line', () => {
    const d = run([dashed(0, 0, times(20, 3), 1.5)], [dashed(0, 0, times(20, 3), 1.5)]);
    expect([d.unchanged, d.changes]).toEqual([1, []]);
    expect(said(run([dashed(0, 0, times(20, 3), 1.5)], []).changes)).toEqual([['removed', [0, 0, 88.5, 0], null]]);
    expect(said(run([dashed(0, 0, times(20, 3), 1.5)], [dashed(0, 60, times(20, 3), 1.5)]).changes)).toEqual([
      ['moved', [0, 0, 88.5, 0], [0, 60, 88.5, 60]],
    ]);
  });

  it('reports only the new part of a dashed line that was made longer, from its first new dash on', () => {
    const d = run([dashed(0, 0, times(20, 3), 1.5)], [dashed(0, 0, times(30, 3), 1.5)]);
    expect(said(d.changes)).toEqual([['added', null, [90, 0, 133.5, 0]]]);
  });

  it('reports only the dash that is gone from a dashed line', () => {
    const [left, right] = [dashed(0, 0, times(8, 3), 1.5), dashed(40.5, 0, times(11, 3), 1.5)];
    expect(said(run([dashed(0, 0, times(20, 3), 1.5)], [left, right]).changes)).toEqual([['removed', [36, 0, 39, 0], null]]);
  });

  it('reads the dashes of a line whichever way the other version has them: as one line, or one by one', () => {
    const one = dashed(0, 0, [3, 3, 3], 1.5);
    const three = [line(0, 0, 3, 0, 0.24), line(4.5, 0, 7.5, 0, 0.24), line(9, 0, 12, 0, 0.24)];
    expect(run([one], three).changes).toEqual([]);
    expect(run(three, [one]).changes).toEqual([]);
    expect(said(run([one], [three[0]!, three[2]!]).changes)).toEqual([['removed', [4.5, 0, 7.5, 0], null]]);
  });

  it('reports a dashed line that is drawn through now as changed, once; and one dashed otherwise', () => {
    const d = run([dashed(0, 0, times(20, 3), 1.5)], [line(0, 0, 88.5, 0, 0.24)]);
    expect(said(d.changes)).toEqual([['changed', [0, 0, 88.5, 0], [0, 0, 88.5, 0]]]);
    const chain = [...grid(23, 3, 1.5), dashed(0, 0, times(20, 3), 1.5)];
    const other = [...grid(23, 3, 1.5), dashed(0, 0, [16.5, 3, 16.5, 3, 16.5, 3, 16.5, 3], 1.5)];
    expect(said(run(chain, other).changes)).toEqual([['changed', [0, 0, 88.5, 0], [0, 0, 88.5, 0]]]);
  });

  it('reports so a line that is dashed now, or was, where its last dash ends a little before the line does', () => {
    const [through, broken] = [line(0, 0, 90, 0, 0.24), dashed(0, 0, times(20, 3), 1.5)];
    expect(said(run([through], [broken]).changes)).toEqual([['changed', [0, 0, 90, 0], [0, 0, 88.5, 0]]]);
    expect(said(run([broken], [through]).changes)).toEqual([['changed', [0, 0, 88.5, 0], [0, 0, 90, 0]]]);
    // In another pen as well, that shows beside the old one or does not.
    for (const width of [0.12, 0.48]) {
      expect(said(run([through], [dashed(0, 0, times(20, 3), 1.5, width)]).changes)).toEqual([['changed', [0, 0, 90, 0], [0, 0, 88.5, 0]]]);
    }
    const red = { ...broken, color: '#ff0000' };
    expect(said(run([through], [red]).changes)).toEqual([['changed', [0, 0, 90, 0], [0, 0, 88.5, 0]]]);
  });

  it('reports the part of a line that is dashed now, or was', () => {
    const through = line(0, 0, 150, 0, 0.24);
    const partly = [line(0, 0, 60, 0, 0.24), dashed(61.5, 0, times(20, 3), 1.5)];
    expect(said(run([through], partly).changes)).toEqual([['changed', [60, 0, 150, 0], [61.5, 0, 150, 0]]]);
    expect(said(run(partly, [through]).changes)).toEqual([['changed', [61.5, 0, 150, 0], [60, 0, 150, 0]]]);
    // A dashed line there was before goes on where the line has gone.
    const [short, long] = [dashed(90, 0, times(20, 3), 1.5), dashed(0, 0, times(40, 3), 1.5)];
    expect(said(run([line(0, 0, 88.5, 0, 0.24), short], [long]).changes)).toEqual([['changed', [0, 0, 88.5, 0], [0, 0, 88.5, 0]]]);
  });

  it('reports what is dashed now and what is gone where the dashed line is much shorter, and only what is gone where it was there before', () => {
    const broken = dashed(0, 0, times(20, 3), 1.5);
    expect(said(run([line(0, 0, 200, 0, 0.24)], [broken]).changes)).toEqual([
      ['removed', [88.5, 0, 200, 0], null],
      ['changed', [0, 0, 88.5, 0], [0, 0, 88.5, 0]],
    ]);
    expect(said(run([line(0, 0, 90, 0, 0.24), broken], [broken]).changes)).toEqual([['removed', [0, 0, 90, 0], null]]);
  });

  it('finds a wall drawn along a dashed line', () => {
    const axis = dashed(0, 0, times(20, 3), 1.5);
    expect(said(run([axis], [axis, line(20, 0, 60, 0, 0.24)]).changes)).toEqual([['added', null, [20, 0, 60, 0]]]);
  });

  it('reports nothing where the lines of the whole sheet have longer dashes now', () => {
    // 0.84 on, 0.84 off; then 1.44 and 1.44. Where the last dash ends is a matter of the dashes.
    const older = [...grid(23, 3, 1.5), dashed(0, 0, times(60, 0.84), 0.84), line(0, 100, 90, 100, 0.24)];
    const newer = [...grid(10, 8.7, 1.5), dashed(0, 0, times(35, 1.44), 1.44), line(0, 100, 90, 100, 0.24)];
    const d = run(older, newer);
    expect(d.changes).toEqual([]);
    expect(d.pens).toEqual({ widths: false, dashes: true });
    // Drawn otherwise all the same: for the pictures.
    expect(d.alike).toHaveLength(14);
  });

  it('on such a sheet, takes a line too short to show its dashes for the line it was', () => {
    // Too short for two of the longer dashes and a gap, it is drawn through.
    const short = run([...grid(23, 3, 1.5), dashed(0, 0, times(4, 3), 1.5)], [...grid(10, 8.7, 1.5), line(0, 0, 16.5, 0, 0.24)]);
    expect(short.changes).toEqual([]);
    const long = run([...grid(23, 3, 1.5), dashed(0, 0, times(20, 3), 1.5)], [...grid(10, 8.7, 1.5), line(0, 0, 88.5, 0, 0.24)]);
    expect(said(long.changes)).toEqual([['changed', [0, 0, 88.5, 0], [0, 0, 88.5, 0]]]);
  });

  it('on such a sheet, reports a long line that is dashed now, or was, as changed', () => {
    const [through, broken] = [line(0, 0, 193, 0, 0.24), dashed(0, 0, times(19, 8.7), 1.5)];
    const [before, after] = [grid(23, 3, 1.5), grid(10, 8.7, 1.5)];
    expect(said(run([...before, through], [...after, broken]).changes)).toEqual([['changed', [0, 0, 193, 0], [0, 0, 192.3, 0]]]);
    expect(said(run([...after, broken], [...before, through]).changes)).toEqual([['changed', [0, 0, 192.3, 0], [0, 0, 193, 0]]]);
  });

  it('on such a sheet, takes what a corner leaves of a dash for a part of the dashed line', () => {
    // Where two dashed lines meet end to end, their dashes touch: a piece of another length.
    const older = [...grid(23, 3, 1.5), dashed(0, 0, times(10, 3), 1.5), line(43.5, 0, 45, 0, 0.24), dashed(46.5, 0, times(10, 3), 1.5)];
    const newer = [...grid(10, 8.7, 1.5), dashed(0, 0, times(4, 8.7), 1.5), line(40.8, 0, 49, 0, 0.24), dashed(50.5, 0, times(4, 8.7), 1.5)];
    expect(run(older, newer).changes).toEqual([]);
  });

  /** The pieces of a level line at y, each from and to. */
  const pieces = (y: number, spans: readonly (readonly [number, number])[]) => spans.map(([from, to]) => line(from, y, to, y, 0.24));

  it('on such a sheet, takes pieces that are the same from either end, from end to end, for the dashes of one line', () => {
    const [before, after] = [grid(23, 3, 1.5), grid(10, 8.7, 1.5)];
    // Two dashes, with room for shorter ones only; and two with a dot between them.
    const older = [...pieces(0, [[0, 9.1], [10.4, 19.5]]), ...pieces(20, [[0, 5.04], [6.36, 6.6], [7.8, 12.96]])];
    const newer = [...pieces(0, [[0, 6.5], [13, 19.5]]), ...pieces(20, [[0, 6], [6.36, 6.6], [6.96, 12.96]])];
    expect(run([...before, ...older], [...after, ...newer]).changes).toEqual([]);
    expect(run([...before, ...newer], [...after, ...older]).changes).toEqual([]);
    // On a sheet with the dashes it had, what is there now and was not is told.
    expect(said(run([...before, ...older], [...before, ...newer]).changes)).toEqual([
      ['removed', [6.5, 0, 9.1, 0], null],
      ['removed', [10.4, 0, 13, 0], null],
      ['added', null, [5.04, 20, 6, 20]],
      ['added', null, [6.96, 20, 7.8, 20]],
    ]);
  });

  it('on such a sheet, takes what a line has more or less before a dot for a part of the gap', () => {
    // Another line lies over the end of it, so that its pieces are not the same from either end.
    const older = pieces(0, [[-3, 5.04], [6.36, 6.6], [7.8, 12.96]]);
    const newer = pieces(0, [[-3, 6], [6.36, 6.6], [6.96, 12.96]]);
    expect(run([...grid(23, 3, 1.5), ...older], [...grid(10, 8.7, 1.5), ...newer]).changes).toEqual([]);
  });

  it('on such a sheet, still reports pieces that end elsewhere, or have an opening of their own', () => {
    const [before, after] = [grid(23, 3, 1.5), grid(10, 8.7, 1.5)];
    const older = pieces(0, [[0, 9.1], [10.4, 19.5]]);
    expect(said(run([...before, ...older], [...after, ...pieces(0, [[0, 9.1], [10.4, 24.5]])]).changes)).toEqual([
      ['added', null, [19.5, 0, 24.5, 0]],
    ]);
    expect(said(run([...before, ...older], [...after, ...pieces(0, [[0, 4], [10.4, 19.5]])]).changes)).toEqual([
      ['removed', [4, 0, 9.1, 0], null],
    ]);
  });

  it('on a sheet with other pens, takes a dashed line from end to end for the line it was, whatever its pen', () => {
    // Only one of the thin lines came out as bold as this; its last dashes end elsewhere.
    const walls = (width: number) => Array.from({ length: 300 }, (_, i) => line(0, 400 + i, 200, 400 + i, width));
    const older = [...walls(0.24), ...grid(23, 3, 1.5), dashed(3.6, 0, times(20, 3), 1.5)];
    const newer = [...walls(0.375), ...grid(10, 8.7, 1.5), dashed(2.9, 0, times(9, 8.7), 1.5, 0.48)];
    expect(run(older, newer).changes).toEqual([]);
  });

  it('on such a sheet, still reports a dashed line made longer, a new one, and a wall along one', () => {
    const older = [...grid(23, 3, 1.5), dashed(0, 0, times(20, 3), 1.5), dashed(0, 40, times(20, 3), 1.5)];
    const newer = [
      ...grid(10, 8.7, 1.5),
      dashed(0, 0, times(13, 8.7), 1.5),
      dashed(0, 40, times(9, 8.7), 1.5),
      line(20, 40, 60, 40, 0.24),
      dashed(0, 80, times(9, 8.7), 1.5),
    ];
    const { changes } = run(older, newer);
    expect(said([...changes].sort((a, b) => a.now![1]! - b.now![1]!))).toEqual([
      ['added', null, [91.8, 0, 131.1, 0]],
      ['added', null, [20, 40, 60, 40]],
      ['added', null, [0, 80, 90.3, 80]],
    ]);
  });
});

describe('diffStrokes: a sheet put out with other pens', () => {
  // Walls with the thin pen, and marks with the bold one.
  const walls = (thin: number) => [
    ...Array.from({ length: 30 }, (_, i) => line(0, i * 10, 200, i * 10, thin)),
    ...Array.from({ length: 10 }, (_, i) => line(i * 20, 0, i * 20, 290, thin)),
  ];
  const marks = Array.from({ length: 8 }, (_, i) => line(i * 20, 320, i * 20 + 9, 329, 0.84));
  const said = (changes: readonly StrokeChange[]) => changes.map((c) => [c.kind, r(c.was), r(c.now)]);

  it('reports none of the lines whose width is all that changed, and says that it did', () => {
    const d = run([...walls(0.24), ...marks], [...walls(0.375), ...marks]);
    expect(d.changes).toEqual([]);
    expect(d.pens).toEqual({ widths: true, dashes: false });
    // They look otherwise in the pictures: accounted for. The marks do not.
    expect(d.alike).toHaveLength(80);
    expect(run(marks, marks).pens).toEqual({ widths: false, dashes: false });
  });

  it('reports what was drawn: a line gone, a new one, one made longer, a detail that moved', () => {
    const detail = [line(400, 0, 440, 0, 0.24), line(400, 0, 400, 30, 0.24)];
    const older = [...walls(0.24), line(300, 0, 380, 0, 0.24), line(300, 50, 380, 50, 0.24), ...detail];
    const newer = [
      ...walls(0.375),
      line(300, 0, 390, 0, 0.375),
      line(300, 90, 380, 98, 0.375),
      ...detail.map((one) => ({ ...shift(one, 60, 60), width: 0.375 })),
    ];
    const d = run(older, newer);
    expect(said(d.changes).sort()).toEqual([
      ['added', null, [380, 0, 390, 0]],
      ['added', null, [300, 90, 380, 98]],
      ['moved', [400, 0, 400, 30], [460, 60, 460, 90]],
      ['moved', [400, 0, 440, 0], [460, 60, 500, 60]],
      ['removed', [300, 50, 380, 50], null],
    ].sort());
  });

  it('takes two lines where one was for that one, if two pens came of its', () => {
    // Two layers, one over the other, drawn with one pen before: now each has its own.
    const other = Array.from({ length: 10 }, (_, i) => line(300, i * 10, 400, i * 10, 0.24));
    const older = [...walls(0.24), ...other, line(500, 0, 500, 100, 0.24)];
    const wider = other.map((one) => ({ ...one, width: 0.48 }));
    const newer = [...walls(0.375), ...wider, line(500, 0, 500, 100, 0.375), line(500, 0.12, 500, 99.88, 0.48)];
    expect(run(older, newer).changes).toEqual([]);
    expect(run(newer, older).changes).toEqual([]);
  });

  it('reports a bold line drawn over a thin one: no pen makes it that', () => {
    const older = [...walls(0.24), ...marks];
    const newer = [...walls(0.375), ...marks, line(40, 10, 100, 10, 0.84)];
    expect(said(run(older, newer).changes)).toEqual([['added', null, [40, 10, 100, 10]]]);
  });
});

describe('diffStrokes: lines over one another', () => {
  it('takes a thin line under a wide one for nothing, whether it was there or not', () => {
    const wide = line(0, 0, 100, 0, 1);
    expect(run([wide], [wide, line(20, 0.1, 70, 0.1, 0.25)]).changes).toEqual([]);
    expect(run([wide, line(20, 0.1, 70, 0.1, 0.25)], [wide]).changes).toEqual([]);
    expect(kinds(run([line(20, 0, 70, 0, 0.25)], [line(20, 0, 70, 0, 0.25), line(0, 0, 100, 0, 1)]).changes)).toEqual(['added']);
  });
});

describe('diffStrokes: a line drawn in other pieces and with another pen', () => {
  // A row of a table: ruled through in one version, cell by cell in the other, up to the lines that cross it.
  const columns = [0, 60, 130, 200].map((x) => line(x, -40, x, 40, 0.72));
  const cells = (y: number, width: number) => [[0.36, 59.64], [60.36, 129.64], [130.36, 199.64]].map(([from, to]) => line(from!, y, to!, y, width));
  const said = (changes: readonly StrokeChange[]) => changes.map((c) => [c.kind, r(c.was), r(c.now)]);

  it('reports the line as changed, once', () => {
    const through = line(-0.3, 0.2, 200.3, 0.2, 0.84);
    expect(said(run([...columns, ...cells(0, 0.72)], [...columns, through]).changes)).toEqual([
      ['changed', [0.36, 0, 199.64, 0], [-0.3, 0.2, 200.3, 0.2]],
    ]);
    expect(said(run([...columns, through], [...columns, ...cells(0, 0.72)]).changes)).toEqual([
      ['changed', [-0.3, 0.2, 200.3, 0.2], [0.36, 0, 199.64, 0]],
    ]);
  });

  it('reports it so where a corner is drawn on its own, in the pen of the line that meets there', () => {
    const through = line(0, 0, 199.9, 0, 0.84);
    const corner = line(199.6, 0, 200.3, 0, 0.72);
    expect(kinds(run([...columns, line(0, 0, 200.3, 0, 0.72)], [...columns, through, corner]).changes)).toEqual(['changed']);
  });

  it('reports what was there and what is, if they are not as long, or not all of one pen', () => {
    const through = line(0, 0, 230, 0, 0.84);
    expect(kinds(run([...columns, ...cells(0, 0.72)], [...columns, through]).changes)).not.toContain('changed');
    const mixed = [...cells(0, 0.72).slice(0, 2), line(130.36, 0, 199.64, 0, 0.3)];
    expect(kinds(run([...columns, ...mixed], [...columns, line(0, 0, 200, 0, 0.84)]).changes)).not.toContain('changed');
  });
});

describe('diffStrokes: a mark exchanged for another where lines cross', () => {
  it('reports the old one as gone: its corners show beside the new one', () => {
    const axes = [line(0, 50, 100, 50, 0.24), line(50, 0, 50, 100, 0.24)];
    const ring = (points: readonly (readonly [number, number])[]) =>
      points.map(([x, y], i) => line(x, y, ...points[(i + 1) % points.length]!, 0.84)).map((one) => {
        const [x0, y0, x1, y1] = one.pts as [number, number, number, number];
        return x0 < x1 || (x0 === x1 && y0 < y1) ? one : { ...one, pts: [x1, y1, x0, y0] };
      });
    const diamond = ring([[45, 50], [50, 45], [55, 50], [50, 55]]);
    const box = [...ring([[46.5, 46.5], [53.5, 46.5], [53.5, 53.5], [46.5, 53.5]]), line(46.5, 46.5, 53.5, 53.5, 0.84), line(46.5, 53.5, 53.5, 46.5, 0.84)];
    expect(kinds(run([...axes, ...diamond], [...axes, ...box]).changes).sort()).toEqual([
      ...box.map(() => 'added'),
      ...diamond.map(() => 'removed'),
    ]);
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

  it('never mixes what moved with what was put in, however close', () => {
    expect(brief([added(line(0, 0, 50, 0)), moved(line(0, 1, 50, 1), 0, 0)]).sort()).toEqual([
      ['added', 1],
      ['moved', 1],
    ]);
  });

  it('lists a symbol put in the place of another as one change, with how many lines each has', () => {
    const diamond = [line(100, 95, 105, 100), line(105, 100, 100, 105), line(100, 105, 95, 100), line(95, 100, 100, 95)];
    const crossed = [...box(96.5, 96.5, 7, 7), line(96.5, 96.5, 103.5, 103.5), line(103.5, 96.5, 96.5, 103.5)];
    const [group, ...others] = groupStrokeChanges([...diamond.map(removed), ...crossed.map(added)], P);
    expect(others).toEqual([]);
    expect(group).toMatchObject({ kind: 'changed', count: 6, oldCount: 4, was: { x: 95, y: 95, width: 10, height: 10 }, now: { x: 96.5, y: 96.5, width: 7, height: 7 } });
  });

  it('does so for a detail that is drawn anew, a little larger', () => {
    const drawn = (x: number, y: number, size: number) => Array.from({ length: 40 }, (_, n) => line(x, y + (n * size) / 40, x + size, y + (n * size) / 40));
    expect(brief([...drawn(100, 100, 100).map(removed), ...drawn(96, 98, 115).map(added)])).toEqual([['changed', 40]]);
  });

  it('keeps a long line and the small marks along it apart, and what is only near', () => {
    const marks = [100, 200, 300].flatMap((x) => box(x, 42, 8, 8).map(added));
    expect(brief([removed(line(0, 50, 400, 50)), ...marks])).toEqual([['added', 4], ['added', 4], ['added', 4], ['removed', 1]]);
    expect(brief([...box(0, 0, 10, 10).map(removed), ...box(14, 0, 10, 16).map(added)]).sort()).toEqual([['added', 4], ['removed', 4]]);
  });

  it('joins small marks of any size where the one lies in the other, and none that only lies beside a line', () => {
    // A dot in the middle of a symbol that is there now…
    expect(brief([...box(112, 109, 3, 3).map(removed), ...box(100, 100, 27, 23).map(added)])).toEqual([['changed', 4]]);
    // …and a pebble next to a dimension line that is gone.
    expect(brief([removed(line(100, 100, 133, 100)), ...box(134, 99, 1, 1).map(added)]).sort()).toEqual([['added', 4], ['removed', 1]]);
  });

  it('joins those first that are most alike', () => {
    const [here, there, beside] = [box(100, 100, 10, 10), box(97.6, 100, 10, 10), box(112, 100, 10, 10)];
    const out = groupStrokeChanges([...here.map(removed), ...beside.map(added), ...there.map(added)], P);
    expect(out.map((g) => [g.kind, g.now!.x])).toEqual([['changed', 97.6], ['added', 112]]);
  });

  it('joins all that is about as large at the place: the two faces of a wall and the window between them', () => {
    const wide = 90;
    const faces = (x: number) => [line(x, 100, x + wide, 100), line(x, 106, x + wide, 106)];
    const window = (x: number) => [line(x, 100, x, 106), line(x + wide, 100, x + wide, 106), line(x, 102, x + wide, 102), line(x, 104, x + wide, 104)];
    const frame = { x: 100, y: 100, width: wide, height: 6 };
    expect(groupStrokeChanges([...faces(100).map(removed), ...window(100).map(added)], P)).toMatchObject([{ kind: 'changed', oldCount: 2, count: 4, was: frame, now: frame }]);
    expect(groupStrokeChanges([...window(100).map(removed), ...faces(100).map(added)], P)).toMatchObject([{ kind: 'changed', oldCount: 4, count: 2, was: frame, now: frame }]);
    // Two windows are two places, however close.
    const two = groupStrokeChanges([100, 195].flatMap((x) => [...faces(x).map(removed), ...window(x).map(added)]), P);
    expect(two.map((g) => [g.kind, g.oldCount, g.count, g.was!.x, g.now!.x])).toEqual([['changed', 2, 4, 100, 100], ['changed', 2, 4, 195, 195]]);
    // A detail, and a line of the old one that lies wholly in it.
    const within = groupStrokeChanges([...box(100, 100, 30, 120).map(removed), removed(line(117, 110, 117, 210)), ...box(102, 102, 30, 120).map(added)], P);
    expect(within.map((g) => [g.kind, g.oldCount ?? null, g.count])).toEqual([['changed', 5, 4]]);
  });

  it('lists lines side by side as one item: the treads of a stair, the two faces of a wall', () => {
    const treads = (count: number) => Array.from({ length: count + 1 }, (_, n) => line(100 + (150 * n) / count, 100, 100 + (150 * n) / count, 150));
    const stairs = groupStrokeChanges([...treads(13).slice(1, -1).map(removed), ...treads(14).slice(1, -1).map(added)], P);
    expect(stairs.map((g) => [g.kind, g.oldCount, g.count])).toEqual([['changed', 12, 13]]);
    // A wall that stands elsewhere now, a little shorter on one face where another one meets it.
    const wall = (x: number) => [line(x, 100, x, 190), line(x + 6, 106, x + 6, 190)];
    expect(brief([...wall(100), ...wall(170)].map(removed))).toEqual([['removed', 2], ['removed', 2]]);
    expect(brief(wall(100).map((s) => moved(s, 30, 0)))).toEqual([['moved', 2]]);
    // Two frames one below the other are two, though the last side of the one lies along the first of the other.
    expect(brief([...box(0, 0, 200, 60), ...box(0, 70, 200, 60)].map(added))).toEqual([['added', 4], ['added', 4]]);
    expect(brief([...box(0, 0, 200, 60), line(0, 70, 200, 70), line(0, 80, 200, 80)].map(added))).toEqual([['added', 4], ['added', 2]]);
    // Lines as far apart as they are long, or one beyond the end of the other, are two places.
    expect(brief([line(0, 0, 30, 0), line(0, 20, 30, 20)].map(removed))).toEqual([['removed', 1], ['removed', 1]]);
    expect(brief([line(0, 0, 100, 0), line(90, 10, 190, 10)].map(removed))).toEqual([['removed', 1], ['removed', 1]]);
    expect(brief([line(0, 0, 100, 0), line(0, 10, 100, 40)].map(removed))).toEqual([['removed', 1], ['removed', 1]]);
    expect(brief([line(0, 0, 500, 0), line(0, 35, 500, 35)].map(removed))).toEqual([['removed', 1], ['removed', 1]]);
  });

  it('joins a beam that stands a little further on, though it was in line with the next one', () => {
    // In line with the other one, across the wall between them, they were one line: only a piece of it is gone.
    const posts = [0, 150, 153, 300].map((x) => line(x, 0, x, 200));
    const beams = (y: number) => [...posts, line(0, 100, 150, 100), line(0, 103, 150, 103), line(153, y, 300, y), line(153, y + 3, 300, y + 3)];
    const told = (older: StrokeEntity[], newer: StrokeEntity[]) =>
      groupStrokeChanges(run(normalizeStrokes(older, P), normalizeStrokes(newer, P)).changes, P).map((g) => [g.kind, g.oldCount ?? null, g.count]);
    expect(told(beams(100), beams(126))).toEqual([['changed', 2, 2]]);
    expect(told(beams(126), beams(100))).toEqual([['changed', 2, 2]]);
    // Too far off to be seen as one place, and another beam.
    expect(told(beams(100), beams(160)).map(([kind]) => kind).sort()).toEqual(['added', 'removed']);
    const pieces = (y: number, to: number) => [line(153, y, to, y), line(153, y + 3, to, y + 3)];
    expect(brief([...pieces(100, 300).map(removed), ...pieces(126, 240).map(added)]).sort()).toEqual([['added', 2], ['removed', 2]]);
  });

  it('joins a piece that was cut off with the line that is its end now, and one that was put on with the end before it', () => {
    const piece = [line(200, 100, 290, 100), line(200, 106, 290, 106), line(290, 100, 290, 106)];
    const end = line(200, 100, 200, 106);
    expect(groupStrokeChanges([...piece.map(removed), added(end)], P)).toMatchObject([
      { kind: 'changed', oldCount: 3, count: 1, was: { x: 200, y: 100, width: 90, height: 6 }, now: { x: 200, y: 100, width: 0, height: 6 } },
    ]);
    expect(groupStrokeChanges([removed(end), ...piece.map(added)], P).map((g) => [g.kind, g.oldCount, g.count])).toEqual([['changed', 1, 3]]);
    // A line across it further along, one that is longer, and a mark at its end are things of their own.
    expect(brief([...piece.map(removed), added(line(240, 100, 240, 106))]).sort()).toEqual([['added', 1], ['removed', 3]]);
    expect(brief([...piece.map(removed), added(line(200, -100, 200, 300))]).sort()).toEqual([['added', 1], ['removed', 3]]);
    expect(brief([...piece.map(removed), ...box(194, 100, 6, 6).map(added)]).sort()).toEqual([['added', 4], ['removed', 3]]);
  });

  it('does not go on from one place to the next: short lines one above the other that all moved a little', () => {
    const at = (ys: readonly number[]) => ys.map((y) => line(0, y, 10, y));
    const told = (was: readonly number[], now: readonly number[]) =>
      groupStrokeChanges([...at(was).map(removed), ...at(now).map(added)], { ...P, groupDistance: 2 }).map((g) => [g.kind, g.oldCount ?? null, g.count]);
    expect(told([0, 4, 8, 12, 16], [2, 6, 10, 14, 18])).toEqual(Array(5).fill(['changed', 1, 1]));
    expect(told([0, 4, 8, 12, 16], [2, 6, 10, 14])).toEqual([['changed', 1, 1], ['changed', 1, 1], ['changed', 1, 1], ['changed', 2, 1]]);
  });

  it('lists a mark that moved a little along what it stands on as one change, and one that is far off as two', () => {
    const wall = line(0, 100, 900, 100);
    const mark = (x: number) => [line(x - 2, 96, x + 2, 96), line(x - 2, 96, x, 99.8), line(x, 99.8, x + 2, 96)];
    const groups = (to: number) => groupStrokeChanges(run([wall, ...mark(50)], [wall, ...mark(to)]).changes, P);
    expect(groups(70)).toMatchObject([
      { kind: 'changed', count: 3, oldCount: 3, was: { x: 48, y: 96, width: 4, height: expect.closeTo(3.8) }, now: { x: 68, y: 96, width: 4, height: expect.closeTo(3.8) } },
    ]);
    expect(groups(400).map((g) => g.kind).sort()).toEqual(['added', 'removed']);
    // Another mark there is another change, though it is as near.
    const others = groupStrokeChanges(run([wall, ...mark(50)], [wall, ...box(68, 95.8, 4, 4)]).changes, P);
    expect(others.map((g) => g.kind).sort()).toEqual(['added', 'removed']);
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

describe('lines behind texts', () => {
  /** A text of 6 points, `width` wide, its box at (x, y). */
  const text = (x: number, y: number, width = 12) => ({ bbox: { x, y, width, height: 6 }, size: 6 });
  const none = { old: [], new: [] };
  const compare = (older: StrokeEntity[], newer: StrokeEntity[], texts: { old: ReturnType<typeof text>[]; new: ReturnType<typeof text>[] }) =>
    diffStrokes(older, newer, DIAGONAL, P, { texts });
  const wall = [line(0, 0, 0, 100), line(100, 0, 100, 100)];
  /** Hatching at 45° from wall to wall; the lines that pass the text at (44, 47) are cut around it, or not. */
  const hatch = (cut: boolean) =>
    [-60, -30, 0, 30, 60].flatMap((c) => {
      const at = (x: number) => [x, x + c] as const;
      const [from, to] = [Math.max(0, -c), Math.min(100, 100 - c)];
      return cut && c === 0 ? [line(...at(from), ...at(45.5)), line(...at(54.5), ...at(to))] : [line(...at(from), ...at(to))];
    });

  it('takes a line that stops at a text and goes on beyond it for the one that is drawn through', () => {
    const texts = { old: [text(44, 47)], new: [text(44, 47)] };
    for (const [older, newer] of [[true, false], [false, true]] as const) {
      const d = compare([...wall, ...hatch(older)], [...wall, ...hatch(newer)], texts);
      expect(d.changes).toEqual([]);
      expect(d.throughText).toBe(1);
      // The pictures differ there: that is accounted for.
      expect(d.alike.length).toBeGreaterThan(0);
    }
    // Without a text there, a piece of the line went.
    expect(kinds(compare([...wall, ...hatch(true)], [...wall, ...hatch(false)], none).changes)).toEqual(['added']);
    // Nor is it for a text of the sheet it is drawn through on.
    expect(kinds(compare([...wall, ...hatch(true)], [...wall, ...hatch(false)], { ...none, new: texts.new }).changes)).toEqual(['added']);
  });

  it('does so where the other version cut the line within the text, and where two texts stand side by side', () => {
    const two = [text(20, 47), text(34, 47)];
    const stops = [line(0, 50, 18, 50), line(48, 50, 100, 50)];
    const through = [line(0, 50, 30, 50), line(30.3, 50, 100, 50)];
    const d = compare([...wall, ...stops], [...wall, ...through], { old: two, new: two });
    expect(d.changes).toEqual([]);
    expect(d.throughText).toBe(1);
  });

  it('still reports what is no gap for the text: longer than it, shorter, or at the end of the line', () => {
    const texts = { old: [text(40, 47, 20)], new: [text(40, 47, 20)] };
    const through = [line(0, 50, 100, 50)];
    const gone = (...stops: StrokeEntity[]) => of(compare([...wall, ...stops], [...wall, ...through], texts).changes, 'added').map((c) => r(c.now));
    expect(gone(line(0, 50, 20, 50), line(62, 50, 100, 50))).toEqual([[20, 50, 62, 50]]);
    // A line that strikes a text out, but for a word in it.
    expect(gone(line(0, 50, 47, 50), line(53, 50, 100, 50))).toEqual([[47, 50, 53, 50]]);
    expect(gone(line(0, 50, 38, 50))).toEqual([[38, 50, 100, 50]]);
  });

  it('does not take a short line of another drawing for one that runs through behind the text', () => {
    const texts = { old: [text(40, 47)], new: [text(40, 47)] };
    const stops = [line(0, 50, 38, 50), line(54, 50, 100, 50)];
    // It is only where the other version has the gap.
    expect(kinds(compare([...wall, line(39, 50, 53, 50)], [...wall, ...stops], texts).changes)).toEqual(['added', 'added', 'removed']);
    // Nor a piece of a curve, which is shorter than a letter, where the curve is dashed on the other sheet.
    const beside = { old: [text(30, 40)], new: [text(30, 40)] };
    const dashes = [line(38, 48, 39.5, 48), line(42, 48, 44, 48)];
    expect(kinds(compare([...wall, line(39, 48, 42.6, 48)], [...wall, ...dashes], beside).changes)).toContain('removed');
    // One that goes on to one side only.
    expect(of(compare([...wall, line(20, 50, 53, 50)], [...wall, ...stops], texts).changes, 'removed').map((c) => r(c.was))).toEqual([[38, 50, 53, 50]]);
  });

  it('knows a dashed line that stops at a text too', () => {
    const dashed = (from: number, to: number): StrokeEntity => {
      const count = Math.round((to - from) / 5);
      return { ...line(from, 50, to, 50), dashes: Array.from({ length: count }, (_, k) => [k / count, (k + 0.6) / count]).flat() };
    };
    // It ends in a gap of its dashes, before the text.
    const texts = { old: [text(38, 47, 24)], new: [text(38, 47, 24)] };
    const d = compare([...wall, dashed(0, 35), dashed(65, 100)], [...wall, dashed(0, 100)], texts);
    expect(d.changes).toEqual([]);
    expect(d.throughText).toBe(1);
    // Drawn through as a line without dashes, it is another line.
    expect(compare([...wall, dashed(0, 35), dashed(65, 100)], [...wall, line(0, 50, 100, 50)], texts).changes).not.toEqual([]);
  });

  it('knows it on a sheet put out with other dashes, where those on each side of the text are fitted into their piece', () => {
    /** A line of dashes `dash` long and gaps `gap`, from x to x. */
    const dashed = (y: number, from: number, to: number, dash: number, gap: number): StrokeEntity => {
      const count = Math.round((to - from + gap) / (dash + gap));
      const step = (to - from + gap) / count;
      return { ...line(from, y, to, y), dashes: Array.from({ length: count }, (_, k) => [(k * step) / (to - from), (k * step + step - gap) / (to - from)]).flat() };
    };
    const rows = Array.from({ length: 12 }, (_, n) => 100 + 10 * n);
    const texts = { old: [text(20, 47)], new: [text(20, 47)] };
    const older = [...wall, ...rows.map((y) => dashed(y, 0, 100, 4, 2)), dashed(50, 0, 18, 1.4, 0.4), dashed(50, 34, 100, 4, 2)];
    // The first dash is longer than what is before the text, and in two pieces.
    const newer = [...wall, ...rows.map((y) => dashed(y, 0, 100, 22, 3)), ...[[0, 12], [12, 25], [28, 50], [53, 75], [78, 100]].map(([from, to]) => line(from!, 50, to!, 50))];
    const d = compare(older, newer, texts);
    expect(d.pens.dashes).toBe(true);
    expect(d.changes).toEqual([]);
    expect(d.throughText).toBe(1);
  });
});
