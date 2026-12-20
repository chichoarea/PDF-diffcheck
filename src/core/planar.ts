import type { Point, Rect } from './geometry';

// Plane geometry the pipeline needs: which part of a segment lies inside an
// outline (clip regions, opaque fills), interval sets along a line, distances,
// and a grid to find neighbours without comparing everything to everything.

/** A closed outline; the last point connects back to the first. */
export type Polygon = readonly Point[];

/** [start, end] with start <= end. Along a segment these are parameters 0..1. */
export type Interval = [number, number];

// ---- Interval sets (sorted, disjoint) ----

/** Sorts and merges; intervals closer than `join` become one. */
export function mergeIntervals(intervals: readonly Interval[], join: number): Interval[] {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start - last[1] <= join) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/** Both arguments sorted and disjoint. */
export function intersectIntervals(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const start = Math.max(a[i]![0], b[j]![0]);
    const end = Math.min(a[i]![1], b[j]![1]);
    if (end > start) out.push([start, end]);
    if (a[i]![1] < b[j]![1]) i++;
    else j++;
  }
  return out;
}

/** a minus b. Both sorted and disjoint. */
export function subtractIntervals(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  let j = 0;
  for (const [start, end] of a) {
    let at = start;
    while (j < b.length && b[j]![1] <= at) j++;
    let k = j;
    while (k < b.length && b[k]![0] < end) {
      if (b[k]![0] > at) out.push([at, b[k]![0]]);
      at = Math.max(at, b[k]![1]);
      k++;
    }
    if (at < end) out.push([at, end]);
  }
  return out;
}

// ---- Outlines ----

/** Winding number of the outlines around p (0 = outside for the non-zero rule). */
function winding(p: Point, polygons: readonly Polygon[]): number {
  let count = 0;
  for (const polygon of polygons) {
    for (let i = 0, n = polygon.length; i < n; i++) {
      const a = polygon[i]!;
      const b = polygon[(i + 1) % n]!;
      const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
      if (a.y <= p.y) {
        if (b.y > p.y && side > 0) count++;
      } else if (b.y <= p.y && side < 0) {
        count--;
      }
    }
  }
  return count;
}

/** `evenOdd` selects the even-odd fill rule; otherwise non-zero winding. */
export function pointInPolygons(p: Point, polygons: readonly Polygon[], evenOdd: boolean): boolean {
  const w = winding(p, polygons);
  return evenOdd ? (w & 1) !== 0 : w !== 0;
}

/**
 * The parts of segment a→b that lie inside the outlines, as parameter
 * intervals (0 at a, 1 at b). Exact for any outline: the segment is cut where
 * it crosses an edge, and each piece is classified by its midpoint.
 */
export function insideIntervals(
  a: Point,
  b: Point,
  polygons: readonly Polygon[],
  evenOdd: boolean,
): Interval[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const cuts = [0, 1];
  for (const polygon of polygons) {
    for (let i = 0, n = polygon.length; i < n; i++) {
      const c = polygon[i]!;
      const d = polygon[(i + 1) % n]!;
      const ex = d.x - c.x;
      const ey = d.y - c.y;
      const denominator = dx * ey - dy * ex;
      if (denominator === 0) continue; // parallel: no single crossing point
      const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / denominator;
      const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / denominator;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
  }
  cuts.sort((p, q) => p - q);
  const inside: Interval[] = [];
  for (let i = 1; i < cuts.length; i++) {
    const start = cuts[i - 1]!;
    const end = cuts[i]!;
    if (end - start < 1e-12) continue;
    const mid = (start + end) / 2;
    if (pointInPolygons({ x: a.x + dx * mid, y: a.y + dy * mid }, polygons, evenOdd)) {
      inside.push([start, end]);
    }
  }
  return mergeIntervals(inside, 1e-12);
}

// ---- Distances ----

export function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

const orient = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Shortest distance between segments a–b and c–d; 0 if they cross or touch. */
export function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return 0;
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  );
}

// ---- Curves ----

/**
 * A cubic Bézier (x0,y0, x1,y1, x2,y2, x3,y3) as a chain of points that stays
 * within `tolerance` of it. Both ends are included exactly.
 */
export function flattenCubic(c: readonly number[], tolerance: number): Point[] {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = c as [
    number, number, number, number, number, number, number, number,
  ];
  // The curve leaves its chord by at most 3/4 of the larger second difference,
  // and that shrinks with the square of the number of pieces.
  const bend = Math.max(
    Math.hypot(x0 - 2 * x1 + x2, y0 - 2 * y1 + y2),
    Math.hypot(x1 - 2 * x2 + x3, y1 - 2 * y2 + y3),
  );
  const pieces = Math.min(256, Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / tolerance))));
  const points: Point[] = [{ x: x0, y: y0 }];
  for (let i = 1; i < pieces; i++) {
    const t = i / pieces;
    const s = 1 - t;
    const w0 = s * s * s;
    const w1 = 3 * s * s * t;
    const w2 = 3 * s * t * t;
    const w3 = t * t * t;
    points.push({
      x: w0 * x0 + w1 * x1 + w2 * x2 + w3 * x3,
      y: w0 * y0 + w1 * y1 + w2 * y2 + w3 * y3,
    });
  }
  points.push({ x: x3, y: y3 });
  return points;
}

// ---- Neighbour search ----

/** A uniform grid over boxes. `query` returns every item whose box may overlap. */
export class Grid<T> {
  readonly #cell: number;
  readonly #cells = new Map<number, T[]>();

  constructor(cellSize: number) {
    this.#cell = cellSize;
  }

  // Two 26-bit halves in one double-precision key: exact up to ±33 million cells.
  #key(ix: number, iy: number): number {
    return (ix + 0x2000000) * 0x4000000 + (iy + 0x2000000);
  }

  insert(box: Rect, item: T): void {
    const x0 = Math.floor(box.x / this.#cell);
    const y0 = Math.floor(box.y / this.#cell);
    const x1 = Math.floor((box.x + box.width) / this.#cell);
    const y1 = Math.floor((box.y + box.height) / this.#cell);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const key = this.#key(ix, iy);
        const list = this.#cells.get(key);
        if (list) list.push(item);
        else this.#cells.set(key, [item]);
      }
    }
  }

  /**
   * Enters a segment under every cell its body passes through. A long slanted
   * segment goes in piece by piece, or its bounding box would fill the grid.
   */
  insertSegment(x0: number, y0: number, x1: number, y1: number, pad: number, item: T): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / this.#cell));
    for (let s = 0; s < steps; s++) {
      const ax = x0 + ((x1 - x0) * s) / steps;
      const ay = y0 + ((y1 - y0) * s) / steps;
      const bx = x0 + ((x1 - x0) * (s + 1)) / steps;
      const by = y0 + ((y1 - y0) * (s + 1)) / steps;
      this.insert(
        {
          x: Math.min(ax, bx) - pad,
          y: Math.min(ay, by) - pad,
          width: Math.abs(ax - bx) + 2 * pad,
          height: Math.abs(ay - by) + 2 * pad,
        },
        item,
      );
    }
  }

  /** Everything entered near the body of a segment, each item once. */
  querySegment(x0: number, y0: number, x1: number, y1: number, pad: number): T[] {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / this.#cell));
    if (steps === 1) {
      return this.query({
        x: Math.min(x0, x1) - pad,
        y: Math.min(y0, y1) - pad,
        width: Math.abs(x0 - x1) + 2 * pad,
        height: Math.abs(y0 - y1) + 2 * pad,
      });
    }
    const seen = new Set<T>();
    for (let s = 0; s < steps; s++) {
      const ax = x0 + ((x1 - x0) * s) / steps;
      const ay = y0 + ((y1 - y0) * s) / steps;
      const bx = x0 + ((x1 - x0) * (s + 1)) / steps;
      const by = y0 + ((y1 - y0) * (s + 1)) / steps;
      for (const item of this.query({
        x: Math.min(ax, bx) - pad,
        y: Math.min(ay, by) - pad,
        width: Math.abs(ax - bx) + 2 * pad,
        height: Math.abs(ay - by) + 2 * pad,
      })) {
        seen.add(item);
      }
    }
    return [...seen];
  }

  query(box: Rect): T[] {
    const x0 = Math.floor(box.x / this.#cell);
    const y0 = Math.floor(box.y / this.#cell);
    const x1 = Math.floor((box.x + box.width) / this.#cell);
    const y1 = Math.floor((box.y + box.height) / this.#cell);
    if (x0 === x1 && y0 === y1) return [...(this.#cells.get(this.#key(x0, y0)) ?? [])];
    const seen = new Set<T>();
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const list = this.#cells.get(this.#key(ix, iy));
        if (list) for (const item of list) seen.add(item);
      }
    }
    return [...seen];
  }
}
