import { describe, expect, it } from 'vitest';
import { dashedCurves, stretchesOn } from './curves';
import { diffStrokes, groupStrokeChanges } from './diffStrokes';
import { DEFAULT_PARAMS } from './params';
import type { StrokeEntity } from './strokes';

const P = DEFAULT_PARAMS.strokes;

/** Every end on one of the dots of a printer, 0.12 pt apart. */
const dot = (v: number) => Math.round(v / 0.12) * 0.12;
const line = (x0: number, y0: number, x1: number, y1: number, width = 0.24, color = '#000000'): StrokeEntity => ({
  kind: 'line',
  pts: [dot(x0), dot(y0), dot(x1), dot(y1)],
  width,
  color,
});

interface Circle {
  x: number;
  y: number;
  r: number;
}
/** A piece of a circle from one angle to another, as CAD plots it: in straight pieces, 72 to a circle. */
const plotted = ({ x, y, r }: Circle, from: number, to: number): StrokeEntity[] => {
  const step = Math.PI / 36;
  const at = [from];
  for (let k = Math.floor(from / step) + 1; k * step < to - 1e-6; k++) if (k * step > from + 1e-6) at.push(k * step);
  at.push(to);
  return at
    .slice(1)
    .map((b, k) => line(x + r * Math.cos(at[k]!), y + r * Math.sin(at[k]!), x + r * Math.cos(b), y + r * Math.sin(b)))
    .filter(({ pts }) => pts[0] !== pts[2] || pts[1] !== pts[3]);
};
/** The same as one curve. */
const curved = ({ x, y, r }: Circle, from: number, to: number): StrokeEntity[] => {
  const k = (4 / 3) * Math.tan((to - from) / 4);
  const [c0, s0, c1, s1] = [Math.cos(from), Math.sin(from), Math.cos(to), Math.sin(to)];
  const pts = [c0, s0, c0 - k * s0, s0 + k * c0, c1 + k * s1, s1 - k * c1, c1, s1].map((v, n) => (n % 2 === 0 ? x : y) + r * v);
  return [{ kind: 'curve', pts, width: 0.24, color: '#000000' }];
};
/** Dashes this long, over and over, with the same gap between them, on a circle from one angle to another. */
const dashes = (circle: Circle, lengths: readonly number[], gap: number, from = 0, to = 2 * Math.PI, draw = plotted) => {
  const out: StrokeEntity[][] = [];
  for (let [t, n] = [from, 0]; t < to - 0.02; n++) {
    const end = Math.min(to, t + lengths[n % lengths.length]! / circle.r);
    out.push(draw(circle, t, end));
    t = end + gap / circle.r;
  }
  return out;
};
const circle = { x: 100, y: 100, r: 30 };

describe('dashedCurves', () => {
  it('reads the dashes of a circle as the circle, however each is drawn', () => {
    for (const draw of [plotted, curved]) {
      // 188.5 round: 42 dashes, the last gap is what is left.
      const drawn = dashes(circle, [3], 1.5, 0, 2 * Math.PI, draw);
      const strokes = drawn.flat();
      const found = dashedCurves(strokes, P);
      expect(found).toHaveLength(1);
      expect(found[0]!.strokes).toHaveLength(strokes.length);
      expect(found[0]!.path.closed).toBe(true);
      expect(found[0]!.path.length).toBeGreaterThan(186);
      expect(found[0]!.path.length).toBeLessThan(190);
      expect(found[0]!.pattern.dash).toBeCloseTo(3, 0);
      expect(found[0]!.pattern.gap).toBeCloseTo(1.5, 0);
      // Its way is the circle, also where nothing is drawn.
      for (const { x, y } of found[0]!.path.points) expect(Math.abs(Math.hypot(x - 100, y - 100) - 30)).toBeLessThan(0.2);
    }
  });

  it('reads an arc, a chain line on it, and one circle in another', () => {
    const arc = dashes(circle, [3], 1.5, 0.2, 1.9).flat();
    expect(dashedCurves(arc, P).map(({ strokes, path }) => [strokes.length, path.closed])).toEqual([[arc.length, false]]);
    const chain = dashes(circle, [12, 2], 2, 0, Math.PI).flat();
    expect(dashedCurves(chain, P)).toHaveLength(1);
    const inner = dashes({ ...circle, r: 28.4 }, [3], 1.5).flat();
    const both = [...dashes(circle, [3], 1.5).flat(), ...inner];
    expect(dashedCurves(both, P).map(({ strokes }) => strokes.length).sort()).toEqual([both.length - inner.length, inner.length].sort());
  });

  it('takes the first and the last dash with it where another line ends there', () => {
    // From the corner of one wall to that of another; the shorter has two dashes between them.
    const walls = [line(130, 100, 160, 100), line(130, 100, 130, 60), line(100, 130, 100, 160)];
    const round = (30 * Math.PI) / 2;
    for (const [n, length] of [[8, 4], [4, 8]] as const) {
      const arc = dashes(circle, [length], (round - n * length) / (n - 1), 0, Math.PI / 2).flat();
      const found = dashedCurves([...walls, ...arc], P);
      expect(found.map(({ strokes }) => [...strokes].sort((a, b) => a - b))).toEqual([arc.map((_, k) => k + walls.length)]);
      expect(found[0]!.path.length).toBeCloseTo(round, 0);
    }
  });

  it('keeps the dots between the dashes of a line with it', () => {
    const dotted = dashes(circle, [9, 0.12], 1.5, 0, 2.5);
    const found = dashedCurves(dotted.flat(), P);
    expect(found).toHaveLength(1);
    expect(found[0]!.strokes).toHaveLength(dotted.flat().length);
  });

  it('is not a curve what is drawn through, straight, in another pen, or no row of dashes', () => {
    expect(dashedCurves(plotted(circle, 0, 2 * Math.PI), P)).toEqual([]);
    expect(dashedCurves(plotted(circle, 0, 1.5), P)).toEqual([]);
    // The rules of a table, cut where others cross them; hatching.
    expect(dashedCurves(Array.from({ length: 12 }, (_, i) => line(i * 12, 0, i * 12 + 10, 0)), P)).toEqual([]);
    expect(dashedCurves(Array.from({ length: 30 }, (_, i) => line(i * 3, 0, i * 3 + 8, 8)), P)).toEqual([]);
    const pens = dashes(circle, [3], 1.5, 0, 1.5).flatMap((dash, n) => dash.map((one) => ({ ...one, width: 0.24 + (n % 3) * 0.24 })));
    expect(dashedCurves(pens, P)).toEqual([]);
    const steep = Array.from({ length: 8 }, (_, i) => line(i * 1.4, i * 1.4, i * 1.4 + 0.7, i * 1.4 + 0.7));
    expect(dashedCurves(steep, P)).toEqual([]);
    // Insulation: loops in a row.
    const loops = Array.from({ length: 6 }, (_, i) => plotted({ x: i * 14, y: 0, r: 8 }, 0.4, 2 * Math.PI - 0.4)).flat();
    expect(dashedCurves(loops, P)).toEqual([]);
    // Marks round a circle, a little of an arc each, far apart.
    const marks = Array.from({ length: 8 }, (_, i) => plotted(circle, (i * Math.PI) / 4, (i * Math.PI) / 4 + 0.05)).flat();
    expect(dashedCurves(marks, P)).toEqual([]);
  });

  it('looks only where it is told to', () => {
    const [here, there] = [dashes(circle, [3], 1.5).flat(), dashes({ ...circle, x: 400 }, [3], 1.5).flat()];
    expect(dashedCurves([...here, ...there], P, ({ x }) => x < 200)).toHaveLength(1);
  });
});

describe('stretchesOn', () => {
  const [found] = dashedCurves(dashes(circle, [3], 1.5, 0, Math.PI).flat(), P);
  const along = (strokes: readonly StrokeEntity[]) => stretchesOn(found!.path, strokes[0]!.pts, 0.5);

  it('says where along a curve a stroke lies', () => {
    const [stroke] = plotted(circle, 1, 1.05);
    const { stretches, share } = along([stroke!]);
    expect(share).toBe(1);
    expect(stretches).toHaveLength(1);
    expect(stretches[0]![0]).toBeCloseTo(30, 0);
    expect(stretches[0]![1]).toBeCloseTo(31.5, 0);
    // The other way round it is the same stretch.
    const [x0, y0, x1, y1] = stroke!.pts as [number, number, number, number];
    expect(stretchesOn(found!.path, [x1, y1, x0, y0], 0.5).stretches[0]![0]).toBeCloseTo(stretches[0]![0], 6);
  });

  it('counts what lies along it of a stroke that leaves it, and nothing of a chord or a radius', () => {
    const long = along(curved(circle, Math.PI - 0.5, Math.PI + 0.5));
    expect(long.share).toBeGreaterThan(0.4);
    expect(long.share).toBeLessThan(0.6);
    expect(along([line(130, 100, 70, 100)]).share).toBeLessThan(0.05);
    expect(along([line(100, 100, 100, 130)]).share).toBeLessThan(0.05);
  });

  it('goes on over the place where a circle begins', () => {
    const [whole] = dashedCurves(dashes(circle, [3], 1.5).flat(), P);
    const { stretches, share } = stretchesOn(whole!.path, line(100 + 30 * Math.cos(-0.05), 100 + 30 * Math.sin(-0.05), 100 + 30 * Math.cos(0.05), 100 + 30 * Math.sin(0.05)).pts, 0.5);
    expect(share).toBe(1);
    expect(stretches.reduce((sum, [from, to]) => sum + to - from, 0)).toBeCloseTo(3, 0);
  });
});

describe('dashed curves of two versions', () => {
  const rest = Array.from({ length: 30 }, (_, i) => line(300, i * 10, 500, i * 10));
  /** What is listed: the kind, how many lines, and the corner of it. */
  const listed = (older: readonly StrokeEntity[], newer: readonly StrokeEntity[]) => {
    const { changes } = diffStrokes([...rest, ...older], [...rest, ...newer], 1200, P);
    return groupStrokeChanges(changes, P).map(({ kind, count, was, now }) => [kind, count, Math.round((now ?? was)!.x), Math.round((now ?? was)!.y)]);
  };
  const whole = (draw = plotted, from = 0, to = 2 * Math.PI) => {
    const quarters = Math.round((to - from) / (Math.PI / 2));
    return Array.from({ length: quarters }, (_, n) => draw(circle, from + (n * Math.PI) / 2, from + ((n + 1) * Math.PI) / 2)).flat();
  };

  it('lists a circle that is dashed now, or was, as one line that changed', () => {
    for (const draw of [plotted, curved]) {
      const broken = dashes(circle, [3], 1.5, 0, 2 * Math.PI, draw).flat();
      expect(listed(whole(draw), broken)).toEqual([['changed', 1, 70, 70]]);
      expect(listed(broken, whole(draw))).toEqual([['changed', 1, 70, 70]]);
    }
    // An arc, whose last dash ends before it does; drawn otherwise as well.
    const arc = dashes(circle, [3], 1.5, 0, Math.PI / 2 - 0.04).flat();
    expect(listed(whole(plotted, 0, Math.PI / 2), arc)).toEqual([['changed', 1, 100, 100]]);
    expect(listed(whole(curved, 0, Math.PI / 2), arc)).toEqual([['changed', 1, 100, 100]]);
  });

  it('does so for an arc between two walls, and leaves the walls out of it', () => {
    // Walls it meets at a corner; walls it goes on from.
    const corners = [line(130, 100, 160, 100), line(100, 130, 100, 160)];
    const straightOn = [line(130, 65, 130, 100), line(65, 130, 100, 130)];
    const round = (30 * Math.PI) / 2;
    const arc = (n: number, length: number) => dashes(circle, [length], (round - n * length) / (n - 1), 0, Math.PI / 2).flat();
    const drawn = [whole(plotted, 0, Math.PI / 2), arc(8, 4), arc(4, 8)];
    for (const walls of [corners, straightOn]) {
      for (const older of drawn) {
        for (const newer of drawn) expect(listed([...walls, ...older], [...walls, ...newer])).toEqual(older === newer ? [] : [['changed', 1, 100, 100]]);
      }
    }
  });

  it('lists one that is dashed otherwise as one line that changed, and nothing where only its dashes begin elsewhere', () => {
    const [short, long] = [dashes(circle, [3], 1.5).flat(), dashes(circle, [8], 2).flat()];
    expect(listed(short, long)).toEqual([['changed', 1, 70, 70]]);
    expect(listed(long, short)).toEqual([['changed', 1, 70, 70]]);
    expect(listed(short, dashes(circle, [3], 1.5, 0.07, 0.07 + 2 * Math.PI).flat())).toEqual([]);
  });

  it('lists nothing of one on a sheet where the lines have other dashes now', () => {
    const grid = (n: number, dash: number, gap: number) =>
      Array.from({ length: 6 }, (_, i): StrokeEntity => {
        const length = n * (dash + gap) - gap;
        return { ...line(600, i * 20, 600 + length, i * 20), dashes: Array.from({ length: n }, (_, k) => [(k * (dash + gap)) / length, (k * (dash + gap) + dash) / length]).flat() };
      });
    const [was, now] = [grid(23, 3, 1.5), grid(10, 8.7, 1.5)];
    const small = { x: 200, y: 200, r: 6 };
    const older = [...was, ...dashes(circle, [3], 1.5).flat(), ...dashes(small, [3], 1.5).flat()];
    // The small one has room for three of the longer dashes only.
    const newer = [...now, ...dashes(circle, [8.7], 1.5).flat(), ...dashes(small, [8.7], 1.5).flat()];
    expect(listed(older, newer)).toEqual([]);
    expect(listed(newer, older)).toEqual([]);
    expect(listed(older, [...now, ...whole(), ...dashes(small, [8.7], 1.5).flat()])).toEqual([['changed', 1, 70, 70]]);
    // Made longer as well: what it is longer by.
    const [half, more] = [dashes(circle, [3], 1.5, 0, Math.PI).flat(), dashes(circle, [8.7], 1.5, 0, 1.5 * Math.PI).flat()];
    expect(listed([...was, ...half], [...now, ...more])).toEqual([['added', 1, 70, 70]]);
  });

  it('lists one that is new, gone or elsewhere as one line, however far apart its dashes are', () => {
    const wide = dashes(circle, [7], 3.5).flat();
    expect(listed([], wide)).toEqual([['added', 1, 70, 70]]);
    expect(listed(wide, [])).toEqual([['removed', 1, 70, 70]]);
    expect(listed(wide, wide.map((one) => ({ ...one, pts: one.pts.map((v) => v + 60) })))).toEqual([['moved', 1, 130, 130]]);
    // By half a point more or less, on the dots of a printer.
    const off = dashes(circle, [7], 3.5).flatMap((dash, n) => dash.map((one) => ({ ...one, pts: one.pts.map((v) => v + 60.4 + (n % 2) * 0.2) })));
    expect(listed(wide, off).map(([kind, count]) => [kind, count])).toEqual([['moved', 1]]);
    // In red over the circle that is still there; in place of it.
    const red = wide.map((one) => ({ ...one, color: '#ff0000' }));
    expect(listed(whole(), [...whole(), ...red])).toEqual([['added', 1, 70, 70]]);
    expect(listed(whole(), red)).toEqual([['changed', 1, 70, 70]]);
    expect(listed(wide, red)).toEqual([['changed', 1, 70, 70]]);
  });

  it('lists what an arc is longer by, and a dash that is gone from it', () => {
    const half = dashes(circle, [3], 1.5, 0, Math.PI);
    const more = dashes(circle, [3], 1.5, 0, 1.5 * Math.PI);
    expect(listed(half.flat(), more.flat())).toEqual([['added', 1, 70, 70]]);
    expect(listed(half.flat(), half.filter((_, n) => n !== 10).flat())).toEqual([['removed', 1, 99, 130]]);
  });
});
