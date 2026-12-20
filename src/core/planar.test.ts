import { describe, expect, it } from 'vitest';
import {
  Grid,
  flattenCubic,
  insideIntervals,
  intersectIntervals,
  mergeIntervals,
  pointInPolygons,
  segmentDistance,
  subtractIntervals,
  type Interval,
} from './planar';

const square = (x: number, y: number, s: number) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

const close = (got: Interval[], want: Interval[]) => {
  expect(got).toHaveLength(want.length);
  got.forEach(([a, b], i) => {
    expect(a).toBeCloseTo(want[i]![0], 9);
    expect(b).toBeCloseTo(want[i]![1], 9);
  });
};

describe('interval sets', () => {
  it('merges overlapping and abutting intervals, sorted', () => {
    close(mergeIntervals([[5, 7], [0, 2], [2, 3], [6, 9]], 0), [[0, 3], [5, 9]]);
  });
  it('joins across a gap no wider than the tolerance, and no further', () => {
    close(mergeIntervals([[0, 1], [1.01, 2], [2.5, 3]], 0.02), [[0, 2], [2.5, 3]]);
  });
  it('intersects', () => {
    close(intersectIntervals([[0, 4], [6, 10]], [[3, 7], [9, 12]]), [[3, 4], [6, 7], [9, 10]]);
    close(intersectIntervals([[0, 1]], []), []);
  });
  it('subtracts', () => {
    close(subtractIntervals([[0, 10]], [[2, 3], [5, 7]]), [[0, 2], [3, 5], [7, 10]]);
    close(subtractIntervals([[0, 10]], [[-1, 11]]), []);
    close(subtractIntervals([[0, 4], [6, 8]], [[3, 7]]), [[0, 3], [7, 8]]);
  });
});

describe('pointInPolygons', () => {
  it('tells inside from outside', () => {
    expect(pointInPolygons({ x: 5, y: 5 }, [square(0, 0, 10)], false)).toBe(true);
    expect(pointInPolygons({ x: 15, y: 5 }, [square(0, 0, 10)], false)).toBe(false);
  });
  it('treats a hole by the fill rule: even-odd makes it a hole, same winding does not', () => {
    const outer = square(0, 0, 10);
    const inner = square(4, 4, 2); // same direction as the outer square
    expect(pointInPolygons({ x: 5, y: 5 }, [outer, inner], true)).toBe(false);
    expect(pointInPolygons({ x: 5, y: 5 }, [outer, inner], false)).toBe(true);
    expect(pointInPolygons({ x: 5, y: 5 }, [outer, [...inner].reverse()], false)).toBe(false);
  });
  it('handles a concave outline', () => {
    const l = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(pointInPolygons({ x: 2, y: 8 }, [l], false)).toBe(true);
    expect(pointInPolygons({ x: 8, y: 8 }, [l], false)).toBe(false);
  });
});

describe('insideIntervals', () => {
  const box = [square(10, 0, 10)];
  it('gives the part of a segment that is inside', () => {
    close(insideIntervals({ x: 0, y: 5 }, { x: 40, y: 5 }, box, false), [[0.25, 0.5]]);
  });
  it('is everything for a segment that lies inside, nothing for one outside', () => {
    close(insideIntervals({ x: 12, y: 5 }, { x: 18, y: 5 }, box, false), [[0, 1]]);
    close(insideIntervals({ x: 0, y: 50 }, { x: 40, y: 50 }, box, false), []);
  });
  it('enters and leaves a concave outline more than once', () => {
    const u = [
      [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 10 },
        { x: 20, y: 10 },
        { x: 20, y: 4 },
        { x: 10, y: 4 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
    ];
    close(insideIntervals({ x: -10, y: 8 }, { x: 40, y: 8 }, u, false), [[0.2, 0.4], [0.6, 0.8]]);
  });
  it('works for a slanted segment', () => {
    close(insideIntervals({ x: 0, y: -10 }, { x: 40, y: 30 }, box, false), [[0.25, 0.5]]);
  });
});

describe('segmentDistance', () => {
  const p = (x: number, y: number) => ({ x, y });
  it('is zero for crossing segments', () => {
    expect(segmentDistance(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(0);
  });
  it('is the gap between parallel segments', () => {
    expect(segmentDistance(p(0, 0), p(10, 0), p(0, 3), p(10, 3))).toBeCloseTo(3);
  });
  it('is measured from the nearest end otherwise', () => {
    expect(segmentDistance(p(0, 0), p(10, 0), p(13, 4), p(20, 4))).toBeCloseTo(5);
  });
  it('is zero when one merely touches the other', () => {
    expect(segmentDistance(p(0, 0), p(10, 0), p(5, 0), p(5, 8))).toBe(0);
  });
});

describe('flattenCubic', () => {
  // A quarter circle of radius 100, the usual four-point approximation.
  const k = 55.2285;
  const arc = [100, 0, 100, k, k, 100, 0, 100];
  it('starts and ends on the curve ends', () => {
    const points = flattenCubic(arc, 0.1);
    expect(points[0]).toEqual({ x: 100, y: 0 });
    expect(points.at(-1)).toEqual({ x: 0, y: 100 });
  });
  it('stays within the tolerance of the true curve', () => {
    const points = flattenCubic(arc, 0.1);
    for (let i = 1; i < points.length; i++) {
      const mx = (points[i - 1]!.x + points[i]!.x) / 2;
      const my = (points[i - 1]!.y + points[i]!.y) / 2;
      expect(Math.abs(Math.hypot(mx, my) - 100)).toBeLessThan(0.15);
    }
  });
  it('uses more pieces for a tighter tolerance and one for a straight "curve"', () => {
    expect(flattenCubic(arc, 0.01).length).toBeGreaterThan(flattenCubic(arc, 1).length);
    expect(flattenCubic([0, 0, 10, 0, 20, 0, 30, 0], 0.1)).toHaveLength(2);
  });
});

describe('Grid', () => {
  it('returns what overlaps the queried box, each item once', () => {
    const grid = new Grid<string>(10);
    grid.insert({ x: 0, y: 0, width: 35, height: 5 }, 'long');
    grid.insert({ x: 100, y: 100, width: 1, height: 1 }, 'far');
    grid.insert({ x: 12, y: 2, width: 1, height: 1 }, 'dot');
    expect(grid.query({ x: 11, y: 0, width: 15, height: 4 }).sort()).toEqual(['dot', 'long']);
    expect(grid.query({ x: 60, y: 60, width: 5, height: 5 })).toEqual([]);
  });
  it('handles negative coordinates', () => {
    const grid = new Grid<number>(10);
    grid.insert({ x: -15, y: -15, width: 2, height: 2 }, 1);
    expect(grid.query({ x: -20, y: -20, width: 10, height: 10 })).toEqual([1]);
  });
});
