import { gapSuits } from './dashes';
import { boundsOfPoints, lengthAlong, type Point, type Rect } from './geometry';
import type { StrokeParams } from './params';
import type { DashPattern } from './pens';
import { flattenCubic, Grid, mergeIntervals, type Interval } from './planar';
import { strokeBounds, type StrokeEntity } from './strokes';

// A dashed arc or circle. CAD draws an arc in short straight pieces, or as a
// curve, and a dashed one dash by dash: the hidden outline of a pipe is fifty
// strokes, and none of them says anything. Dashes that follow one another along
// a curve, evenly apart, are read as the one curve they draw. A straight row of
// dashes is a line of its own (see dashes.ts).

/** A way across the sheet: its points in order, and how far along it each of them is. */
export interface Path {
  points: Point[];
  at: number[];
  length: number;
  /** It ends where it begins. */
  closed: boolean;
}

export interface DashedCurve {
  /** The strokes its dashes are made of, and the dots between them. */
  strokes: number[];
  /** The way it takes, from the first dash to the last, over the gaps as well. */
  path: Path;
  pattern: DashPattern;
}

/** Fewer dashes than this are no row of them. */
const FEWEST = 4;
/** Of the dashes and the gaps, so many are alike: where a circle closes, one is what is left. */
const MOST = 0.8;
/** Which way a dash goes is told from so much of it (points). */
const LOOK = 1;
/** Its ends are at least so much of its length apart: one that comes back to where it began is a loop, as insulation is drawn. */
const OPEN = 0.6;
/** How close together the points are taken that tell whether a stroke lies along a path (points). */
const STEP = 2;

/** An end of a stroke: twice its place in the list, and one more for the end it goes to. */
type End = number;

/** A stroke of a dash, its points the way the dash goes. */
interface Piece {
  stroke: number;
  points: Point[];
  length: number;
}
/** A dash: strokes that go on from one another, from a free end to the other end of it. */
interface Run {
  pieces: Piece[];
  /** Its points in order, and how long it is. */
  points: Point[];
  length: number;
  /** It ends where something else does, as the first dash of an arc at a wall: the curve goes no further there. */
  bound: boolean;
}
/** An end of a dash: twice its place in the list, and one more for its last point. */
type RunEnd = number;

/** The points of a stroke, a curve in straight pieces. */
export const outlineOf = (pts: readonly number[]): Point[] =>
  pts.length === 8 ? flattenCubic(pts, 0.05) : [{ x: pts[0]!, y: pts[1]! }, { x: pts[2]!, y: pts[3]! }];

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** How much one way turns from another (radians). */
export const turnOf = (from: Point, to: Point) => Math.atan2(from.x * to.y - from.y * to.x, from.x * to.x + from.y * to.y);
const reversed = ({ x, y }: Point): Point => ({ x: -x, y: -y });

/** Which way a line goes on where it ends: told from its last `LOOK` points, since the ends lie on the dots of a printer. */
export function wayOut(points: readonly Point[]): Point {
  const tip = points[points.length - 1]!;
  let from = tip;
  for (let k = points.length - 2; k >= 0 && Math.hypot(tip.x - from.x, tip.y - from.y) < LOOK; k--) from = points[k]!;
  const length = Math.hypot(tip.x - from.x, tip.y - from.y);
  return length > 0 ? { x: (tip.x - from.x) / length, y: (tip.y - from.y) / length } : { x: 0, y: 0 };
}

/** The dashed curves among the strokes, those of them that are where `near` says. */
export function dashedCurves(
  strokes: readonly StrokeEntity[],
  params: StrokeParams,
  near: (box: Rect) => boolean = () => true,
): DashedCurve[] {
  const pens = new Map<string, number[]>();
  strokes.forEach((stroke, k) => {
    const { pts, width, color, dashes } = stroke;
    const n = pts.length;
    if (dashes || Math.hypot(pts[n - 2]! - pts[0]!, pts[n - 1]! - pts[1]!) > params.markSize || !near(strokeBounds(stroke))) return;
    const pen = `${color}|${Math.round(width / params.widthTolerance)}`;
    const list = pens.get(pen);
    if (list) list.push(k);
    else pens.set(pen, [k]);
  });
  return [...pens.values()].flatMap((ids) => (ids.length < FEWEST ? [] : curvesOf(runsOf(strokes, ids, params), params)));
}

/** The dashes among the strokes `ids`, all of one pen: each from an end where nothing else begins. */
function runsOf(strokes: readonly StrokeEntity[], ids: readonly number[], params: StrokeParams): Run[] {
  const most = (params.dashTurn * Math.PI) / 180;
  const pointAt = (end: End): Point => {
    const { pts } = strokes[ids[end >> 1]!]!;
    const k = end & 1 ? pts.length - 2 : 0;
    return { x: pts[k]!, y: pts[k + 1]! };
  };
  const reach = params.joinTolerance;
  // Small cells: a contour map is two hundred thousand strokes of half a point.
  const grid = new Grid<End>(1);
  for (let end = 0; end < 2 * ids.length; end++) grid.insert({ ...pointAt(end), width: 0, height: 0 }, end);
  const meets = Array.from({ length: 2 * ids.length }, (_, end) => {
    const { x, y } = pointAt(end);
    return grid.query({ x: x - reach, y: y - reach, width: 2 * reach, height: 2 * reach }).filter((other) => {
      const p = pointAt(other);
      return other >> 1 !== end >> 1 && Math.hypot(p.x - x, p.y - y) <= reach;
    });
  });
  const runs: Run[] = [];
  const done = new Set<End>();
  meets.forEach((others, start) => {
    if (others.length > 0 || done.has(start)) return;
    const run: Run = { pieces: [], points: [], length: 0, bound: true };
    for (let end = start; run.pieces.length <= ids.length; ) {
      const stroke = ids[end >> 1]!;
      const outline = outlineOf(strokes[stroke]!.pts);
      if (end & 1) outline.reverse();
      const length = lengthAlong(outline);
      // A corner is none of a curve; how a piece of a dot or two lies says nothing.
      if (run.points.length > 0 && Math.min(run.length, length) >= LOOK) {
        if (Math.abs(turnOf(wayOut(run.points), reversed(wayOut([...outline].reverse())))) > most) break;
      }
      run.pieces.push({ stroke, points: outline, length });
      run.points.push(...outline);
      run.length += length;
      const out = end ^ 1;
      if (meets[out]!.length === 0) {
        done.add(out);
        run.bound = false;
        break;
      }
      if (meets[out]!.length > 1 || meets[meets[out]![0]!]!.length > 1) break;
      end = meets[out]![0]!;
    }
    runs.push(run);
  });
  return runs;
}

/** The dashed curves among dashes of one pen: the next one is where the curve goes on. */
function curvesOf(runs: readonly Run[], params: StrokeParams): DashedCurve[] {
  const most = (params.dashTurn * Math.PI) / 180;
  const dashes = runs.filter(({ points, length }) => length >= params.dashLength && apart(points[0]!, points[points.length - 1]!) >= OPEN * length);
  if (dashes.length < FEWEST) return [];
  const pointAt = (end: RunEnd): Point => (end & 1 ? dashes[end >> 1]!.points[dashes[end >> 1]!.points.length - 1]! : dashes[end >> 1]!.points[0]!);
  const ways = dashes.flatMap(({ points }) => [wayOut([...points].reverse()), wayOut(points)]);
  const isFree = (end: RunEnd) => !(end & 1 && dashes[end >> 1]!.bound);
  const grid = new Grid<RunEnd>(params.dashGap);
  ways.forEach((_, end) => {
    if (isFree(end)) grid.insert({ ...pointAt(end), width: 0, height: 0 }, end);
  });
  const nextOf = ways.map((out, end) => {
    if (!isFree(end)) return null;
    const p = pointAt(end);
    let best: { to: RunEnd; gap: number; cost: number } | null = null;
    const reach = params.dashGap;
    for (const to of grid.query({ x: p.x - reach, y: p.y - reach, width: 2 * reach, height: 2 * reach })) {
      const q = pointAt(to);
      const gap = Math.hypot(q.x - p.x, q.y - p.y);
      if (to >> 1 === end >> 1 || gap <= params.dashEven || gap > reach) continue;
      const over = { x: (q.x - p.x) / gap, y: (q.y - p.y) / gap };
      const [away, back] = [turnOf(out, over), turnOf(over, reversed(ways[to]!))];
      // An arc turns as much before the middle of the gap as after it.
      if (Math.max(Math.abs(away), Math.abs(back)) > most || Math.abs(away - back) > most / 2) continue;
      const cost = gap * (1 + Math.abs(away) + Math.abs(back));
      if (!best || cost < best.cost) best = { to, gap, cost };
    }
    return best;
  });
  const next = (end: RunEnd) => {
    const found = nextOf[end];
    return found && nextOf[found.to]?.to === end ? found : null;
  };

  const curves: DashedCurve[] = [];
  const seen = new Set<number>();
  const follow = (start: RunEnd) => {
    const row = [start];
    const gaps: number[] = [];
    for (let end = start; ; ) {
      seen.add(end >> 1);
      const found = next(end ^ 1);
      if (!found) return { row, gaps, closed: false };
      if (seen.has(found.to >> 1)) return { row, gaps: found.to === start ? [...gaps, found.gap] : gaps, closed: found.to === start };
      gaps.push(found.gap);
      row.push((end = found.to));
    }
  };
  // Those with an end first; what is left then goes round.
  const starts = ways.map((_, end) => end);
  for (const start of [...starts.filter((end) => !next(end)), ...starts]) {
    if (seen.has(start >> 1)) continue;
    const { row, gaps, closed } = follow(start);
    const pattern = patternOfRow(row.map((end) => dashes[end >> 1]!.length), gaps, closed, params);
    if (!pattern) continue;
    const drawn = row.map((end) => {
      const { pieces } = dashes[end >> 1]!;
      return end & 1 ? pieces.map((piece) => ({ ...piece, points: [...piece.points].reverse() })).reverse() : pieces;
    });
    if (!closed) {
      drawn.push(dashAtEnd(drawn.pop()!, pattern));
      drawn.unshift([...dashAtEnd([...drawn.shift()!].reverse(), pattern)].reverse());
    }
    const path = pathOf(
      row.map((end, n) => ({ points: drawn[n]!.flatMap(({ points }) => points), in: reversed(ways[end]!), out: ways[end ^ 1]! })),
      closed,
    );
    if (!closed && isStraight(path.points, params.dashStraight)) continue;
    curves.push({ strokes: drawn.flat().map(({ stroke }) => stroke), path, pattern });
  }

  // The dots between the dashes lie on the way.
  const dots = runs.filter(({ length, bound }) => !bound && length < params.dashLength);
  for (const curve of dots.length > 0 ? curves : []) {
    const box = boundsOfPoints(curve.path.points);
    for (const { points, pieces } of dots) {
      const { x, y } = points[0]!;
      if (x < box.x - 1 || y < box.y - 1 || x > box.x + box.width + 1 || y > box.y + box.height + 1) continue;
      if (placeOn(curve.path, { x, y }).off <= params.positionTolerance) curve.strokes.push(...pieces.map(({ stroke }) => stroke));
    }
  }
  return curves;
}

/**
 * What is a dash of the one a row ends with, seen from the row: it may be up to
 * twice as long as the others. More of it is another line, as the straight side
 * of a pipe that goes on from its hidden end.
 */
function dashAtEnd(pieces: Piece[], { dash }: DashPattern): Piece[] {
  let length = 0;
  const over = pieces.findIndex((piece, n) => (length += piece.length) > 2 * dash && n > 0);
  return over < 0 ? pieces : pieces.slice(0, over);
}

/** How a row is dashed, given how long its dashes are and the gaps between them; null if it is no row of dashes. */
function patternOfRow(lengths: readonly number[], gaps: readonly number[], closed: boolean, params: StrokeParams): DashPattern | null {
  if (lengths.length < FEWEST) return null;
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(params.dashEven, 0.15 * Math.max(a, b));
  const gap = [...gaps].sort((a, b) => a - b)[gaps.length >> 1]!;
  if (gaps.filter((one) => near(one, gap)).length < MOST * gaps.length) return null;
  // All of one length or two, but for the first and the last.
  const inner = closed ? lengths : lengths.slice(1, -1);
  const sorted = [...inner].sort((a, b) => a - b);
  const [short, long] = [sorted[Math.floor((1 - MOST) * sorted.length)]!, sorted[Math.ceil(MOST * sorted.length) - 1]!];
  const kinds = [short, long, sorted[0]!, sorted[sorted.length - 1]!];
  const alike = Math.max(...kinds.map((a) => Math.max(...kinds.map((b) => inner.filter((one) => near(one, a) || near(one, b)).length))));
  if (alike < MOST * inner.length || !gapSuits(gap, long)) return null;
  return { dash: long, gap };
}

/** The way over dashes and gaps, each gap with the bend its dashes have where it begins and ends. */
function pathOf(dashes: readonly { points: Point[]; in: Point; out: Point }[], closed: boolean): Path {
  const points: Point[] = [];
  const add = (p: Point) => {
    const last = points[points.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-6) points.push(p);
  };
  const over = (from: (typeof dashes)[number], to: (typeof dashes)[number]) => {
    const [a, d] = [from.points[from.points.length - 1]!, to.points[0]!];
    const reach = Math.hypot(d.x - a.x, d.y - a.y) / 3;
    const [b, c] = [{ x: a.x + from.out.x * reach, y: a.y + from.out.y * reach }, { x: d.x - to.in.x * reach, y: d.y - to.in.y * reach }];
    flattenCubic([a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y], 0.05).forEach(add);
  };
  dashes.forEach((dash, n) => {
    dash.points.forEach(add);
    if (n + 1 < dashes.length) over(dash, dashes[n + 1]!);
    else if (closed) over(dash, dashes[0]!);
  });
  const at = [0];
  for (let k = 1; k < points.length; k++) at.push(at[k - 1]! + Math.hypot(points[k]!.x - points[k - 1]!.x, points[k]!.y - points[k - 1]!.y));
  return { points, at, length: at[at.length - 1]!, closed };
}

/** The same way, gone on straight ahead for `by` at both ends of it. */
export function lengthened(path: Path, by: number): Path {
  if (path.closed) return path;
  const { points, at, length } = path;
  const on = (tip: Point, way: Point) => ({ x: tip.x + way.x * by, y: tip.y + way.y * by });
  return {
    points: [on(points[0]!, wayOut([...points].reverse())), ...points, on(points[points.length - 1]!, wayOut(points))],
    at: [0, ...at.map((one) => one + by), length + 2 * by],
    length: length + 2 * by,
    closed: false,
  };
}

/**
 * How a line goes along a path, given the stretches it is drawn on: its dashes,
 * null if it is drawn through, and its widest gap. Null if it does not go from
 * one end of the path to the other, but for `ends` and a gap of its own.
 */
export function lineAlong(path: Path, stretches: readonly Interval[], ends: number, params: StrokeParams): { pattern: DashPattern | null; widest: number } | null {
  const drawn = mergeIntervals(stretches, params.dashEven);
  if (drawn.length === 0) return null;
  const [before, after] = [drawn[0]![0], path.length - drawn[drawn.length - 1]![1]];
  const gaps = drawn.slice(1).map(([from], k) => from - drawn[k]![1]);
  if (path.closed && before + after > params.dashEven) gaps.push(before + after);
  const widest = Math.max(0, ...gaps);
  const gap = gaps.sort((a, b) => a - b)[gaps.length >> 1] ?? 0;
  if (widest > params.dashGap || (!path.closed && Math.max(before, after) > ends + gap + params.positionTolerance)) return null;
  if (gaps.length === 0) return { pattern: null, widest };
  const dash = Math.max(...drawn.map(([from, to]) => to - from));
  return gapSuits(gap, dash) ? { pattern: { dash, gap }, widest } : null;
}

/** Whether a way keeps to the straight line from its first point to its last, give or take `slack`. */
function isStraight(points: readonly Point[], slack: number): boolean {
  const [a, b] = [points[0]!, points[points.length - 1]!];
  const length = apart(a, b);
  return length > 0 && points.every((p) => Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) <= slack * length);
}

/** The place on a path nearest to a point: how far along it, and how far off it the point is. */
function placeOn({ points, at }: Path, p: Point): { along: number; off: number } {
  let best = { along: 0, off: Infinity };
  for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1]!, points[k]!];
    const length = at[k]! - at[k - 1]!;
    const share = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length)));
    const off = Math.hypot(p.x - a.x - (b.x - a.x) * share, p.y - a.y - (b.y - a.y) * share);
    if (off < best.off) best = { along: at[k - 1]! + length * share, off };
  }
  return best;
}

/** Where along a path a stroke lies, no further off it than `reach`, and how much of the stroke that is (0 to 1). */
export function stretchesOn(path: Path, pts: readonly number[], reach: number): { stretches: Interval[]; share: number } {
  const outline = outlineOf(pts);
  const stretches: Interval[] = [];
  let [length, on] = [0, 0];
  let before: ReturnType<typeof placeOn> | null = null;
  outline.forEach((p, k) => {
    if (k === 0) {
      before = placeOn(path, p);
      return;
    }
    const from = outline[k - 1]!;
    const span = Math.hypot(p.x - from.x, p.y - from.y);
    const steps = Math.max(1, Math.ceil(span / STEP));
    length += span;
    for (let n = 1; n <= steps; n++) {
      const place = placeOn(path, { x: from.x + ((p.x - from.x) * n) / steps, y: from.y + ((p.y - from.y) * n) / steps });
      const last = before!;
      before = place;
      if (place.off > reach || last.off > reach) continue;
      const [start, end] = [Math.min(last.along, place.along), Math.max(last.along, place.along)];
      const way = end - start;
      // Across the way, it lies along none of it.
      if (Math.min(way, path.closed ? path.length - way : Infinity) < (span / steps) / 2) continue;
      on += span / steps;
      if (path.closed && way > path.length / 2) stretches.push([0, start], [end, path.length]);
      else stretches.push([start, end]);
    }
  });
  return { stretches: mergeIntervals(stretches, 1e-6), share: length > 0 ? on / length : 0 };
}
