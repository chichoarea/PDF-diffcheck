import type { Point, Rect } from './geometry';
import { Grid, type Interval } from './planar';

/** A text on a sheet, as far as the lines around it go. */
export interface TextBox {
  bbox: Rect;
  size: number;
}

/** Where a text stands on a straight line, in points from the first of the two points it was asked with. */
export interface Stand {
  /** The stretch of the line in the text's box; null if it only passes beside it. */
  box: Interval | null;
  /** How far around its box a line may be kept clear of it, and the stretch of the line within that. */
  around: number;
  clear: Interval;
  size: number;
}

/** The stretch of the line through `a` in the direction (ux, uy) that lies in a box. */
function stretchIn(box: Rect, a: Point, ux: number, uy: number): Interval | null {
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

/**
 * Looks up the texts that a straight line passes between two points, and
 * those next to them on it, before and after: a line that is kept clear of
 * texts side by side stops at the first and goes on after the last. It may be
 * kept off a text by up to `around` times its size.
 */
export function standsOf(texts: readonly TextBox[], around: number): (a: Point, b: Point) => Stand[] {
  const boxes = texts.map(({ bbox, size }): Rect => {
    const pad = around * size;
    return { x: bbox.x - pad, y: bbox.y - pad, width: bbox.width + 2 * pad, height: bbox.height + 2 * pad };
  });
  const grid = new Grid<number>(32);
  boxes.forEach((box, k) => grid.insert(box, k));
  return (a, b) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) return [];
    const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
    const found = new Map<number, Stand>();
    let [from, to] = [0, length];
    for (let before = -1; before < found.size; ) {
      before = found.size;
      for (const k of grid.querySegment(a.x + ux * from, a.y + uy * from, a.x + ux * to, a.y + uy * to, 0)) {
        if (found.has(k)) continue;
        const clear = stretchIn(boxes[k]!, a, ux, uy);
        if (!clear || clear[1] < from || clear[0] > to) continue;
        const { bbox, size } = texts[k]!;
        found.set(k, { box: stretchIn(bbox, a, ux, uy), around: around * size, clear, size });
      }
      for (const { clear } of found.values()) [from, to] = [Math.min(from, clear[0]), Math.max(to, clear[1])];
    }
    return [...found.values()];
  };
}

/**
 * The texts a gap in the line is there for: it is within what may be kept
 * clear of them, and at least as long as they are, give or take that. None
 * where it is there for something else.
 */
export function textsOfGap([from, to]: Interval, stands: readonly Stand[], within: number): readonly Stand[] {
  const at = stands.filter(({ clear }) => clear[0] < to && clear[1] > from).sort((a, b) => a.clear[0] - b.clear[0]);
  let reached = from + within;
  for (const { clear } of at) if (clear[0] <= reached) reached = Math.max(reached, clear[1] + within);
  const long = at.every(({ box, around }) => !box || box[1] <= from || box[0] >= to || (from <= box[0] + around && to >= box[1] - around));
  return reached >= to && long ? at : [];
}
