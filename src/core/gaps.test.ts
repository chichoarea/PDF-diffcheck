import { describe, expect, it } from 'vitest';
import { diffStrokes, groupStrokeChanges } from './diffStrokes';
import { DEFAULT_PARAMS } from './params';
import { normalizeStrokes, type StrokeEntity } from './strokes';

const P = DEFAULT_PARAMS.strokes;

type Corner = readonly [number, number];
const line = ([x0, y0]: Corner, [x1, y1]: Corner, width = 0.5): StrokeEntity => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width,
  color: '#000000',
});
const apart = ([x0, y0]: Corner, [x1, y1]: Corner) => Math.hypot(x1 - x0, y1 - y0);
const between = ([x0, y0]: Corner, [x1, y1]: Corner, share: number): Corner => [x0 + (x1 - x0) * share, y0 + (y1 - y0) * share];

interface Dashes {
  dash: number;
  gap: number;
  width?: number;
}
/** A side as CAD dashes it: fitted, with a dash at either end; drawn through where there is no room for one gap. */
const side = (a: Corner, b: Corner, { dash, gap, width }: Dashes): StrokeEntity[] => {
  const length = apart(a, b);
  if (length < dash + 2 * gap) return [line(a, b, width)];
  const gaps = Math.max(1, Math.floor((length - gap) / (dash + gap)));
  const end = (length - gaps * gap - (gaps - 1) * dash) / 2;
  const out: StrokeEntity[] = [];
  let at = 0;
  for (let k = 0; k <= gaps; k++) {
    const to = at + (k === 0 || k === gaps ? end : dash);
    out.push(line(between(a, b, at / length), between(a, b, to / length), width));
    at = to + gap;
  }
  return out;
};
/** All of an outline with one row of dashes: they go round its corners. */
const round = (corners: readonly Corner[], { dash, gap, width }: Dashes): StrokeEntity[] => {
  const out: StrokeEntity[] = [];
  let [drawn, left] = [true, dash];
  corners.slice(1).forEach((b, n) => {
    const a = corners[n]!;
    const length = apart(a, b);
    for (let at = 0; at < length - 1e-9; ) {
      const to = Math.min(length, at + left);
      if (drawn) out.push(line(between(a, b, at / length), between(a, b, to / length), width));
      left -= to - at;
      at = to;
      if (left < 1e-9) [drawn, left] = [!drawn, drawn ? gap : dash];
    }
  });
  return out;
};
const frame = (width: number, height: number): Corner[] => [[100, 100], [100 + width, 100], [100 + width, 100 + height], [100, 100 + height], [100, 100]];
const solid = (corners: readonly Corner[], width?: number) => corners.slice(1).map((b, n) => line(corners[n]!, b, width));
const sides = (corners: readonly Corner[], dashes: Dashes) => corners.slice(1).flatMap((b, n) => side(corners[n]!, b, dashes));

/** Lines that are the same in both, far from what is looked at. */
const rest = Array.from({ length: 30 }, (_, n) => line([400, 100 + 20 * n], [700, 100 + 20 * n]));
/** A line dashed like that, the same in both. */
const row = (dashes: Dashes) => side([400, 750], [700, 750], dashes);

const listed = (older: readonly StrokeEntity[], newer: readonly StrokeEntity[]) => {
  const [was, now] = [older, newer].map((strokes) => normalizeStrokes([...strokes, ...rest], P)) as [StrokeEntity[], StrokeEntity[]];
  return groupStrokeChanges(diffStrokes(was, now, 1000, P).changes, P);
};
const told = (older: readonly StrokeEntity[], newer: readonly StrokeEntity[]) =>
  listed(older, newer).map(({ kind, count, oldCount }) => `${kind} ${oldCount === undefined ? '' : `${oldCount} → `}${count}`);

const PATTERNS: Dashes[] = [{ dash: 2, gap: 1 }, { dash: 3, gap: 1.5 }, { dash: 6, gap: 3 }, { dash: 7.4, gap: 3.2 }];

describe('an outline that is dashed now', () => {
  it('is one change of its four sides, however few dashes there is room for', () => {
    for (const [width, height] of [[8, 8], [12, 12], [20, 10], [20, 20], [40, 12], [60, 40], [6, 60]] as const) {
      const corners = frame(width, height);
      for (const pattern of PATTERNS) {
        const broken = sides(corners, pattern);
        // A side with no room for a gap is drawn through, and is no change.
        const changed = [width, height].filter((length) => length >= pattern.dash + 2 * pattern.gap).length * 2;
        const what = `${width} × ${height}, ${pattern.dash}/${pattern.gap}`;
        expect(told(solid(corners), broken), what).toEqual(changed === 0 ? [] : [`changed ${changed}`]);
        expect(told(broken, solid(corners)), what).toEqual(changed === 0 ? [] : [`changed ${changed}`]);
      }
    }
  });

  it('is so with a thinner pen as well', () => {
    for (const [width, height] of [[8, 8], [12, 12], [20, 10], [20, 20], [40, 12], [60, 40], [6, 60], [100, 5]] as const) {
      const corners = frame(width, height);
      for (const pattern of PATTERNS) {
        const broken = sides(corners, { ...pattern, width: 0.25 });
        const what = `${width} × ${height}, ${pattern.dash}/${pattern.gap}`;
        expect(told(solid(corners), broken), what).toEqual(['changed 4']);
        expect(told(broken, solid(corners)), what).toEqual(['changed 4']);
      }
    }
  });

  it('is one change where the dashes go round its corners', () => {
    for (const [width, height] of [[8, 8], [12, 12], [20, 10], [20, 20], [40, 12], [60, 40], [6, 60], [100, 5]] as const) {
      const corners = frame(width, height);
      for (const pattern of PATTERNS) {
        for (const pen of [0.5, 0.25]) {
          const broken = round(corners, { ...pattern, width: pen });
          const what = `${width} × ${height}, ${pattern.dash}/${pattern.gap}, ${pen}`;
          for (const [older, newer] of [[solid(corners), broken], [broken, solid(corners)]] as const) {
            const items = listed(older, newer);
            expect(items.map(({ kind }) => kind), what).toEqual(['changed']);
            expect(items[0]!.oldCount, what).toBeUndefined();
            expect(items[0]!.count, what).toBeLessThanOrEqual(4);
            // It is framed as a whole, or as far as it has gaps.
            const { x, y, width: w, height: h } = items[0]!.now!;
            expect(Math.max(100 - x, 100 - y, x + w - 100 - width, y + h - 100 - height), what).toBeLessThan(0.01);
            expect(w * h, what).toBeGreaterThan(0.5 * width * height);
          }
        }
      }
    }
  });

  it('goes on round corners that are rounded off with a curve', () => {
    const [x0, y0, x1, y1, r] = [100, 100, 150, 140, 3];
    const k = 0.5523 * r;
    const curve = (...pts: number[]): StrokeEntity => ({ kind: 'curve', pts, width: 0.5, color: '#000000' });
    const corners = [
      curve(x1 - r, y0, x1 - r + k, y0, x1, y0 + r - k, x1, y0 + r),
      curve(x1, y1 - r, x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1),
      curve(x0 + r, y1, x0 + r - k, y1, x0, y1 - r + k, x0, y1 - r),
      curve(x0, y0 + r, x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0),
    ];
    const straight: [Corner, Corner][] = [[[x0 + r, y0], [x1 - r, y0]], [[x1, y0 + r], [x1, y1 - r]], [[x1 - r, y1], [x0 + r, y1]], [[x0, y1 - r], [x0, y0 + r]]];
    const through = straight.map(([a, b]) => line(a, b));
    for (const pattern of PATTERNS) {
      const broken = straight.flatMap(([a, b]) => side(a, b, pattern));
      // It has no corner: the four sides are one line.
      expect(told([...corners, ...through], [...corners, ...broken])).toEqual(['changed 1']);
      expect(told([...corners, ...broken], [...corners, ...through])).toEqual(['changed 1']);
    }
    // A corner that is gone is a corner gone.
    expect(told([...corners, ...through], [...corners.slice(1), ...through])).toEqual(['removed 1']);
    expect(told([...corners, ...through], [corners[1]!, corners[3]!, ...through])).toEqual(['removed 1', 'removed 1']);
  });

  it('goes on along arcs drawn in short pieces, and to where it meets a wall', () => {
    // The end of a pipe out of a wall: two sides, and half a circle between them.
    const [r, long] = [8, 14];
    const arc = Array.from({ length: 13 }, (_, k): Corner => [100 + long + r * Math.sin((k * Math.PI) / 12), 100 - r * Math.cos((k * Math.PI) / 12)]);
    const outline: Corner[] = [[100, 100 - r], ...arc, [100, 100 + r]];
    const wall = [line([100, 60], [100, 140], 1)];
    for (const pattern of PATTERNS.slice(1)) {
      for (const pen of [0.5, 0.25]) {
        const broken = round(outline, { ...pattern, width: pen });
        const what = `${pattern.dash}/${pattern.gap}, ${pen}`;
        expect(told([...wall, ...solid(outline)], [...wall, ...broken]), what).toEqual([expect.stringMatching(/^changed [123]$/)]);
        expect(told([...wall, ...broken], [...wall, ...solid(outline)]), what).toEqual([expect.stringMatching(/^changed [123]$/)]);
      }
    }
  });

  it('is found where other lines end at its corners too', () => {
    const corners = frame(20, 20);
    const more = corners.slice(0, 4).flatMap(([x, y]) => [line([x, y], [x < 110 ? x - 30 : x + 30, y < 110 ? y - 20 : y + 20])]);
    for (const pattern of PATTERNS) {
      const broken = sides(corners, pattern);
      expect(told([...more, ...solid(corners)], [...more, ...broken])).toEqual(['changed 4']);
      expect(told([...more, ...broken], [...more, ...solid(corners)])).toEqual(['changed 4']);
    }
  });

  it('is one of two next to each other', () => {
    const [here, there] = [frame(12, 12), frame(12, 12).map(([x, y]): Corner => [x + 20, y])];
    const pattern = { dash: 6, gap: 3 };
    expect(told([...solid(here), ...solid(there)], [...sides(here, pattern), ...sides(there, pattern)])).toEqual(['changed 4', 'changed 4']);
  });
});

describe('gaps that are none of dashes', () => {
  const wall = [line([100, 100], [220, 100])];
  /** The wall without the stretches between these. */
  const open = (...openings: Corner[]) => {
    const at = [0, ...openings.flat(), 120];
    return Array.from({ length: at.length / 2 }, (_, k) => line([100 + at[2 * k]!, 100], [100 + at[2 * k + 1]!, 100]));
  };

  it('are openings: each is a piece of the line taken out', () => {
    expect(told(wall, open([40, 46]))).toEqual(['removed 1']);
    // Far apart, or of other widths.
    expect(told(wall, open([10, 13], [100, 103]))).toEqual(['removed 1', 'removed 1']);
    expect(told(wall, open([40, 48], [70, 73]))).toEqual(['removed 1', 'removed 1']);
    expect(told(wall, open([30, 45], [75, 90]))).toEqual(['removed 1', 'removed 1']);
  });

  it('are openings where there is a line across at either end, as wide as one another too', () => {
    // Two windows of one width in a wall, each between its jambs: two places.
    const faces = (y: number) => open([30, 38], [60, 68]).map(({ pts }) => line([pts[0]!, y], [pts[2]!, y]));
    const jambs = [30, 38, 60, 68].map((x) => line([100 + x, 100], [100 + x, 104]));
    const panes = [30, 60].map((x) => line([100 + x, 102], [108 + x, 102]));
    const windows = [...faces(100), ...faces(104), ...jambs, ...panes];
    const closed = [...wall, line([100, 104], [220, 104])];
    for (const [older, newer] of [[closed, windows], [windows, closed]] as const) {
      expect(listed(older, newer).map(({ kind, was, now }) => [kind, was!.x, was!.width, now!.x, now!.width])).toEqual([['changed', 130, 8, 130, 8], ['changed', 160, 8, 160, 8]]);
    }
  });

  it('are places for marks that are set into a line', () => {
    // Two instruments of one size in a pipe, and the pipe without them.
    const ring = (x: number) => Array.from({ length: 16 }, (_, k) => [k, k + 1].map((n): Corner => [x + 4 * Math.cos((n * Math.PI) / 8), 100 + 4 * Math.sin((n * Math.PI) / 8)])).map(([a, b]) => line(a!, b!));
    const pipe = [...open([36, 44], [60, 68]), ...ring(140), ...ring(164)];
    expect(told(wall, pipe)).toEqual(['changed 1 → 16', 'changed 1 → 16']);
    expect(told(pipe, wall)).toEqual(['changed 16 → 1', 'changed 16 → 1']);
  });

  it('stay with what they are of: an opening in a frame that is dashed now', () => {
    const corners = frame(60, 40);
    const pattern = { dash: 3, gap: 1.5 };
    const broken = sides(corners, pattern).filter(({ pts }) => !(pts[1] === 100 && pts[3] === 100 && pts[0]! > 120 && pts[2]! < 140));
    const items = told(solid(corners), broken);
    expect(items).toContain('removed 1');
    expect(items.filter((item) => item !== 'removed 1')).toHaveLength(1);
  });

  it('are no gaps where the lines they are between were never one', () => {
    // The rungs of a ladder end on its rails: three that are gone are three lines gone.
    const rails = [line([100, 100], [100, 200]), line([106, 100], [106, 200])];
    const rungs = (gone: readonly number[]) => Array.from({ length: 9 }, (_, n) => n).filter((n) => !gone.includes(n)).map((n) => line([100, 110 + 10 * n], [106, 110 + 10 * n]));
    expect(told([...rails, ...rungs([])], [...rails, ...rungs([2, 3, 4])])).toEqual(['removed 1', 'removed 1', 'removed 1']);
  });

  it('are not looked for in lines put into a frame', () => {
    const corners = frame(12, 12);
    const cross = [line(corners[0]!, corners[2]!), line(corners[1]!, corners[3]!)];
    expect(told(solid(corners), [...solid(corners), ...cross])).toEqual(['added 2']);
    expect(told([...solid(corners), ...cross], solid(corners))).toEqual(['removed 2']);
  });
});

describe('a short line with one gap', () => {
  const short = [line([100, 100], [112, 100])];
  it('is dashed now where the sheet has such dashes', () => {
    for (const pattern of [{ dash: 5, gap: 2 }, { dash: 6, gap: 3 }]) {
      const broken = side([100, 100], [112, 100], pattern);
      expect(broken).toHaveLength(2);
      expect(told([...short, ...row(pattern)], [...broken, ...row(pattern)])).toEqual(['changed 1']);
      expect(told([...broken, ...row(pattern)], [...short, ...row(pattern)])).toEqual(['changed 1']);
      // Nothing says that it is one of a dash.
      expect(told(short, broken)).toEqual(['removed 1']);
    }
  });

  it('is so in a line no longer than its dashes, not in a long one', () => {
    const pattern = { dash: 6, gap: 3 };
    const long = [line([100, 100], [220, 100])];
    const open = [line([100, 100], [158, 100]), line([161, 100], [220, 100])];
    expect(told([...long, ...row(pattern)], [...open, ...row(pattern)])).toEqual(['removed 1']);
  });

  it('is none where two short ones happen to lie on a long one', () => {
    const pattern = { dash: 7, gap: 3 };
    const two = [line([150, 100.2], [157, 100.2]), line([160, 100.2], [167, 100.2])];
    const long = [line([100, 100], [220, 100])];
    expect(told([...two, ...row(pattern)], [...long, ...row(pattern)])).toEqual(told(two, long));
    expect(told([...long, ...row(pattern)], [...two, ...row(pattern)])).toEqual(told(long, two));
  });

  it('has its gap within it, not at a corner: the head of an arrow that is a little further on', () => {
    const head = (x: number) => [line([x, 100], [x + 8, 101.6]), line([x, 100], [x + 8, 98.4]), line([x, 100], [x + 30, 100])];
    for (const gap of [2.4, 3]) {
      const dashes = row({ dash: 7, gap });
      expect(told([...head(101.4), ...dashes], [...head(100), ...dashes])).toEqual(told(head(101.4), head(100)));
      expect(told([...head(100), ...dashes], [...head(101.4), ...dashes])).toEqual(told(head(100), head(101.4)));
    }
  });
});
