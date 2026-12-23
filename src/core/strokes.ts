import { dashedLines, type Piece } from './dashes';
import type { Rect } from './geometry';
import type { StrokeParams } from './params';
import { Grid, mergeIntervals, type Interval } from './planar';
import type { VisibleStroke } from './visibility';

// Pipeline step 4 for strokes: one canonical list, whatever way the drawing
// was written. Straight lines become maximal segments — collinear pieces that
// touch or overlap are one line, and a line has no drawing direction — so a
// wall drawn in one go and the same wall drawn in three pieces are equal. So
// is a rule that is cut where others cross it. A dashed line is one line as
// well, drawn with a dash pattern or dash by dash.

export interface StrokeEntity {
  kind: 'line' | 'curve';
  /** Line: x0, y0, x1, y1. Curve: four Bézier points. Start is the lesser end. */
  pts: number[];
  width: number;
  color: string;
  /**
   * A line drawn in dashes: where each begins and ends, as a share of the
   * length from the start (0 to 1). Left out: drawn through.
   */
  dashes?: readonly number[];
  /**
   * How much of it is drawn over itself, in points: a line two shapes have in
   * common, drawn with each. It is the same line, its edges a little darker
   * in the picture. Left out: none.
   */
  over?: number;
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

/**
 * Cell sizes of the grids that find the pieces of a line, finest first. A
 * line goes into the first grid whose cells are at least its length, and the
 * longest into the last one, along their body: so neither thousands of tiny
 * pieces in one place (a sheet drawn in dots) nor lines across the whole
 * sheet fill one cell with everything.
 */
const GRID_CELLS = [1, 8, 64];

/** Distance from (x, y) to the infinite line through `line`. */
const offLine = (line: Piece, x: number, y: number) =>
  Math.abs((line.x1 - line.x0) * (y - line.y0) - (line.y1 - line.y0) * (x - line.x0)) / line.length;

/** Position of (x, y) along `line`, in points from its start. */
const along = (line: Piece, x: number, y: number) =>
  ((x - line.x0) * (line.x1 - line.x0) + (y - line.y0) * (line.y1 - line.y0)) / line.length;

/** A line, and how much of it is drawn over itself (points). */
interface Merged extends Piece {
  over?: number;
}

/** Whether the lines of a sheet fill the gap from (x0, y0) to (x1, y1). */
type Filled = (x0: number, y0: number, x1: number, y1: number) => boolean;

/** So much of a line drawn over itself, for a stroke; less than a point does not show. */
const overOf = (length: number | undefined): { over?: number } => (length !== undefined && length >= 1 ? { over: round(length) } : {});

/** Maximal segments of one style. */
function mergeCollinear(lines: readonly Piece[], params: StrokeParams): Merged[] {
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

  return asOne(lines, find, params);
}

/**
 * Lines of one style that are one on paper though the one stops where others
 * cross it: in their ink the next goes on. Some programs cut the rules of a
 * table at every crossing. `drawnOver` says of a gap whether it is filled.
 */
function joinCut(lines: readonly Merged[], drawnOver: Filled, params: StrokeParams): Merged[] {
  const reach = params.crossGap;
  const parent = lines.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  // Every end of every line, by where it is.
  const cells = new Map<number, number[]>();
  const cellOf = (gx: number, gy: number) => (gx + 0x2000000) * 0x4000000 + (gy + 0x2000000);
  const cell = (v: number) => Math.floor(v / reach);
  lines.forEach((line, i) => {
    if (line.length <= params.joinTolerance) return;
    for (const end of [0, 1]) {
      const key = end === 0 ? cellOf(cell(line.x0), cell(line.y0)) : cellOf(cell(line.x1), cell(line.y1));
      const list = cells.get(key);
      if (list) list.push(2 * i + end);
      else cells.set(key, [2 * i + end]);
    }
  });
  let joined = false;
  lines.forEach((line, i) => {
    if (line.length <= params.joinTolerance) return;
    const [ux, uy] = [(line.x1 - line.x0) / line.length, (line.y1 - line.y0) / line.length];
    for (const end of [0, 1]) {
      // From the far end through the near one, and as far on as a gap may go.
      const [ax, ay, px, py] = end === 0 ? [line.x1, line.y1, line.x0, line.y0] : [line.x0, line.y0, line.x1, line.y1];
      const [dx, dy] = end === 0 ? [-ux, -uy] : [ux, uy];
      const slack = params.lineTolerance;
      for (let gx = cell(Math.min(px, px + dx * reach) - slack); gx <= cell(Math.max(px, px + dx * reach) + slack); gx++) {
        for (let gy = cell(Math.min(py, py + dy * reach) - slack); gy <= cell(Math.max(py, py + dy * reach) + slack); gy++) {
          for (const id of cells.get(cellOf(gx, gy)) ?? []) {
            const j = id >> 1;
            if (j <= i) continue;
            const other = lines[j]!;
            const [qx, qy, bx, by] = (id & 1) === 0 ? [other.x0, other.y0, other.x1, other.y1] : [other.x1, other.y1, other.x0, other.y0];
            // A gap, no wider than what it is between.
            const gap = (qx - px) * dx + (qy - py) * dy;
            if (gap <= params.joinTolerance || gap > reach || gap >= Math.min(line.length, other.length)) continue;
            const whole = Math.hypot(bx - ax, by - ay);
            if (whole <= line.length + gap) continue;
            const off = (x: number, y: number) => Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / whole;
            if (off(px, py) > slack || off(qx, qy) > slack || !drawnOver(px, py, qx, qy)) continue;
            const [a, b] = [find(i), find(j)];
            if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
            joined = true;
          }
        }
      }
    }
  });
  return joined ? asOne(lines, find, params) : [...lines];
}

/** Each group of lines as the one it is, from its first end to its last. */
function asOne(lines: readonly Merged[], groupOf: (i: number) => number, params: StrokeParams): Merged[] {
  const groups = new Map<number, number[]>();
  lines.forEach((_, i) => {
    const root = groupOf(i);
    const list = groups.get(root);
    if (list) list.push(i);
    else groups.set(root, [i]);
  });

  const out: Merged[] = [];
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
    const length = max.s - min.s;
    const drawn = members.reduce((sum, m) => sum + lines[m]!.length, 0);
    const over = members.reduce((sum, m) => sum + (lines[m]!.over ?? 0), Math.max(0, drawn - length));
    out.push({ x0: min.x, y0: min.y, x1: max.x, y1: max.y, length, over });
  }
  return out;
}

const compare = (a: StrokeEntity, b: StrokeEntity) => {
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
  for (let i = 0; i < a.pts.length; i++) {
    if (a.pts[i] !== b.pts[i]) return a.pts[i]! - b.pts[i]!;
  }
  return a.width - b.width || (a.color < b.color ? -1 : a.color > b.color ? 1 : 0) || (a.dashes?.length ?? 0) - (b.dashes?.length ?? 0);
};

export function normalizeStrokes(visible: readonly VisibleStroke[], params: StrokeParams): StrokeEntity[] {
  const out: StrokeEntity[] = [];

  // ---- Lines: merge per style ----
  const byStyle = new Map<string, { width: number; color: string; lines: Piece[] }>();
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
  // A gap that is drawn over from end to end is none: that is where others
  // cross the line, or where it goes on in short pieces of its own, as word
  // processors draw the rules of a table.
  let index: Grid<{ line: Piece; width: number; color: string }> | null = null;
  const slack = params.dashEven / 2;
  const drawnOver = (own: { width: number; color: string }): Filled => (x0, y0, x1, y1) => {
    if (!index) {
      index = new Grid(GRID_CELLS[1]!);
      for (const { width, color, lines } of byStyle.values()) {
        for (const line of lines) index.insertSegment(line.x0, line.y0, line.x1, line.y1, Math.max(width / 2, slack), { line, width, color });
      }
    }
    const gap = Math.hypot(x1 - x0, y1 - y0);
    const [ux, uy] = [(x1 - x0) / gap, (y1 - y0) / gap];
    const over: Interval[] = [];
    for (const { line, width, color } of index.query({ x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) })) {
      // Along the gap from its start, and off it, at either end of the line.
      const [from, off] = [(line.x0 - x0) * ux + (line.y0 - y0) * uy, (line.x0 - x0) * uy - (line.y0 - y0) * ux];
      const [to, away] = [(line.x1 - x0) * ux + (line.y1 - y0) * uy, (line.x1 - x0) * uy - (line.y1 - y0) * ux];
      const across = Math.abs(off - away) / line.length;
      if (across >= 0.5) {
        // Where it comes nearest, as far as its width goes. A dot crosses nothing.
        if (line.length < width - slack) continue;
        const share = Math.min(1, Math.max(0, off / (off - away)));
        if (Math.abs(off + share * (away - off)) > slack) continue;
        const [middle, half] = [from + share * (to - from), width / 2 / across];
        over.push([middle - half, middle + half]);
      } else if (color === own.color && width === own.width && Math.max(Math.abs(off), Math.abs(away)) <= params.dashStraight) {
        // No longer than the gap: a wall drawn over a grid line is another line.
        const [start, end] = [Math.min(from, to), Math.max(from, to)];
        if (start >= -slack && end <= gap + slack) over.push([start, end]);
      }
    }
    return mergeIntervals(over, params.joinTolerance).some(([start, end]) => start <= slack && end >= gap - slack);
  };
  for (const { width, color, lines } of byStyle.values()) {
    lines.sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0 || a.x1 - b.x1 || a.y1 - b.y1);
    const ends = (line: Piece) => oriented([round(line.x0), round(line.y0), round(line.x1), round(line.y1)]);
    // The dashes first: joined with what they touch (a wall drawn over a grid
    // line) they would be evenly apart no more.
    const filled = drawnOver({ width, color });
    const { dashed, rest } = dashedLines(lines, params, filled);
    for (const { line, dashes, over } of dashed) {
      const shares = dashes.map((at) => Math.round((at / line.length) * 1e6) / 1e6);
      out.push({ kind: 'line', pts: ends(line), width, color, dashes: shares, ...overOf(over) });
    }
    for (const line of joinCut(mergeCollinear(rest, params), filled, params)) {
      out.push({ kind: 'line', pts: ends(line), width, color, ...overOf(line.over) });
    }
  }

  // ---- Curves: as drawn, without duplicates ----
  const seen = new Map<string, StrokeEntity>();
  for (const stroke of visible) {
    if (stroke.kind !== 'curve') continue;
    const pts = oriented(stroke.pts.map(round));
    const width = round(stroke.width);
    const key = `${pts.join(',')}|${stroke.color}|${width}`;
    const drawn = seen.get(key);
    if (drawn) {
      const [w, h] = [strokeBounds(drawn).width, strokeBounds(drawn).height];
      Object.assign(drawn, overOf((drawn.over ?? 0) + Math.hypot(w, h)));
      continue;
    }
    const curve: StrokeEntity = { kind: 'curve', pts, width, color: stroke.color };
    seen.set(key, curve);
    out.push(curve);
  }

  return out.sort(compare);
}
