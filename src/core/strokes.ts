import type { Rect } from './geometry';
import type { StrokeParams } from './params';
import { Grid } from './planar';
import type { VisibleStroke } from './visibility';

// Pipeline step 4 for strokes: one canonical list, whatever way the drawing
// was written. Straight lines become maximal segments — collinear pieces that
// touch or overlap are one line, and a line has no drawing direction — so a
// wall drawn in one go and the same wall drawn in three pieces are equal.

export interface StrokeEntity {
  kind: 'line' | 'curve';
  /** Line: x0, y0, x1, y1. Curve: four Bézier points. Start is the lesser end. */
  pts: number[];
  width: number;
  color: string;
}

const round = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

export function strokeBounds(stroke: { pts: readonly number[] }): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  // For a curve the control points bound it (convex hull property).
  for (let i = 0; i < stroke.pts.length; i += 2) {
    x0 = Math.min(x0, stroke.pts[i]!);
    y0 = Math.min(y0, stroke.pts[i + 1]!);
    x1 = Math.max(x1, stroke.pts[i]!);
    y1 = Math.max(y1, stroke.pts[i + 1]!);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Start at the end with the smaller x (then y), so direction carries no meaning. */
function oriented(pts: readonly number[]): number[] {
  const n = pts.length;
  const startFirst = pts[0]! < pts[n - 2]! || (pts[0] === pts[n - 2] && pts[1]! <= pts[n - 1]!);
  if (startFirst) return [...pts];
  const out: number[] = [];
  for (let i = n - 2; i >= 0; i -= 2) out.push(pts[i]!, pts[i + 1]!);
  return out;
}

interface Line {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  length: number;
}

/**
 * Cell sizes of the grids that find the pieces of a line, finest first. A
 * line goes into the first grid whose cells are at least its length, and the
 * longest into the last one, along their body: so neither thousands of tiny
 * pieces in one place (a sheet drawn in dots) nor lines across the whole
 * sheet fill one cell with everything.
 */
const GRID_CELLS = [1, 8, 64];

/** Distance from (x, y) to the infinite line through `line`. */
const offLine = (line: Line, x: number, y: number) =>
  Math.abs((line.x1 - line.x0) * (y - line.y0) - (line.y1 - line.y0) * (x - line.x0)) / line.length;

/** Position of (x, y) along `line`, in points from its start. */
const along = (line: Line, x: number, y: number) =>
  ((x - line.x0) * (line.x1 - line.x0) + (y - line.y0) * (line.y1 - line.y0)) / line.length;

/** Maximal segments of one style. */
function mergeCollinear(lines: Line[], params: StrokeParams): Line[] {
  const parent = lines.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };

  // Every line is findable from any cell its body passes through, in the grid
  // for its length. Where two pieces are one line (below), an end of the
  // shorter is within lineTolerance across and joinTolerance along of the
  // longer's body, so padding the body by both finds every such pair.
  const grids = GRID_CELLS.map((cell) => new Grid<number>(cell));
  const pad = params.joinTolerance + params.lineTolerance;
  lines.forEach((line, i) => {
    const fits = GRID_CELLS.findIndex((cell) => line.length <= cell);
    const grid = grids[fits < 0 ? grids.length - 1 : fits]!;
    grid.insertSegment(line.x0, line.y0, line.x1, line.y1, pad, i);
  });

  // Two pieces are one line if the shorter lies on the longer's line and
  // their extents along it touch.
  const sameLine = (i: number, j: number): boolean => {
    const [long, short] = lines[i]!.length >= lines[j]!.length ? [lines[i]!, lines[j]!] : [lines[j]!, lines[i]!];
    if (
      offLine(long, short.x0, short.y0) > params.lineTolerance ||
      offLine(long, short.x1, short.y1) > params.lineTolerance
    ) {
      return false;
    }
    const s0 = along(long, short.x0, short.y0);
    const s1 = along(long, short.x1, short.y1);
    return (
      Math.max(s0, s1) >= -params.joinTolerance &&
      Math.min(s0, s1) <= long.length + params.joinTolerance
    );
  };

  lines.forEach((line, i) => {
    // Pieces that touch or overlap have an end of one on the body of the other.
    for (const [x, y] of [
      [line.x0, line.y0],
      [line.x1, line.y1],
    ] as const) {
      for (const grid of grids) {
        for (const j of grid.query({ x, y, width: 0, height: 0 })) {
          if (j === i) continue;
          const a = find(i);
          const b = find(j);
          if (a !== b && sameLine(i, j)) parent[Math.max(a, b)] = Math.min(a, b);
        }
      }
    }
  });

  const groups = new Map<number, number[]>();
  lines.forEach((_, i) => {
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(i);
    else groups.set(root, [i]);
  });

  const out: Line[] = [];
  for (const members of groups.values()) {
    if (members.length === 1) {
      out.push(lines[members[0]!]!);
      continue;
    }
    // The chain must be straight as a whole, not just link by link: measure
    // every end against the longest piece. A curve drawn as short lines fails
    // this and is left exactly as drawn.
    let longest = lines[members[0]!]!;
    for (const m of members) if (lines[m]!.length > longest.length) longest = lines[m]!;
    let straight = true;
    let min = { s: Infinity, x: 0, y: 0 };
    let max = { s: -Infinity, x: 0, y: 0 };
    for (const m of members) {
      const line = lines[m]!;
      for (const [x, y] of [
        [line.x0, line.y0],
        [line.x1, line.y1],
      ] as const) {
        if (offLine(longest, x, y) > 2 * params.lineTolerance) straight = false;
        const s = along(longest, x, y);
        if (s < min.s) min = { s, x, y };
        if (s > max.s) max = { s, x, y };
      }
    }
    if (!straight) {
      for (const m of members) out.push(lines[m]!);
      continue;
    }
    out.push({ x0: min.x, y0: min.y, x1: max.x, y1: max.y, length: max.s - min.s });
  }
  return out;
}

const compare = (a: StrokeEntity, b: StrokeEntity) => {
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
  for (let i = 0; i < a.pts.length; i++) {
    if (a.pts[i] !== b.pts[i]) return a.pts[i]! - b.pts[i]!;
  }
  return a.width - b.width || (a.color < b.color ? -1 : a.color > b.color ? 1 : 0);
};

export function normalizeStrokes(visible: readonly VisibleStroke[], params: StrokeParams): StrokeEntity[] {
  const out: StrokeEntity[] = [];

  // ---- Lines: merge per style ----
  const byStyle = new Map<string, { width: number; color: string; lines: Line[] }>();
  for (const stroke of visible) {
    if (stroke.kind !== 'line') continue;
    // Order the input first, so the result cannot depend on drawing order.
    const [x0, y0, x1, y1] = oriented(stroke.pts) as [number, number, number, number];
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length < params.minLength) continue;
    const width = round(stroke.width);
    const key = `${stroke.color}|${width}`;
    let style = byStyle.get(key);
    if (!style) byStyle.set(key, (style = { width, color: stroke.color, lines: [] }));
    style.lines.push({ x0, y0, x1, y1, length });
  }
  for (const { width, color, lines } of byStyle.values()) {
    lines.sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0 || a.x1 - b.x1 || a.y1 - b.y1);
    for (const line of mergeCollinear(lines, params)) {
      out.push({
        kind: 'line',
        pts: oriented([round(line.x0), round(line.y0), round(line.x1), round(line.y1)]),
        width,
        color,
      });
    }
  }

  // ---- Curves: as drawn, without duplicates ----
  const seen = new Set<string>();
  for (const stroke of visible) {
    if (stroke.kind !== 'curve') continue;
    const pts = oriented(stroke.pts.map(round));
    const width = round(stroke.width);
    const key = `${pts.join(',')}|${stroke.color}|${width}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: 'curve', pts, width, color: stroke.color });
  }

  return out.sort(compare);
}
