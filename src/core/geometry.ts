// Shared geometry. All page coordinates are PDF points with the origin at the
// page's top-left corner and y pointing down.

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Uniform scale followed by a translation: p' = p * scale + (dx, dy). */
export interface Similarity {
  scale: number;
  dx: number;
  dy: number;
}

export const IDENTITY: Similarity = { scale: 1, dx: 0, dy: 0 };

export const isIdentity = (t: Similarity) => t.scale === 1 && t.dx === 0 && t.dy === 0;

export function applyToPoint(t: Similarity, p: Point): Point {
  return { x: p.x * t.scale + t.dx, y: p.y * t.scale + t.dy };
}

export function applyToRect(t: Similarity, r: Rect): Rect {
  return {
    x: r.x * t.scale + t.dx,
    y: r.y * t.scale + t.dy,
    width: r.width * t.scale,
    height: r.height * t.scale,
  };
}

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** How long it is from the first of the points to the last, by way of the others. */
export const lengthAlong = (points: readonly Point[]) => points.reduce((sum, p, k) => (k === 0 ? 0 : sum + distance(points[k - 1]!, p)), 0);

export const center = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

export function intersectionArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function containsPoint(r: Rect, p: Point, margin = 0): boolean {
  return (
    p.x >= r.x - margin &&
    p.x <= r.x + r.width + margin &&
    p.y >= r.y - margin &&
    p.y <= r.y + r.height + margin
  );
}

/** Whether a line (4 numbers) or a curve (8) lies in a box, or no more than `slack` outside it. */
export function liesIn(box: Rect, pts: readonly number[], slack: number): boolean {
  for (let n = 0; n < pts.length; n += 2) {
    const [x, y] = [pts[n]!, pts[n + 1]!];
    if (x < box.x - slack || x > box.x + box.width + slack || y < box.y - slack || y > box.y + box.height + slack) return false;
  }
  return true;
}

/** The stretch of the line through `a` in the direction (ux, uy) that lies in a box, in lengths of it from `a`; null if none does. */
export function stretchIn(box: Rect, a: Point, ux: number, uy: number): [number, number] | null {
  let [from, to] = [-Infinity, Infinity];
  for (const [start, rate, low, high] of [
    [a.x, ux, box.x, box.x + box.width],
    [a.y, uy, box.y, box.y + box.height],
  ] as const) {
    if (Math.abs(rate) < 1e-9) {
      if (start < low || start > high) return null;
      continue;
    }
    const [p, q] = [(low - start) / rate, (high - start) / rate];
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  return from < to ? [from, to] : null;
}

export function boundsOfPoints(points: readonly Point[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}


export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}
