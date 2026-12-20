import { largestComponent, matchSparse, type Edge } from './assignment';
import type { Point, Rect } from './geometry';
import type { StrokeParams } from './params';
import {
  Grid,
  flattenCubic,
  mergeIntervals,
  segmentDistance,
  subtractIntervals,
  type Interval,
} from './planar';
import { strokeBounds, type StrokeEntity } from './strokes';

export interface StrokeChange {
  kind: 'added' | 'removed' | 'changed' | 'moved';
  /** The stroke as it was (points as in StrokeEntity); null for an addition. */
  was: readonly number[] | null;
  /** The stroke as it is now; null for a removal. */
  now: readonly number[] | null;
  /** Line width in points; the larger one if it changed. */
  width: number;
}

export interface StrokeDiff {
  /** Strokes that are the same in both versions. */
  unchanged: number;
  /**
   * Of those, the ones that are in the same place on the sheet but not in
   * the drawing (a border that stayed while the drawing moved): where the
   * aligned old version shows them, and where they are.
   */
  kept: { was: readonly number[]; now: readonly number[]; width: number }[];
  changes: StrokeChange[];
  /**
   * Null normally. If so many identical strokes could have moved that the
   * matching would not stay exact, moves were limited to this distance.
   */
  gate: number | null;
}

// More candidate pairs than this for "moved" and distant ones are ruled out.
const PAIR_LIMIT = 400_000;
const CURVE_FLATNESS = 0.25;

const startOf = (s: StrokeEntity): Point => ({ x: s.pts[0]!, y: s.pts[1]! });

/** Largest distance between corresponding points; Infinity if not comparable. */
function pointGap(a: StrokeEntity, b: StrokeEntity): { max: number; sum: number } {
  if (a.kind !== b.kind) return { max: Infinity, sum: Infinity };
  let max = 0;
  let sum = 0;
  for (let i = 0; i < a.pts.length; i += 2) {
    const d = Math.hypot(a.pts[i]! - b.pts[i]!, a.pts[i + 1]! - b.pts[i + 1]!);
    max = Math.max(max, d);
    sum += d;
  }
  return { max, sum };
}

/**
 * One-to-one diff of the strokes of two pages. `older` must already be in the
 * new page's coordinates. Every step is either an optimal assignment or an
 * exact set operation; nothing is matched greedily.
 *
 * 1. Unchanged: same geometry, same style, same place.
 * 2. Changed: same geometry and place, another width or colour.
 * 3. Moved only: the same stroke elsewhere — but only if everything it
 *    touches moved by the same amount (a detail moved as a whole). A line
 *    that moved while its surroundings stayed is a real change and is not
 *    folded away. A line that overlaps a line in the other version along its
 *    own length is never read as moved: it was lengthened, shortened or cut.
 * 4. The rest, line by line: what of the old line is not covered by new lines
 *    on the same line is removed, and the other way round is added. So a wall
 *    made longer reports just the extension.
 */
export function diffStrokes(
  older: readonly StrokeEntity[],
  newer: readonly StrokeEntity[],
  pageDiagonal: number,
  params: StrokeParams,
  /** The old strokes as they were on their own page, if `older` was moved or rescaled. */
  original: readonly StrokeEntity[] = older,
): StrokeDiff {
  const tol = params.positionTolerance;
  const sameStyle = (a: StrokeEntity, b: StrokeEntity) =>
    a.color === b.color && Math.abs(a.width - b.width) <= params.widthTolerance;

  const changes: StrokeChange[] = [];

  // ---- 1 and 2: same geometry in the same place ----
  const inPlace = (
    oldIds: number[],
    newIds: number[],
    withStyle: boolean,
    from: readonly StrokeEntity[] = older,
  ) => {
    const starts = new Grid<number>(Math.max(tol, 0.25));
    newIds.forEach((j, col) => {
      starts.insert({ x: newer[j]!.pts[0]!, y: newer[j]!.pts[1]!, width: 0, height: 0 }, col);
    });
    const edges: Edge[] = [];
    oldIds.forEach((i, row) => {
      const a = from[i]!;
      const near = starts.query({ x: a.pts[0]! - tol, y: a.pts[1]! - tol, width: 2 * tol, height: 2 * tol });
      for (const col of near) {
        const b = newer[newIds[col]!]!;
        if (withStyle && !sameStyle(a, b)) continue;
        const gap = pointGap(a, b);
        if (gap.max <= tol) edges.push({ row, col, cost: gap.sum });
      }
    });
    const match = matchSparse(oldIds.length, newIds.length, edges, pageDiagonal);
    return {
      pairs: match.pairs.map(([row, col]) => [oldIds[row]!, newIds[col]!] as const),
      restOld: match.unmatchedRows.map((row) => oldIds[row]!),
      restNew: match.unmatchedCols.map((col) => newIds[col]!),
    };
  };

  const same = inPlace(
    older.map((_, i) => i),
    newer.map((_, j) => j),
    true,
  );
  // What is left may still be where it was on the sheet, not in the drawing.
  const fixed =
    original === older
      ? { pairs: [], restOld: same.restOld, restNew: same.restNew }
      : inPlace(same.restOld, same.restNew, true, original);
  const kept = fixed.pairs.map(([i, j]) => ({
    was: older[i]!.pts,
    now: newer[j]!.pts,
    width: Math.max(older[i]!.width, newer[j]!.width),
  }));
  const restyled = inPlace(fixed.restOld, fixed.restNew, false);
  for (const [i, j] of restyled.pairs) {
    changes.push({
      kind: 'changed',
      was: older[i]!.pts,
      now: newer[j]!.pts,
      width: Math.max(older[i]!.width, newer[j]!.width),
    });
  }
  let restOld = restyled.restOld;
  let restNew = restyled.restNew;

  // ---- Lines of the two versions that lie along each other ----
  // overlapsOld[i]: the stretches of old line i (in points from its start)
  // that a leftover new line covers; overlapsNew likewise.
  const overlapsOld = new Map<number, Interval[]>();
  const overlapsNew = new Map<number, Interval[]>();
  const anchored = { old: new Set<number>(), new: new Set<number>() };
  {
    const bodies = new Grid<number>(32);
    for (const j of restNew) {
      const b = newer[j]!;
      if (b.kind === 'line') bodies.insertSegment(b.pts[0]!, b.pts[1]!, b.pts[2]!, b.pts[3]!, tol, j);
    }
    const lengthOf = (s: StrokeEntity) => Math.hypot(s.pts[2]! - s.pts[0]!, s.pts[3]! - s.pts[1]!);
    /** Extent of `other` along `line`, in points from its start; null if off the line. */
    const extentAlong = (line: StrokeEntity, length: number, other: StrokeEntity): Interval | null => {
      const ux = (line.pts[2]! - line.pts[0]!) / length;
      const uy = (line.pts[3]! - line.pts[1]!) / length;
      const s: number[] = [];
      for (let k = 0; k < 4; k += 2) {
        const dx = other.pts[k]! - line.pts[0]!;
        const dy = other.pts[k + 1]! - line.pts[1]!;
        if (Math.abs(ux * dy - uy * dx) > tol) return null;
        s.push(ux * dx + uy * dy);
      }
      return [Math.min(s[0]!, s[1]!), Math.max(s[0]!, s[1]!)];
    };
    const add = (map: Map<number, Interval[]>, key: number, interval: Interval) => {
      const list = map.get(key);
      if (list) list.push(interval);
      else map.set(key, [interval]);
    };
    for (const i of restOld) {
      const a = older[i]!;
      if (a.kind !== 'line') continue;
      const la = lengthOf(a);
      for (const j of bodies.querySegment(a.pts[0]!, a.pts[1]!, a.pts[2]!, a.pts[3]!, tol)) {
        const b = newer[j]!;
        const lb = lengthOf(b);
        // Collinear: the shorter one lies on the longer one's line.
        const onOld = extentAlong(a, la, b);
        const onNew = extentAlong(b, lb, a);
        if (!(la >= lb ? onOld : onNew) || !onOld || !onNew) continue;
        const shared = Math.min(la, onOld[1]) - Math.max(0, onOld[0]);
        if (shared <= 0) continue;
        add(overlapsOld, i, [Math.max(0, onOld[0]), Math.min(la, onOld[1])]);
        add(overlapsNew, j, [Math.max(0, onNew[0]), Math.min(lb, onNew[1])]);
        if (shared >= params.changeOverlap * Math.min(la, lb)) {
          anchored.old.add(i);
          anchored.new.add(j);
        }
      }
    }
  }

  // ---- 3: moved ----
  const freeOld = restOld.filter((i) => !anchored.old.has(i));
  const freeNew = restNew.filter((j) => !anchored.new.has(j));
  let gate: number | null = null;
  const moved: (readonly [number, number])[] = [];
  if (freeOld.length > 0 && freeNew.length > 0) {
    // Same shape: same kind and colour, and every point sits the same way
    // relative to the start. Bucketed by the vector from start to end.
    const cell = (v: number) => Math.round(v / tol);
    const shapeKey = (s: StrokeEntity, dx: number, dy: number) => {
      const n = s.pts.length;
      return `${s.kind}|${s.color}|${cell(s.pts[n - 2]! - s.pts[0]!) + dx}|${cell(s.pts[n - 1]! - s.pts[1]!) + dy}`;
    };
    const sameShape = (a: StrokeEntity, b: StrokeEntity) => {
      if (!sameStyle(a, b)) return false;
      for (let k = 2; k < a.pts.length; k++) {
        if (Math.abs(a.pts[k]! - a.pts[k % 2]! - (b.pts[k]! - b.pts[k % 2]!)) > tol) return false;
      }
      return true;
    };
    const buckets = new Map<string, number[]>(); // values: columns into freeNew
    freeNew.forEach((j, col) => {
      const key = shapeKey(newer[j]!, 0, 0);
      const list = buckets.get(key);
      if (list) list.push(col);
      else buckets.set(key, [col]);
    });

    /** Candidate moves, none longer than `limit`; null if there are too many. */
    const candidates = (limit: number | null): Edge[] | null => {
      const edges: Edge[] = [];
      const grids = new Map<string, Grid<number>>();
      for (let row = 0; row < freeOld.length; row++) {
        const a = older[freeOld[row]!]!;
        const from = startOf(a);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const key = shapeKey(a, dx, dy);
            const bucket = buckets.get(key);
            if (!bucket) continue;
            let cols = bucket;
            if (limit !== null) {
              let grid = grids.get(key);
              if (!grid) {
                grid = new Grid<number>(limit);
                for (const col of bucket) {
                  const p = startOf(newer[freeNew[col]!]!);
                  grid.insert({ x: p.x, y: p.y, width: 0, height: 0 }, col);
                }
                grids.set(key, grid);
              }
              cols = grid.query({ x: from.x - limit, y: from.y - limit, width: 2 * limit, height: 2 * limit });
            }
            for (const col of cols) {
              const b = newer[freeNew[col]!]!;
              const to = startOf(b);
              const distance = Math.hypot(to.x - from.x, to.y - from.y);
              if ((limit !== null && distance > limit) || !sameShape(a, b)) continue;
              // Squared: for identical strokes that moved together, pairing
              // each with its own image is then the one cheapest assignment.
              // With plain distance, swapping two of them often costs the
              // same, and a swapped pair no longer looks like a common move.
              edges.push({ row, col, cost: distance * distance });
              if (edges.length > PAIR_LIMIT) return null;
            }
          }
        }
      }
      return edges;
    };

    let edges = candidates(null);
    while (
      edges === null ||
      largestComponent(freeOld.length, freeNew.length, edges) > params.maxComponent
    ) {
      gate = gate === null ? pageDiagonal / 8 : gate / 2;
      if (gate < tol) {
        edges = [];
        break;
      }
      edges = candidates(gate);
    }
    const match = matchSparse(freeOld.length, freeNew.length, edges ?? [], pageDiagonal * pageDiagonal);
    for (const [row, col] of match.pairs) moved.push([freeOld[row]!, freeNew[col]!]);
  }

  // A move is "moved only" if everything the stroke touches moved along with it.
  const settled = { old: new Set<number>(), new: new Set<number>() };
  if (moved.length > 0) {
    const shiftOfOld = new Map<number, Point>();
    const shiftOfNew = new Map<number, Point>();
    for (const [i, j] of moved) {
      const d = { x: newer[j]!.pts[0]! - older[i]!.pts[0]!, y: newer[j]!.pts[1]! - older[i]!.pts[1]! };
      shiftOfOld.set(i, d);
      shiftOfNew.set(j, d);
    }
    const near = params.touchDistance;
    const index = (strokes: readonly StrokeEntity[]) => {
      const grid = new Grid<number>(32);
      strokes.forEach((s, k) => grid.insert(padded(strokeBounds(s), near), k));
      return grid;
    };
    const oldIndex = index(older);
    const newIndex = index(newer);
    const outlines = { old: new Map<number, Point[]>(), new: new Map<number, Point[]>() };
    const movedAlong = (
      strokes: readonly StrokeEntity[],
      grid: Grid<number>,
      cache: Map<number, Point[]>,
      shifts: Map<number, Point>,
      k: number,
      d: Point,
    ) => {
      const self = outlineOf(strokes[k]!, cache, k);
      for (const other of grid.query(strokeBounds(strokes[k]!))) {
        if (other === k) continue;
        const shift = shifts.get(other);
        if (shift && Math.hypot(shift.x - d.x, shift.y - d.y) <= tol) continue;
        if (outlineDistance(self, outlineOf(strokes[other]!, cache, other), near) <= near) return false;
      }
      return true;
    };
    for (const [i, j] of moved) {
      const d = shiftOfOld.get(i)!;
      if (
        movedAlong(older, oldIndex, outlines.old, shiftOfOld, i, d) &&
        movedAlong(newer, newIndex, outlines.new, shiftOfNew, j, d)
      ) {
        changes.push({ kind: 'moved', was: older[i]!.pts, now: newer[j]!.pts, width: newer[j]!.width });
        settled.old.add(i);
        settled.new.add(j);
      }
    }
  }
  restOld = restOld.filter((i) => !settled.old.has(i));
  restNew = restNew.filter((j) => !settled.new.has(j));

  // ---- 4: what is left, line by line ----
  const leftover = (
    stroke: StrokeEntity,
    covered: Interval[] | undefined,
    emit: (pts: readonly number[]) => void,
  ) => {
    if (stroke.kind !== 'line' || !covered) return emit(stroke.pts);
    const [x0, y0, x1, y1] = stroke.pts as [number, number, number, number];
    const length = Math.hypot(x1 - x0, y1 - y0);
    for (const [from, to] of subtractIntervals([[0, length]], mergeIntervals(covered, 0))) {
      // Slivers are disagreement within the tolerance, not a change.
      if (to - from <= tol) continue;
      emit([
        x0 + ((x1 - x0) * from) / length,
        y0 + ((y1 - y0) * from) / length,
        x0 + ((x1 - x0) * to) / length,
        y0 + ((y1 - y0) * to) / length,
      ]);
    }
  };
  for (const i of restOld) {
    const { width } = older[i]!;
    leftover(older[i]!, overlapsOld.get(i), (pts) =>
      changes.push({ kind: 'removed', was: pts, now: null, width }),
    );
  }
  for (const j of restNew) {
    const { width } = newer[j]!;
    leftover(newer[j]!, overlapsNew.get(j), (pts) =>
      changes.push({ kind: 'added', was: null, now: pts, width }),
    );
  }

  return { unchanged: same.pairs.length + kept.length, kept, changes, gate };
}

// ---- Shared helpers ----

const padded = (r: Rect, pad: number): Rect => ({
  x: r.x - pad,
  y: r.y - pad,
  width: r.width + 2 * pad,
  height: r.height + 2 * pad,
});

const outlinePoints = (pts: readonly number[]): Point[] =>
  pts.length === 8
    ? flattenCubic(pts, CURVE_FLATNESS)
    : [
        { x: pts[0]!, y: pts[1]! },
        { x: pts[2]!, y: pts[3]! },
      ];

function outlineOf(stroke: StrokeEntity, cache: Map<number, Point[]>, key: number): Point[] {
  let outline = cache.get(key);
  if (!outline) cache.set(key, (outline = outlinePoints(stroke.pts)));
  return outline;
}

/** Distance between two chains of points; stops looking once within `enough`. */
function outlineDistance(a: readonly Point[], b: readonly Point[], enough: number): number {
  let best = Infinity;
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      best = Math.min(best, segmentDistance(a[i - 1]!, a[i]!, b[j - 1]!, b[j]!));
      if (best <= enough && best === 0) return 0;
    }
  }
  return best;
}

// ---- Grouping for the list ----

export interface StrokeGroup {
  kind: StrokeChange['kind'];
  /** How many strokes the item stands for. */
  count: number;
  /** Bounds of the strokes as they were / as they are (new page coordinates). */
  was: Rect | null;
  now: Rect | null;
}

const boundsOfAll = (list: (readonly number[])[]): Rect | null => {
  if (list.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const pts of list) {
    for (let i = 0; i < pts.length; i += 2) {
      x0 = Math.min(x0, pts[i]!);
      y0 = Math.min(y0, pts[i + 1]!);
      x1 = Math.max(x1, pts[i]!);
      y1 = Math.max(y1, pts[i + 1]!);
    }
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

/**
 * One list item per cluster of neighbouring changes of the same kind:
 * strokes that touch or lie within `groupDistance` of each other (for moves:
 * and moved by the same amount). This is presentation only — which strokes
 * changed was decided above, one by one.
 */
export function groupStrokeChanges(
  changes: readonly StrokeChange[],
  params: StrokeParams,
): StrokeGroup[] {
  const near = params.groupDistance;
  const parent = changes.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const shape = (c: StrokeChange) => (c.now ?? c.was)!;
  const outlines = changes.map((c) => outlinePoints(shape(c)));
  const shiftOf = (c: StrokeChange) =>
    c.kind === 'moved' ? { x: c.now![0]! - c.was![0]!, y: c.now![1]! - c.was![1]! } : null;

  const grids = new Map<string, Grid<number>>();
  changes.forEach((change, i) => {
    let grid = grids.get(change.kind);
    if (!grid) grids.set(change.kind, (grid = new Grid<number>(32)));
    const bounds = strokeBounds({ pts: shape(change) });
    const shift = shiftOf(change);
    for (const j of grid.query(padded(bounds, near))) {
      if (find(i) === find(j)) continue;
      const other = shiftOf(changes[j]!);
      if (shift && other && Math.hypot(shift.x - other.x, shift.y - other.y) > params.positionTolerance) {
        continue;
      }
      if (outlineDistance(outlines[i]!, outlines[j]!, near) <= near) {
        const a = find(i);
        const b = find(j);
        parent[Math.max(a, b)] = Math.min(a, b);
      }
    }
    grid.insert(padded(bounds, near), i);
  });

  const members = new Map<number, StrokeChange[]>();
  changes.forEach((change, i) => {
    const root = find(i);
    const list = members.get(root);
    if (list) list.push(change);
    else members.set(root, [change]);
  });

  const groups: StrokeGroup[] = [];
  for (const list of members.values()) {
    groups.push({
      kind: list[0]!.kind,
      count: list.length,
      was: boundsOfAll(list.flatMap((c) => (c.was ? [c.was] : []))),
      now: boundsOfAll(list.flatMap((c) => (c.now ? [c.now] : []))),
    });
  }
  const at = (g: StrokeGroup) => (g.now ?? g.was)!;
  return groups.sort((a, b) => at(a).y - at(b).y || at(a).x - at(b).x);
}
