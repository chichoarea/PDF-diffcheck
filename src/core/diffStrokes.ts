import { largestComponent, matchSparse, type Edge } from './assignment';
import { sameColour } from './colour';
import { dashedCurves, lengthened, lineAlong, outlineOf as pointsOf, stretchesOn } from './curves';
import { gapSuits } from './dashes';
import { dashedOutlines, type Drawn, type Stretch } from './gaps';
import { boundsOfPoints, distance, lengthAlong, unionRect, type Point, type Rect } from './geometry';
import type { StrokeParams } from './params';
import { patternOf, pensOf, samePattern, type DashPattern, type Pens } from './pens';
import {
  Grid,
  flattenCubic,
  mergeIntervals,
  pointSegmentDistance,
  segmentDistance,
  subtractIntervals,
  type Interval,
} from './planar';
import { strokeBounds, type StrokeEntity } from './strokes';
import { standsOf, textsOfGap, type TextBox } from './textStands';

export interface StrokeChange {
  kind: 'added' | 'removed' | 'changed' | 'moved';
  /** The stroke as it was (points as in StrokeEntity); null for an addition. */
  was: readonly number[] | null;
  /** The stroke as it is now; null for a removal. */
  now: readonly number[] | null;
  /** Line width in points; the larger one if it changed. */
  width: number;
  /**
   * Lines taken out and put in that are the same ones elsewhere, but touch
   * what stayed there (see step 4 of diffStrokes): which mark they are of,
   * the same number on both.
   */
  mark?: number;
  /** Pieces of one line, a dashed curve: the same number on all of them. */
  line?: number;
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
   * Drawn otherwise in the two versions, but not so that it shows: a line
   * cut where others cross it, a piece at a corner, a line a fraction of a
   * point off (see covered). Not changes; each stroke or piece of either
   * version as it is drawn, so that the pictures do not report it either.
   * `off`: how far off it is (points), where that is all: a line rounded to
   * another dot of the printer.
   */
  alike: { pts: readonly number[]; width: number; off?: number }[];
  /** What is drawn otherwise all over the sheet, and so no change of any line of it (see pens.ts). */
  pens: Pick<Pens, 'widths' | 'dashes'>;
  /** At how many places a line stops for a text in one version, and is drawn through behind it in the other: no changes. */
  throughText: number;
  /**
   * Null normally. If so many identical strokes could have moved that the
   * matching would not stay exact, moves were limited to this distance.
   */
  gate: number | null;
}

/** What else is known of the two sheets. */
export interface StrokeContext {
  /** The old strokes as they were on their own page, if `older` was moved or rescaled. */
  original?: readonly StrokeEntity[];
  /** Lines that are one another and are compared elsewhere (see pensOf). */
  known?: readonly (readonly [StrokeEntity, StrokeEntity])[];
  /** The texts of both sheets, where the strokes are given: a line may stop for one. */
  texts?: { old: readonly TextBox[]; new: readonly TextBox[] };
}

// More candidate pairs than this for "moved" and distant ones are ruled out.
const PAIR_LIMIT = 400_000;
const CURVE_FLATNESS = 0.25;

const startOf = (s: StrokeEntity): Point => ({ x: s.pts[0]!, y: s.pts[1]! });

// ---- Ink: where a version has something drawn ----

interface Segment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface InkSegment extends Segment {
  width: number;
  color: string;
  /** The stroke it is of. */
  stroke: number;
}

interface Ink {
  segments: InkSegment[];
  grid: Grid<number>;
  /** The dashed lines of it, from end to end: which strokes they are. */
  dashed: Grid<number>;
  /** The widest line of it. */
  widest: number;
}

/** The strokes of a version as straight segments (curves flattened, dashed lines dash by dash), to look up by place. */
function inkOf(strokes: readonly StrokeEntity[]): Ink {
  const segments: InkSegment[] = [];
  const grid = new Grid<number>(32);
  const dashed = new Grid<number>(32);
  let widest = 0;
  strokes.forEach((stroke, k) => {
    widest = Math.max(widest, stroke.width);
    if (stroke.dashes) dashed.insertSegment(stroke.pts[0]!, stroke.pts[1]!, stroke.pts[2]!, stroke.pts[3]!, 0, k);
    for (const pts of drawnIn(stroke)) {
      const points = outlinePoints(pts);
      for (let n = 1; n < points.length; n++) {
        const [a, b] = [points[n - 1]!, points[n]!];
        grid.insertSegment(a.x, a.y, b.x, b.y, 0, segments.length);
        segments.push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y, width: stroke.width, color: stroke.color, stroke: k });
      }
    }
  });
  return { segments, grid, dashed, widest };
}

/**
 * The stretch of segment a→b (as distances from a along it, `length` long)
 * that lies within `reach` across of the segment `ink` and no further than
 * `beyond` past its ends along it, and with `round`, within `reach` of its
 * ends all round; null where none does. One interval: the band is convex.
 */
function stretchNear(
  a: Point,
  b: Point,
  length: number,
  ink: Segment,
  reach: number,
  beyond: number,
  round: boolean,
): Interval | null {
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  let lo = Infinity;
  let hi = -Infinity;
  const take = (from: number, to: number) => {
    if (from > to) return;
    lo = Math.min(lo, from);
    hi = Math.max(hi, to);
  };
  if (round) {
    for (const [cx, cy] of [
      [ink.x0, ink.y0],
      [ink.x1, ink.y1],
    ] as const) {
      const wx = a.x - cx;
      const wy = a.y - cy;
      const along = ux * wx + uy * wy;
      const disc = along * along - (wx * wx + wy * wy - reach * reach);
      if (disc >= 0) take(-along - Math.sqrt(disc), -along + Math.sqrt(disc));
    }
  }
  const span = Math.hypot(ink.x1 - ink.x0, ink.y1 - ink.y0);
  if (span > 0) {
    const vx = (ink.x1 - ink.x0) / span;
    const vy = (ink.y1 - ink.y0) / span;
    const wx = a.x - ink.x0;
    const wy = a.y - ink.y0;
    let from = -Infinity;
    let to = Infinity;
    const clip = (start: number, rate: number, low: number, high: number) => {
      if (Math.abs(rate) < 1e-12) {
        if (start < low || start > high) [from, to] = [Infinity, -Infinity];
        return;
      }
      const [p, q] = [(low - start) / rate, (high - start) / rate];
      from = Math.max(from, Math.min(p, q));
      to = Math.min(to, Math.max(p, q));
    };
    clip(wx * vx + wy * vy, ux * vx + uy * vy, -beyond, span + beyond);
    clip(wy * vx - wx * vy, uy * vx - ux * vy, -reach, reach);
    take(from, to);
  }
  const [start, end] = [Math.max(lo, 0), Math.min(hi, length)];
  return start < end ? [start, end] : null;
}

// Lines this close to parallel lie along each other (sin 15°).
const ALONG = 0.26;
// A line this little past the edge of a wider one it lies along (points) is under it.
const HAIR = 0.06;
// Lines whose ends lie on the dots of a printer are parallel up to this (sin 1°).
const PARALLEL = 0.0175;
// More of a line than this has another one beside it, as close as cannot be told apart: it is one of those that fill something in.
const BESIDE = 0.3;

const lengthOf = ({ pts }: StrokeEntity) => Math.hypot(pts[2]! - pts[0]!, pts[3]! - pts[1]!);

/** What is drawn of a stroke: a dashed line dash by dash, anything else whole. */
function drawnIn({ pts, dashes }: StrokeEntity): (readonly number[])[] {
  if (!dashes) return [pts];
  const [x0, y0, x1, y1] = pts as [number, number, number, number];
  const at = (share: number) => [x0 + (x1 - x0) * share, y0 + (y1 - y0) * share];
  return Array.from({ length: dashes.length / 2 }, (_, k) => [...at(dashes[2 * k]!), ...at(dashes[2 * k + 1]!)]);
}

/** A piece on the line it was looked up for: where it begins and ends along it (points), and the strokes it is of. */
interface PieceAlong {
  from: number;
  to: number;
  strokes: number[];
}

/**
 * Looks up the pieces on a line and as far again past its ends, in its colour
 * and of the widths asked for, in order.
 */
function piecesOf(strokes: readonly StrokeEntity[], ink: Ink, params: StrokeParams) {
  // The dots of a line stand alone; the small pieces that meet others are of a curve.
  const ends = new Map<string, number>();
  const keyOf = (x: number, y: number) => `${x.toFixed(2)},${y.toFixed(2)}`;
  for (const { x0, y0, x1, y1 } of ink.segments) {
    for (const key of [keyOf(x0, y0), keyOf(x1, y1)]) ends.set(key, (ends.get(key) ?? 0) + 1);
  }
  const alone = ({ x0, y0, x1, y1 }: Segment) => {
    const [a, b] = [keyOf(x0, y0), keyOf(x1, y1)];
    return a === b ? ends.get(a) === 2 : ends.get(a) === 1 && ends.get(b) === 1;
  };
  return (line: StrokeEntity, wide: (width: number) => boolean): PieceAlong[] => {
    const [x0, y0, x1, y1] = line.pts as [number, number, number, number];
    const length = Math.hypot(x1 - x0, y1 - y0);
    const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
    const far = length + 2 * params.dashGap;
    const found: PieceAlong[] = [];
    for (const id of ink.grid.querySegment(x0 - ux * far, y0 - uy * far, x1 + ux * far, y1 + uy * far, params.dashStraight)) {
      const segment = ink.segments[id]!;
      if (strokes[segment.stroke]!.kind !== 'line' || !wide(segment.width)) continue;
      if (!sameColour(segment.color, line.color, params.colorTolerance)) continue;
      const at = [[segment.x0 - x0, segment.y0 - y0], [segment.x1 - x0, segment.y1 - y0]] as const;
      if (at.some(([dx, dy]) => Math.abs(dx * uy - dy * ux) > params.dashStraight)) continue;
      const [p, q] = at.map(([dx, dy]) => dx * ux + dy * uy) as [number, number];
      const span = Math.hypot(segment.x1 - segment.x0, segment.y1 - segment.y0);
      // A dot across the line is of another one.
      if (span < params.dashLength && (!alone(segment) || Math.abs(p - q) < 0.7 * span)) continue;
      found.push({ from: Math.min(p, q), to: Math.max(p, q), strokes: [segment.stroke] });
    }
    return found.sort((a, b) => a.from - b.from || a.to - b.to);
  };
}

/** Pieces one after another, the same from either end: all there is of a line with a dash or two. */
interface Row {
  from: number;
  to: number;
  strokes: Set<number>;
  /** The longest piece, and the widest gap; null for a line drawn through. */
  pattern: DashPattern | null;
}

/** More pieces than these, and the line is read as a dashed one. */
const FEW = 5;

/** The rows among the pieces on one line. */
function rowsOf(pieces: readonly PieceAlong[], params: StrokeParams): Row[] {
  // One drawn in two pieces, end to end, is one.
  const whole: PieceAlong[] = [];
  for (const piece of pieces) {
    const last = whole[whole.length - 1];
    if (last && piece.from <= last.to + params.joinTolerance) {
      whole[whole.length - 1] = { from: last.from, to: Math.max(last.to, piece.to), strokes: [...last.strokes, ...piece.strokes] };
    } else whole.push(piece);
  }
  const even = (list: readonly number[]) => list.every((one, k) => Math.abs(one - list[list.length - 1 - k]!) <= params.dashEven);
  const rows: Row[] = [];
  for (let first = 0; first < whole.length; first++) {
    for (let last = first; last < whole.length && last < first + FEW; last++) {
      const row = whole.slice(first, last + 1);
      const gaps = row.slice(1).map(({ from }, k) => from - row[k]!.to);
      if (gaps.some((gap) => gap > params.dashGap)) break;
      const lengths = row.map(({ from, to }) => to - from);
      if (!even(lengths) || !even(gaps)) continue;
      const pattern = gaps.length > 0 ? { dash: Math.max(...lengths), gap: Math.max(...gaps) } : null;
      if (pattern && !gapSuits(pattern.gap, pattern.dash)) continue;
      rows.push({ from: row[0]!.from, to: row[row.length - 1]!.to, strokes: new Set(row.flatMap(({ strokes }) => strokes)), pattern });
    }
  }
  return rows;
}

/** Extent of `other` along `line`, in points from its start; null if it lies further off the line than `within`. */
function extentAlong(line: StrokeEntity, other: StrokeEntity, within: number): Interval | null {
  const length = lengthOf(line);
  const ux = (line.pts[2]! - line.pts[0]!) / length;
  const uy = (line.pts[3]! - line.pts[1]!) / length;
  const s: number[] = [];
  for (let k = 0; k < 4; k += 2) {
    const dx = other.pts[k]! - line.pts[0]!;
    const dy = other.pts[k + 1]! - line.pts[1]!;
    if (Math.abs(ux * dy - uy * dx) > within) return null;
    s.push(ux * dx + uy * dy);
  }
  return [Math.min(s[0]!, s[1]!), Math.max(s[0]!, s[1]!)];
}

/** The groups of old and new lines that lie along each other, within `within`, for a share `overlap` of the shorter one. */
function rowsAlong(older: readonly StrokeEntity[], newer: readonly StrokeEntity[], overlap: number, within: number): { old: number[]; new: number[] }[] {
  const bodies = new Grid<number>(32);
  newer.forEach(({ kind, pts }, j) => {
    if (kind === 'line') bodies.insertSegment(pts[0]!, pts[1]!, pts[2]!, pts[3]!, within, j);
  });
  const pairs: (readonly [number, number])[] = [];
  older.forEach((a, i) => {
    if (a.kind !== 'line') return;
    for (const j of bodies.querySegment(a.pts[0]!, a.pts[1]!, a.pts[2]!, a.pts[3]!, within)) {
      const b = newer[j]!;
      const extent = extentAlong(a, b, within);
      if (!extent || !extentAlong(b, a, within)) continue;
      const shared = Math.min(lengthOf(a), extent[1]) - Math.max(0, extent[0]);
      if (shared > 0 && shared >= overlap * Math.min(lengthOf(a), lengthOf(b))) pairs.push([i, j]);
    }
  });
  return clustersOf(pairs);
}

/** The groups that the pairs of old and new link. */
function clustersOf(pairs: readonly (readonly [number, number])[]): { old: number[]; new: number[] }[] {
  const partners = { old: new Map<number, number[]>(), new: new Map<number, number[]>() };
  const link = (map: Map<number, number[]>, key: number, to: number) => map.set(key, [...(map.get(key) ?? []), to]);
  for (const [i, j] of pairs) {
    link(partners.old, i, j);
    link(partners.new, j, i);
  }
  const seen = { old: new Set<number>(), new: new Set<number>() };
  const clusters: { old: number[]; new: number[] }[] = [];
  for (const start of partners.old.keys()) {
    if (seen.old.has(start)) continue;
    const cluster = { old: [start], new: [] as number[] };
    seen.old.add(start);
    for (let [a, b] = [0, 0]; a < cluster.old.length || b < cluster.new.length; ) {
      const side = a < cluster.old.length ? 'old' : 'new';
      const across = side === 'old' ? 'new' : 'old';
      for (const to of partners[side].get(cluster[side][side === 'old' ? a++ : b++]!)!) {
        if (seen[across].has(to)) continue;
        seen[across].add(to);
        cluster[across].push(to);
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

/** What several pieces of one line cover of it. */
interface Span {
  /** The stretches along the axis (points from its start), and the whole of it from its first end to its last. */
  stretches: Interval[];
  pts: number[];
  /** The point of the line there. */
  at(along: number): readonly [number, number];
}

/** The lines `lines`, all along `axis`, as pieces of one. */
function spanOf(lines: readonly StrokeEntity[], axis: StrokeEntity): Span {
  const length = lengthOf(axis);
  const [ux, uy] = [(axis.pts[2]! - axis.pts[0]!) / length, (axis.pts[3]! - axis.pts[1]!) / length];
  const ends = lines.flatMap(({ pts }) => [0, 2].map((k) => ({ x: pts[k]!, y: pts[k + 1]!, s: (pts[k]! - axis.pts[0]!) * ux + (pts[k + 1]! - axis.pts[1]!) * uy })));
  const [first, last] = [ends.reduce((a, b) => (b.s < a.s ? b : a)), ends.reduce((a, b) => (b.s > a.s ? b : a))];
  const at = (s: number) => {
    const share = (s - first.s) / (last.s - first.s);
    return [first.x + (last.x - first.x) * share, first.y + (last.y - first.y) * share] as const;
  };
  const stretches = lines.map((_, k): Interval => {
    const [a, b] = [ends[2 * k]!.s, ends[2 * k + 1]!.s];
    return [Math.min(a, b), Math.max(a, b)];
  });
  return { stretches: mergeIntervals(stretches, 0), pts: [first.x, first.y, last.x, last.y], at };
}

/** Two lines no further off than this (points) are drawn in one place. */
const PLACED = 0.02;

/** Whether two strokes in one place look the same to a pixel: the same colour, width and dashes, and as much of them drawn over itself. */
function drawnAlike(a: StrokeEntity, b: StrokeEntity): boolean {
  if (a.color !== b.color || Math.abs(a.width - b.width) > 0.02 || !a.dashes !== !b.dashes) return false;
  if (Math.abs((a.over ?? 0) - (b.over ?? 0)) >= 1) return false;
  if (!a.dashes || !b.dashes) return true;
  const length = lengthOf(a);
  return a.dashes.length === b.dashes.length && a.dashes.every((at, k) => Math.abs(at - b.dashes![k]!) * length <= 0.1);
}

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
 * Only what shows on the sheet is a change. A drawing put out again by CAD
 * is drawn otherwise all over: lines cut and joined elsewhere, pieces at the
 * corners, a fraction of a point off, black as a near black. None of that is
 * reported (see `covered`); what is drawn otherwise is given in `alike`, so
 * that the pictures do not report it either.
 *
 * Nor is what differs all over the sheet a change of any line of it: put out
 * with other plot settings, every line has another width and every dashed line
 * other dashes. `pensOf` tells from the lines of both versions whether that is
 * so, and which widths and dashes took the place of which; those are one style
 * from then on, and `pens` says that it was.
 *
 * 1. Unchanged: same geometry, same style (colours that look the same are
 *    one colour), same place.
 * 2. Changed: same geometry, about the same place (within what shows),
 *    another width, colour or dashing.
 * 3. Not shown: a stroke the other version has ink over. Nor is it a change
 *    where a line that stops for a text in one version, and goes on after it,
 *    is drawn through behind it in the other.
 * 4. Moved only: the same stroke elsewhere — but only if everything it
 *    touches moved by the same amount (a detail moved as a whole). A line
 *    that moved while its surroundings stayed is a real change and is not
 *    folded away. A line that overlaps a line in the other version along its
 *    own length is never read as moved: it was lengthened, shortened or cut.
 * 5. The rest, line by line: what of the old line is not covered by new lines
 *    on the same line is removed, and the other way round is added — unless
 *    the other version has ink over it. So a wall made longer reports just
 *    the extension. What is removed and what is added lie along each other
 *    from end to end where a line got another pen and is cut otherwise too:
 *    that line is changed, as in 2.
 */
export function diffStrokes(
  older: readonly StrokeEntity[],
  newer: readonly StrokeEntity[],
  pageDiagonal: number,
  params: StrokeParams,
  { original = older, known = [], texts = { old: [], new: [] } }: StrokeContext = {},
): StrokeDiff {
  const tol = params.positionTolerance;
  // What shows on the sheet: lines this close are where one another is.
  const seen = Math.max(tol, params.visibleTolerance);
  // How the sheet was put out: what differs all over it is no change of a line.
  const pens = pensOf(older, newer, params, known);
  const putOut = pens.whole || pens.dashes;
  const sameWidth = (was: number, now: number, dashed = false) =>
    Math.abs(was - now) <= params.widthTolerance || pens.usual(was, now, dashed);
  /** Dashed alike; on a sheet with other dashes, any two are, and a line too short to show them is drawn through. */
  const sameDashes = (a: StrokeEntity, b: StrokeEntity) => {
    const [was, now] = [patternOf(a), patternOf(b)];
    if (!was && !now) return true;
    if (was && now) return putOut || samePattern(was, now, params);
    if (!putOut) return false;
    const { dash, gap } = was ? pens.dashIn('new', was) : pens.dashIn('old', now!);
    return lengthOf(was ? b : a) <= 2 * dash + gap + tol;
  };
  const sameStyle = (a: StrokeEntity, b: StrokeEntity, inPlace = false) =>
    sameColour(a.color, b.color, params.colorTolerance) &&
    ((inPlace && pens.whole) || sameWidth(a.width, b.width, !!a.dashes && !!b.dashes)) &&
    sameDashes(a, b);

  /** Two lines of one version that are drawn with one pen. */
  const onePen = (a: StrokeEntity, b: StrokeEntity) =>
    sameColour(a.color, b.color, params.colorTolerance) && Math.abs(a.width - b.width) <= params.widthTolerance;

  /** How much of a line may be bare where a dashed one ends: a gap of it. */
  const gapIn = (stroke: StrokeEntity) => (stroke.dashes ? patternOf(stroke)!.gap + tol : 0);

  const changes: StrokeChange[] = [];
  /** Which strokes a change is of. */
  const strokesOf = new Map<StrokeChange, { old: readonly number[]; new: readonly number[] }>();
  const tell = (change: StrokeChange, of: { old?: readonly number[]; new?: readonly number[] }) => {
    changes.push(change);
    strokesOf.set(change, { old: [], new: [], ...of });
  };

  // ---- 1 and 2: same geometry in the same place ----
  const inPlace = (
    oldIds: number[],
    newIds: number[],
    styled: boolean,
    from: readonly StrokeEntity[] = older,
    within = tol,
  ) => {
    const starts = new Grid<number>(Math.max(within, 0.25));
    newIds.forEach((j, col) => {
      starts.insert({ x: newer[j]!.pts[0]!, y: newer[j]!.pts[1]!, width: 0, height: 0 }, col);
    });
    const edges: Edge[] = [];
    oldIds.forEach((i, row) => {
      const a = from[i]!;
      const near = starts.query({ x: a.pts[0]! - within, y: a.pts[1]! - within, width: 2 * within, height: 2 * within });
      for (const col of near) {
        const b = newer[newIds[col]!]!;
        // In the same style for "the same", in another for "restyled".
        if (sameStyle(a, b, true) !== styled) continue;
        const gap = pointGap(a, b);
        if (gap.max <= within) edges.push({ row, col, cost: gap.sum });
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
  const alike: StrokeDiff['alike'] = [];
  for (const [i, j] of same.pairs) {
    const [a, b] = [older[i]!, newer[j]!];
    const off = drawnAlike(a, b) ? pointGap(a, b).max : null;
    if (off !== null && off <= PLACED) continue;
    for (const { pts, width } of [a, b]) alike.push(off === null ? { pts, width } : { pts, width, off });
  }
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
  // Another width or colour, in the same place as far as it shows.
  const restyled = inPlace(fixed.restOld, fixed.restNew, false, older, seen);
  let restOld = restyled.restOld;
  let restNew = restyled.restNew;
  const ink = { old: inkOf(older), new: inkOf(newer) };

  // ---- Short lines on a sheet with other dashes ----
  // Of a line with room for a dash or two only a few pieces are drawn, too few
  // to be read as a dashed line (see dashes.ts). If the pieces of both versions
  // begin and end at the same two places, and are the same from either end, as
  // CAD fits its dashes into a line, they are that line.
  const pieces = pens.dashes ? { old: piecesOf(older, ink.old, params), new: piecesOf(newer, ink.new, params) } : null;
  if (pieces) {
    const free = { old: new Set(restOld), new: new Set(restNew) };
    /** Broken as the other one, or drawn through: then too short for the gaps to be more than those of dashes. */
    const fits = (row: Row, { pattern }: Row, side: 'old' | 'new') => {
      if (row.pattern) return true;
      if (!pattern || pattern.gap > pattern.dash / 3) return false;
      const { dash, gap } = pens.dashIn(side, pattern);
      return row.to - row.from <= 2 * dash + gap + tol;
    };
    for (const side of ['old', 'new'] as const) {
      const across = side === 'old' ? 'new' : 'old';
      for (const id of [...free[side]]) {
        const line = (side === 'old' ? older : newer)[id]!;
        if (line.kind !== 'line' || !free[side].has(id)) continue;
        const sameAs = (width: number) => (side === 'old' ? sameWidth(line.width, width, true) : sameWidth(width, line.width, true));
        const there = rowsOf(pieces[across](line, sameAs), params);
        const here = there.length > 0 ? pieces[side](line, (width) => Math.abs(width - line.width) <= params.widthTolerance) : [];
        for (const row of rowsOf(here, params)) {
          if (!row.strokes.has(id)) continue;
          const other = there.find(
            (one) =>
              Math.abs(one.from - row.from) <= tol && Math.abs(one.to - row.to) <= tol && fits(row, one, side) && fits(one, row, across),
          );
          if (!other) continue;
          for (const [at, { strokes }] of [[side, row], [across, other]] as const) {
            for (const k of strokes) {
              if (!free[at].delete(k)) continue;
              const { pts, width } = (at === 'old' ? older : newer)[k]!;
              alike.push({ pts, width });
            }
          }
          break;
        }
      }
    }
    restOld = restOld.filter((i) => free.old.has(i));
    restNew = restNew.filter((j) => free.new.has(j));
  }
  const loose = { old: new Set(restOld), new: new Set(restNew) };

  /**
   * Whether a stroke of one version, or the piece `pts` of one, is under ink
   * of the other, so that the difference does not show: all of it but less
   * than `seen` in all lies
   * - beside a line of the other version that lies along it, of the same
   *   colour and width, within `seen` across and `tol` past its ends — if
   *   that line is not matched already (a line taken out beside one that
   *   stayed is taken out);
   * - or right under a line that lies along it and is matched: one at least as
   *   wide, or, on a sheet put out with other pens, one its pen makes;
   * - or under a line of the same colour that crosses it: within half the
   *   widths of both and `tol` (a line cut where others cross it is the line
   *   it was; a piece at a corner is part of the corner) — but no more than
   *   twice `seen` in all beside their ink: a mark that many lines cross is
   *   not under them;
   * - or, on a sheet with other dashes, along a dashed line, and is no longer
   *   than a dash: it is one of its dashes, or what a corner left of one.
   * A stroke with nothing over it at all shows, however short (a dot). The ink
   * of the strokes `gone` of the other version is left out.
   */
  const covered = (pts: readonly number[], { width, color }: StrokeEntity, side: 'old' | 'new', gone: ReadonlySet<number> = NONE): boolean => {
    const points = outlinePoints(pts);
    const across = side === 'old' ? 'new' : 'old';
    const [other, free] = [ink[across], loose[across]];
    const sameAs = (wide: number, dashed = false) => (side === 'old' ? sameWidth(width, wide, dashed) : sameWidth(wide, width, dashed));
    /** How far off a line this wide that lies along it covers it. */
    const over = (wide: number) =>
      Math.max(
        wide >= width - params.widthTolerance ? Math.max(0, (wide - width) / 2) + HAIR : -1,
        pens.widths && sameAs(wide) ? params.dashStraight : -1,
      );
    const under = (segment: InkSegment) => (width + segment.width) / 2 + tol;
    const pad = Math.max(seen, (width + other.widest) / 2 + tol);
    const stretches: Interval[] = [];
    // The same, but of the lines that cross it only what is under their ink.
    const inked: Interval[] = [];
    let offset = 0;
    let touched = false;
    for (let n = 1; n < points.length; n++) {
      const [a, b] = [points[n - 1]!, points[n]!];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      for (const id of other.grid.querySegment(a.x, a.y, b.x, b.y, pad)) {
        const segment = other.segments[id]!;
        if (gone.has(segment.stroke) || !sameColour(segment.color, color, params.colorTolerance)) continue;
        const span = Math.hypot(segment.x1 - segment.x0, segment.y1 - segment.y0);
        if (length === 0) {
          // A dot: under ink or not.
          const near = segmentDistance(a, a, { x: segment.x0, y: segment.y0 }, { x: segment.x1, y: segment.y1 });
          if (near <= under(segment)) touched = true;
          continue;
        }
        const cross = span > 0 ? ((b.x - a.x) * (segment.y1 - segment.y0) - (b.y - a.y) * (segment.x1 - segment.x0)) / (length * span) : 1;
        const take = (list: Interval[], stretch: Interval | null) => {
          if (stretch) list.push([offset + stretch[0], offset + stretch[1]]);
        };
        if (Math.abs(cross) > ALONG) {
          take(stretches, stretchNear(a, b, length, segment, under(segment), 0, true));
          take(inked, stretchNear(a, b, length, segment, segment.width / 2 + HAIR, 0, true));
          continue;
        }
        const beside = free.has(segment.stroke) && sameAs(segment.width);
        if (!beside && (free.has(segment.stroke) || over(segment.width) < 0)) continue;
        const stretch = beside ? stretchNear(a, b, length, segment, seen, tol, false) : stretchNear(a, b, length, segment, over(segment.width), 0, false);
        take(stretches, stretch);
        take(inked, stretch);
      }
      offset += length;
    }
    if (offset === 0) return touched;
    if (putOut && points.length === 2) {
      const [a, b] = [points[0]!, points[1]!];
      for (const k of other.dashed.querySegment(a.x, a.y, b.x, b.y, tol)) {
        const line = (side === 'old' ? newer : older)[k]!;
        if (gone.has(k) || !sameColour(line.color, color, params.colorTolerance) || !sameAs(line.width, true)) continue;
        const { dash, gap } = pens.dashIn(side, patternOf(line)!);
        if (offset > dash + 2 * gap) continue;
        const [x0, y0, x1, y1] = line.pts as [number, number, number, number];
        const stretch = stretchNear(a, b, offset, { x0, y0, x1, y1 }, tol, gap + tol, false);
        if (stretch) for (const list of [stretches, inked]) list.push(stretch);
      }
    }
    if (stretches.length === 0) return false;
    const bare = (list: Interval[]) =>
      subtractIntervals([[0, offset]], mergeIntervals(list, 0)).reduce((sum, [from, to]) => sum + to - from, 0);
    return bare(stretches) < seen && bare(inked) < 2 * seen;
  };
  /** Where the texts of a version stand; made only if it is asked for. */
  const stands: { [side in 'old' | 'new']?: ReturnType<typeof standsOf> } = {};
  /** The places where a line stops for a text in one version only: the pieces it stops and goes on with. */
  const through = new Set<string>();
  /**
   * Whether a piece of a line is in the other version as well but for texts it
   * stops for there: the line goes on after them, in both versions, and the
   * gap is as long as they are, give or take `textGap`. A gap that is longer,
   * or in the middle of a text (a line that strikes all of it out but a word),
   * is one of the drawing.
   */
  const behindText = (pts: readonly number[], stroke: StrokeEntity, side: 'old' | 'new'): boolean => {
    const across = side === 'old' ? 'new' : 'old';
    if (texts[across].length === 0 || pts.length !== 4) return false;
    const [x0, y0, x1, y1] = pts as [number, number, number, number];
    const length = Math.hypot(x1 - x0, y1 - y0);
    const standing = (stands[across] ??= standsOf(texts[across], params.textGap))({ x: x0, y: y0 }, { x: x1, y: y1 });
    if (standing.length === 0) return false;
    const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
    const from = Math.min(0, ...standing.map(({ clear }) => clear[0])) - params.dashGap;
    const to = Math.max(length, ...standing.map(({ clear }) => clear[1])) + params.dashGap;
    /** What a version has drawn of the line, in order along it. */
    const drawnOn = (version: 'old' | 'new') => {
      const found: { from: number; to: number; id: number }[] = [];
      for (const id of ink[version].grid.querySegment(x0 + ux * from, y0 + uy * from, x0 + ux * to, y0 + uy * to, seen)) {
        const segment = ink[version].segments[id]!;
        const ends = [[segment.x0 - x0, segment.y0 - y0], [segment.x1 - x0, segment.y1 - y0]] as const;
        const at = ends.map(([dx, dy]) => dx * ux + dy * uy);
        // The ends of the piece may be as far off as that themselves, and what is beyond it farther.
        const beyond = Math.max(0, -Math.min(...at), Math.max(...at) - length);
        if (ends.some(([dx, dy]) => Math.abs(dx * uy - dy * ux) > params.dashStraight * (1 + beyond / length))) continue;
        const other = (version === 'old' ? older : newer)[segment.stroke]!;
        const [was, now] = side === 'old' ? [stroke, other] : [other, stroke];
        // On a sheet with other dashes, a line has others on each side of a text as well: they are fitted into it.
        const alike = () => (pens.dashes ? sameColour(was.color, now.color, params.colorTolerance) && sameWidth(was.width, now.width, true) : sameStyle(was, now));
        if (!(version === side ? onePen(stroke, other) : alike())) continue;
        // A dashed line may stop in a gap of its own.
        const gap = patternOf(other)?.gap ?? 0;
        found.push({ from: Math.min(...at) - gap, to: Math.max(...at) + gap, id });
      }
      return found.sort((a, b) => a.from - b.from);
    };
    const there = drawnOn(across);
    let last = there[0];
    if (!last || last.from > seen) return false;
    let here: Interval[] | null = null;
    const gaps: string[] = [];
    for (const piece of there) {
      const gap: Interval = [last.to, piece.from];
      if (Math.min(gap[1], length) - Math.max(gap[0], 0) > seen) {
        here ??= mergeIntervals(drawnOn(side).map((one): Interval => [one.from, one.to]), pens.dashes ? params.dashGap : seen);
        const [before, after] = [last, piece];
        // Drawn through, from before the gap to after it: a line, longer than a letter, and no piece of a curve.
        const line = here.find(([start, end]) => [before, after].every((one) => Math.min(end, one.to) - Math.max(start, one.from) > seen));
        const at = line ? textsOfGap(gap, standing, tol) : [];
        if (at.length > 0 && line![1] - line![0] > Math.max(...at.map(({ size }) => size))) gaps.push(`${side} ${before.id} ${after.id}`);
        else if (!pens.dashes || gap[1] - gap[0] > params.dashGap) return false;
      }
      if (piece.to > last.to) last = piece;
    }
    if (gaps.length === 0 || last.to < length - seen) return false;
    for (const gap of gaps) through.add(gap);
    return true;
  };
  /** All that is drawn of a stroke, so far as that goes. */
  const hiddenIn = (stroke: StrokeEntity, side: 'old' | 'new') => drawnIn(stroke).every((pts) => covered(pts, stroke, side));

  for (const [i, j] of restyled.pairs) {
    const [a, b] = [older[i]!, newer[j]!];
    // Under the lines that meet there in both versions (a piece at a corner
    // drawn thinner): drawn otherwise, it does not show.
    if (hiddenIn(a, 'old') && hiddenIn(b, 'new')) {
      alike.push({ pts: a.pts, width: a.width }, { pts: b.pts, width: b.width });
      continue;
    }
    tell({ kind: 'changed', was: a.pts, now: b.pts, width: Math.max(a.width, b.width) }, { old: [i], new: [j] });
  }

  // ---- Lines of the two versions that lie along each other ----
  // overlapsOld[i]: the stretches of old line i (in points from its start)
  // that a leftover new line covers; overlapsNew likewise.
  const overlapsOld = new Map<number, Interval[]>();
  const overlapsNew = new Map<number, Interval[]>();
  const anchored = { old: new Set<number>(), new: new Set<number>() };
  // Where a dashed line ends in a gap, or lacks a dash the other version's
  // dashes are longer than, does not show: how much may be bare at an end of
  // the line, and in it.
  const slack = { old: new Map<number, { end: number; within: number }>(), new: new Map<number, { end: number; within: number }>() };
  {
    const bodies = new Grid<number>(32);
    for (const j of restNew) {
      const b = newer[j]!;
      if (b.kind === 'line') bodies.insertSegment(b.pts[0]!, b.pts[1]!, b.pts[2]!, b.pts[3]!, seen, j);
    }
    const add = (map: Map<number, Interval[]>, key: number, interval: Interval) => {
      const list = map.get(key);
      if (list) list.push(interval);
      else map.set(key, [interval]);
    };
    for (const i of restOld) {
      const a = older[i]!;
      if (a.kind !== 'line') continue;
      const la = lengthOf(a);
      for (const j of bodies.querySegment(a.pts[0]!, a.pts[1]!, a.pts[2]!, a.pts[3]!, seen)) {
        const b = newer[j]!;
        // Another colour or width along it is another line, or that line restyled (see the end).
        if (!sameStyle(a, b)) continue;
        const lb = lengthOf(b);
        const onOld = extentAlong(a, b, seen);
        const onNew = extentAlong(b, a, seen);
        if (!onOld || !onNew) continue;
        const shared = Math.min(la, onOld[1]) - Math.max(0, onOld[0]);
        if (shared <= 0) continue;
        add(overlapsOld, i, [Math.max(0, onOld[0]), Math.min(la, onOld[1])]);
        add(overlapsNew, j, [Math.max(0, onNew[0]), Math.min(lb, onNew[1])]);
        const dashes = [patternOf(a), patternOf(b)].filter((one) => one !== null);
        if (dashes.length > 0) {
          const end = Math.max(...dashes.map(({ gap }) => gap)) + tol;
          const within = putOut ? Math.min(...dashes.map(({ dash, gap }) => dash + 2 * gap)) + tol : tol;
          for (const [map, id] of [[slack.old, i], [slack.new, j]] as const) {
            const known = map.get(id);
            map.set(id, { end: Math.max(end, known?.end ?? 0), within: Math.max(within, known?.within ?? 0) });
          }
        }
        if (shared >= params.changeOverlap * Math.min(la, lb)) {
          anchored.old.add(i);
          anchored.new.add(j);
        }
      }
    }
  }

  // ---- 3: what does not show: strokes the other version has ink over ----
  const hidden = { old: new Set<number>(), new: new Set<number>() };
  for (const i of restOld) {
    if (!hiddenIn(older[i]!, 'old') && !behindText(older[i]!.pts, older[i]!, 'old')) continue;
    hidden.old.add(i);
    alike.push({ pts: older[i]!.pts, width: older[i]!.width });
  }
  for (const j of restNew) {
    if (!hiddenIn(newer[j]!, 'new') && !behindText(newer[j]!.pts, newer[j]!, 'new')) continue;
    hidden.new.add(j);
    alike.push({ pts: newer[j]!.pts, width: newer[j]!.width });
  }

  // ---- 4: moved ----
  const freeOld = restOld.filter((i) => !anchored.old.has(i) && !hidden.old.has(i));
  const freeNew = restNew.filter((j) => !anchored.new.has(j) && !hidden.new.has(j));
  let gate: number | null = null;
  const moved: (readonly [number, number])[] = [];
  if (freeOld.length > 0 && freeNew.length > 0) {
    // Same shape: same kind and colour, and every point sits the same way
    // relative to the start. Bucketed by the vector from start to end.
    const cell = (v: number) => Math.round(v / tol);
    const shapeKey = (s: StrokeEntity, dx: number, dy: number) => {
      const n = s.pts.length;
      return `${s.kind}|${cell(s.pts[n - 2]! - s.pts[0]!) + dx}|${cell(s.pts[n - 1]! - s.pts[1]!) + dy}`;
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

  // A move is "moved only" if everything the stroke touches moved along with
  // it. A mark is one thing: where one line of a triangle at an opening
  // touches the wall, all of the triangle went from here to there.
  const settled = { old: new Set<number>(), new: new Set<number>() };
  const marks = { old: new Map<number, number>(), new: new Map<number, number>() };
  /** Of those that seemed to have stayed: how many went, one to the place of another. */
  let relayed = 0;
  if (moved.length > 0) {
    const shiftOfOld = new Map<number, Point>();
    const shiftOfNew = new Map<number, Point>();
    for (const [i, j] of moved) {
      const d = { x: newer[j]!.pts[0]! - older[i]!.pts[0]!, y: newer[j]!.pts[1]! - older[i]!.pts[1]! };
      shiftOfOld.set(i, d);
      shiftOfNew.set(j, d);
    }
    // Strokes touch where their ink does: centre lines within half their
    // widths and `touchDistance`. A rule that ends under a wide border touches it.
    const near = params.touchDistance;
    const index = (strokes: readonly StrokeEntity[]) => {
      const grid = new Grid<number>(32);
      strokes.forEach((s, k) => grid.insert(padded(strokeBounds(s), near + s.width / 2), k));
      return grid;
    };
    const oldIndex = index(older);
    const newIndex = index(newer);
    const outlines = { old: new Map<number, Point[]>(), new: new Map<number, Point[]>() };
    const inOld = { strokes: older, grid: oldIndex, cache: outlines.old, shifts: shiftOfOld };
    const inNew = { strokes: newer, grid: newIndex, cache: outlines.new, shifts: shiftOfNew };
    /** The strokes that one touches: those that moved along with it, or the others. */
    function* touched({ strokes, grid, cache, shifts }: typeof inOld, k: number, along: boolean) {
      const d = shifts.get(k)!;
      const self = outlineOf(strokes[k]!, cache, k);
      for (const other of grid.query(padded(strokeBounds(strokes[k]!), strokes[k]!.width / 2))) {
        if (other === k) continue;
        const shift = shifts.get(other);
        if (along !== (!!shift && Math.hypot(shift.x - d.x, shift.y - d.y) <= tol)) continue;
        const reach = near + (strokes[k]!.width + strokes[other]!.width) / 2;
        if (outlineDistance(self, outlineOf(strokes[other]!, cache, other), reach) <= reach) yield other;
      }
    }
    // A frame that went by its own height has one side where the other was:
    // that one seems to have stayed, and the one beyond to have gone twice as
    // far as the sides between. All of them went as those did.
    const stayed = (strokes: readonly StrokeEntity[], ids: Iterable<number>, shifts: ReadonlyMap<number, Point>) => {
      const starts = new Grid<number>(32);
      for (const k of ids) starts.insert({ ...startOf(strokes[k]!), width: 0, height: 0 }, k);
      /** The one that is where `stroke` would be so far on. */
      return (stroke: StrokeEntity, by: Point, sign: 1 | -1) => {
        const there = { ...stroke, pts: stroke.pts.map((v, n) => v + sign * (n % 2 === 0 ? by.x : by.y)) };
        const at = startOf(there);
        const near = starts.query({ x: at.x - tol, y: at.y - tol, width: 2 * tol, height: 2 * tol });
        return near.find((k) => !shifts.has(k) && (sign === 1 ? sameStyle(there, strokes[k]!) : sameStyle(strokes[k]!, there)) && pointGap(strokes[k]!, there).max <= tol);
      };
    };
    const inBoth = new Map(same.pairs);
    const [stayedOld, stayedNew] = [
      stayed(older, [...inBoth.keys(), ...hidden.old], shiftOfOld),
      stayed(newer, [...inBoth.values(), ...hidden.new], shiftOfNew),
    ];
    for (const [k, [i, j]] of [...moved.entries()]) {
      const far = shiftOfOld.get(i)!;
      for (const other of touched(inOld, i, false)) {
        const step = shiftOfOld.get(other);
        if (!step || Math.hypot(far.x - 2 * step.x, far.y - 2 * step.y) > 2 * seen) continue;
        const [a, b] = [stayedOld(newer[j]!, step, -1), stayedNew(older[i]!, step, 1)];
        if (a === undefined || b === undefined) continue;
        moved[k] = [i, b];
        moved.push([a, j]);
        for (const one of [i, a]) shiftOfOld.set(one, step);
        for (const one of [j, b]) shiftOfNew.set(one, step);
        if (inBoth.has(a)) relayed++;
        break;
      }
    }
    const held = new Set(moved.filter(([i, j]) => !touched(inOld, i, false).next().done || !touched(inNew, j, false).next().done).map(([, j]) => j));
    const looked = new Set<number>();
    for (const start of [...held]) {
      if (looked.has(start)) continue;
      const mark = new Set([start]);
      let box = strokeBounds(newer[start]!);
      const isMark = () => mark.size <= params.markLines || Math.max(box.width, box.height) <= params.markSize;
      for (const j of mark) {
        if (!isMark()) break;
        for (const other of touched(inNew, j, true)) {
          mark.add(other);
          box = unionRect(box, strokeBounds(newer[other]!));
        }
      }
      for (const j of mark) looked.add(j);
      if (!isMark()) continue;
      for (const j of mark) {
        held.add(j);
        marks.new.set(j, start);
      }
    }
    for (const [i, j] of moved) {
      if (held.has(j)) {
        const mark = marks.new.get(j);
        if (mark !== undefined) marks.old.set(i, mark);
        continue;
      }
      tell({ kind: 'moved', was: older[i]!.pts, now: newer[j]!.pts, width: newer[j]!.width }, { old: [i], new: [j] });
      settled.old.add(i);
      settled.new.add(j);
    }
  }
  restOld = restOld.filter((i) => !settled.old.has(i) && !hidden.old.has(i));
  restNew = restNew.filter((j) => !settled.new.has(j) && !hidden.new.has(j));

  // ---- 5: what is left, line by line ----
  /** The pieces of a stroke that show: none of them along a line of the other version, or under its ink (that of `without` left out). */
  const leftover = (id: number, side: 'old' | 'new', without: ReadonlySet<number> = NONE): (readonly number[])[] => {
    const stroke = (side === 'old' ? older : newer)[id]!;
    const along = (side === 'old' ? overlapsOld : overlapsNew).get(id);
    if (stroke.kind !== 'line') return covered(stroke.pts, stroke, side, without) ? [] : [stroke.pts];
    const [x0, y0, x1, y1] = stroke.pts as [number, number, number, number];
    const length = Math.hypot(x1 - x0, y1 - y0);
    const piece = (from: number, to: number): readonly number[] =>
      from === 0 && to === length
        ? stroke.pts
        : [
            x0 + ((x1 - x0) * from) / length,
            y0 + ((y1 - y0) * from) / length,
            x0 + ((x1 - x0) * to) / length,
            y0 + ((y1 - y0) * to) / length,
          ];
    const bare = slack[side].get(id) ?? { end: tol, within: tol };
    let dots: PieceAlong[] | null = null;
    /** On a sheet with other dashes: between the line and a dot that follows, or with the dot in it, it is a gap of the other version. */
    const dotted = (from: number, to: number) => {
      if (!pieces || to - from > params.dashGap) return false;
      dots ??= pieces[side === 'old' ? 'new' : 'old'](stroke, (width) => (side === 'old' ? sameWidth(stroke.width, width, true) : sameWidth(width, stroke.width, true)))
        .filter((piece) => piece.to - piece.from < params.dashLength);
      const [first, last] = [from === 0 ? to - params.dashGap : from - tol, to === length ? from + params.dashGap : to + tol];
      return dots.some((dot) => dot.from >= first && dot.to <= last);
    };
    const out: (readonly number[])[] = [];
    for (const [from, to] of subtractIntervals([[0, length]], mergeIntervals(along ?? [], 0))) {
      // Slivers are disagreement within the tolerance, not a change.
      if (along && (to - from <= (from === 0 || to === length ? bare.end : bare.within) || dotted(from, to))) continue;
      if (behindText(piece(from, to), stroke, side)) continue;
      if (!stroke.dashes) {
        if (!covered(piece(from, to), stroke, side, without)) out.push(piece(from, to));
        continue;
      }
      // Of a dashed line only the dashes are there: from the first that shows to the last.
      let shown: Interval | null = null;
      for (let k = 0; k < stroke.dashes.length; k += 2) {
        const [start, end] = [Math.max(from, stroke.dashes[k]! * length), Math.min(to, stroke.dashes[k + 1]! * length)];
        if (end - start <= (along ? tol : 0) || covered(piece(start, end), stroke, side, without)) continue;
        shown = [shown ? shown[0] : start, end];
      }
      if (shown) out.push(piece(...shown));
    }
    return out;
  };
  // Where a line lies along one of the other version it is drawn otherwise (a
  // fraction off, cut elsewhere, a near colour), not changed; nor is what the
  // other version has ink over.
  const left = { old: new Map<number, (readonly number[])[]>(), new: new Map<number, (readonly number[])[]>() };
  for (const [side, rest, overlaps] of [['old', restOld, overlapsOld], ['new', restNew, overlapsNew]] as const) {
    for (const id of rest) {
      const pieces = leftover(id, side);
      const { pts, width } = (side === 'old' ? older : newer)[id]!;
      if (overlaps.has(id) || pieces.length === 0) alike.push({ pts, width });
      left[side].set(id, pieces);
    }
  }
  const lost = { old: inPieces(left.old, older, marks.old), new: inPieces(left.new, newer, marks.new) };
  // The dashes of a line do not show under one that is drawn through, as long
  // as that one is there. Where it has gone itself, the dashed one has taken
  // its place: the same line, dashed now, and the other way round.
  for (const side of ['old', 'new'] as const) {
    const [strokes, others] = side === 'old' ? [older, lost.new] : [newer, lost.old];
    const bodies = new Grid<number>(32);
    others.forEach(({ kind, pts }, n) => {
      if (kind === 'line') bodies.insertSegment(pts[0]!, pts[1]!, pts[2]!, pts[3]!, seen, n);
    });
    for (const id of [...left[side].keys(), ...hidden[side]]) {
      const stroke = strokes[id]!;
      const gap = patternOf(stroke)?.gap;
      if (gap === undefined) continue;
      const without = new Set<number>();
      for (const n of bodies.querySegment(stroke.pts[0]!, stroke.pts[1]!, stroke.pts[2]!, stroke.pts[3]!, seen)) {
        const other = others[n]!;
        const extent = extentAlong(stroke, other, seen);
        if (!extent || !extentAlong(other, stroke, seen)) continue;
        if (Math.min(lengthOf(stroke), extent[1]) - Math.max(0, extent[0]) > gap) without.add(other.id);
      }
      if (without.size > 0) left[side].set(id, leftover(id, side, without));
    }
  }
  const [gone, come] = [inPieces(left.old, older, marks.old), inPieces(left.new, newer, marks.new)];

  // A line with another pen is the same line, changed, also where the versions
  // cut it differently (a rule of a table drawn through, or cell by cell up to
  // the lines that cross it): what is gone and what has come lie along each
  // other from end to end.
  const told = { old: new Set<number>(), new: new Set<number>() };
  for (const row of rowsAlong(gone, come, params.changeOverlap, seen)) {
    const [was, now] = [row.old.map((k) => gone[k]!), row.new.map((k) => come[k]!)];
    if (![was, now].every(([first, ...others]) => others.every((one) => onePen(first!, one)))) continue;
    const axis = [...was, ...now].reduce((longest, one) => (lengthOf(one) > lengthOf(longest) ? one : longest));
    const [before, after] = [spanOf(was, axis), spanOf(now, axis)];
    // A dashed line may end a gap before the line it is.
    const slack = Math.max(seen, ...was.map(({ id }) => gapIn(older[id]!)), ...now.map(({ id }) => gapIn(newer[id]!)));
    const bare = (span: Span, other: Span, stroke: StrokeEntity, side: 'old' | 'new') =>
      subtractIntervals(span.stretches, other.stretches).some(([from, to]) => to - from > slack && !covered([...span.at(from), ...span.at(to)], stroke, side));
    if (bare(before, after, was[0]!, 'old') || bare(after, before, now[0]!, 'new')) continue;
    tell(
      { kind: 'changed', was: before.pts, now: after.pts, width: Math.max(was[0]!.width, now[0]!.width) },
      { old: was.map(({ id }) => id), new: now.map(({ id }) => id) },
    );
    for (const k of row.old) told.old.add(k);
    for (const k of row.new) told.new.add(k);
  }
  gone.forEach(({ pts, width, mark, id }, k) => {
    if (!told.old.has(k)) tell({ kind: 'removed', was: pts, now: null, width, ...(mark === undefined ? {} : { mark }) }, { old: [id] });
  });
  come.forEach(({ pts, width, mark, id }, k) => {
    if (!told.new.has(k)) tell({ kind: 'added', was: null, now: pts, width, ...(mark === undefined ? {} : { mark }) }, { new: [id] });
  });

  // ---- 6 and 7: lines that are dashed now, or no more, which were not told as one yet ----
  /** How many lines are told by their pieces so far (see StrokeChange). */
  let line = 0;
  /** How the lines of a version are dashed. */
  const dashedOn: { [side in 'old' | 'new']: DashPattern[] } = {
    old: older.flatMap((stroke) => patternOf(stroke) ?? []),
    new: newer.flatMap((stroke) => patternOf(stroke) ?? []),
  };
  // Curves.
  /**
   * The changes, with those along a dashed curve told as what they are of that
   * one line. Where the other version has a line all along it, it was, or is
   * now, drawn through or dashed otherwise: one change. It is none where that
   * is so on all of the sheet, or where the dashes only begin elsewhere. What
   * else there is of it (it is new, or longer by a few dashes) stays, as
   * pieces of one line.
   */
  const withCurves = (): StrokeChange[] => {
    const near = closeTo(strokesOf.keys());
    const curved = { old: dashedCurves(older, params, near), new: dashedCurves(newer, params, near) };
    const strokes = { old: older, new: newer };
    const mates = { old: new Map(same.pairs), new: new Map(same.pairs.map(([i, j]) => [j, i] as const)) };
    const lines = { old: new Map<number, number>(), new: new Map<number, number>() };
    const left = new Set(changes);
    const out: StrokeChange[] = [];
    const places = new Grid<StrokeChange>(32);
    if (curved.old.length + curved.new.length > 0) {
      for (const change of strokesOf.keys()) for (const pts of [change.was, change.now]) if (pts) places.insert(strokeBounds({ pts }), change);
    }
    for (const side of ['old', 'new'] as const) dashedOn[side].push(...curved[side].map(({ pattern }) => pattern));
    for (const [side, across] of [['new', 'old'], ['old', 'new']] as const) {
      for (const curve of curved[side]) {
        line++;
        const own = new Set(curve.strokes);
        for (const k of own) lines[side].set(k, line);
        const ends = curve.pattern.gap + tol;
        const path = lengthened(curve.path, ends);
        const lies = (pts: readonly number[] | null) => !pts || stretchesOn(path, pts, seen).share >= params.changeOverlap;
        const along = places.query(boundsOfPoints(path.points)).filter((change) => left.has(change) && lies(change.was) && lies(change.now));
        if (along.length === 0) continue;

        // What the other version has on the way, by pen: but for a line that stayed, over which this one is drawn.
        const there = new Map<string, { pen: StrokeEntity; ids: Set<number>; on: Interval[] }>();
        const looked = new Set<number>();
        path.points.forEach((b, n) => {
          const a = path.points[Math.max(0, n - 1)]!;
          for (const id of ink[across].grid.querySegment(a.x, a.y, b.x, b.y, seen)) {
            const k = ink[across].segments[id]!.stroke;
            if (looked.has(k)) continue;
            looked.add(k);
            const stroke = strokes[across][k]!;
            const mate = mates[across].get(k);
            if (stroke.dashes || (mate !== undefined && !own.has(mate)) || (stroke.kind === 'line' && lengthOf(stroke) > params.markSize)) continue;
            const { stretches } = stretchesOn(path, stroke.pts, seen);
            if (stretches.length === 0) continue;
            const key = `${stroke.color}|${Math.round(stroke.width / params.widthTolerance)}`;
            const one = there.get(key) ?? { pen: stroke, ids: new Set(), on: [] };
            one.ids.add(k);
            one.on.push(...stretches);
            there.set(key, one);
          }
        });
        const [mine] = curve.strokes.map((k) => strokes[side][k]!);
        const ofOnePen = ({ color, width }: StrokeEntity) =>
          sameColour(mine!.color, color, params.colorTolerance) && (pens.whole || (side === 'old' ? sameWidth(mine!.width, width) : sameWidth(width, mine!.width)));
        const usual = pens.dashIn(across, curve.pattern);
        // A dash that is gone from one of them, or a wider opening, is a change of its own.
        const evenly = (widest: number, isSame: boolean, { dash, gap }: DashPattern) =>
          widest <= (!isSame ? 2 * gap : putOut ? dash + 2 * gap : gap + params.dashEven) + tol;
        const bare = lineAlong(path, curve.strokes.flatMap((k) => stretchesOn(path, strokes[side][k]!.pts, seen).stretches), ends, params);
        if (!bare) continue;
        for (const { pen, ids, on } of [...there.values()].sort((a, b) => Number(ofOnePen(b.pen)) - Number(ofOnePen(a.pen)))) {
          const found = lineAlong(path, on, ends, params);
          if (!found) continue;
          const { pattern, widest } = found;
          const alikeDashed = pattern ? putOut || samePattern(curve.pattern, pattern, params) : putOut && curve.path.length <= 2 * usual.dash + usual.gap + tol;
          const isSame = ofOnePen(pen) && alikeDashed;
          if (!evenly(bare.widest, isSame, curve.pattern) || (pattern && !evenly(widest, isSame, pattern))) continue;
          const taken = along.filter((change) => {
            const of = strokesOf.get(change)!;
            return of[side].every((k) => own.has(k)) && of[across].every((k) => ids.has(k));
          });
          if (taken.length === 0) continue;
          const pieces = taken.flatMap(({ was, now, width }) => [was, now].flatMap((pts) => (pts ? [{ pts, width }] : [])));
          for (const change of taken) left.delete(change);
          alike.push(...pieces);
          if (!isSame) {
            pieces.push(...curve.strokes.map((k) => strokes[side][k]!));
            for (const { pts, width } of pieces) out.push({ kind: 'changed', was: pts, now: pts, width: Math.max(width, pen.width), line });
          }
          break;
        }
      }
    }
    for (const change of changes) {
      if (!left.has(change)) continue;
      const { old: was, new: now } = strokesOf.get(change)!;
      const of = lines.new.get(now[0] ?? -1) ?? lines.old.get(was[0] ?? -1);
      out.push(of === undefined ? change : { ...change, line: of });
    }
    return out;
  };

  // Outlines with few dashes to a line.
  /**
   * The changes, with those along an outline that one version draws through and
   * the other with the gaps of dashes in it told as so many lines of it that
   * changed.
   */
  const withOutlines = (found: readonly StrokeChange[]): StrokeChange[] => {
    const strokes = { old: older, new: newer };
    const near = closeTo(strokesOf.keys());
    const stays = [...same.pairs, ...fixed.pairs];
    const mates = { old: new Map(stays), new: new Map(stays.map(([i, j]) => [j, i] as const)) };
    const changesOf = { old: new Map<number, StrokeChange[]>(), new: new Map<number, StrokeChange[]>() };
    for (const [change, of] of strokesOf) {
      for (const side of ['old', 'new'] as const) {
        for (const k of of[side]) changesOf[side].set(k, [...(changesOf[side].get(k) ?? []), change]);
      }
    }
    const left = new Set(found);
    const out: StrokeChange[] = [];
    for (const [side, across] of [['old', 'new'], ['new', 'old']] as const) {
      const lengthOn = (k: number) => lengthAlong(pointsOf(strokes[side][k]!.pts));
      const sum = (list: readonly Interval[]) => list.reduce((all, [from, to]) => all + to - from, 0);
      /** Where along a stroke a change of it is. */
      const placeOn = (change: StrokeChange, k: number): Interval => {
        const [stroke, length] = [strokes[side][k]!, lengthOn(k)];
        const pts = side === 'old' ? change.was : change.now;
        if (stroke.kind !== 'line' || !pts) return [0, length];
        const [x0, y0, x1, y1] = stroke.pts as [number, number, number, number];
        const at = [0, 2].map((n) => Math.min(length, Math.max(0, ((pts[n]! - x0) * (x1 - x0) + (pts[n + 1]! - y0) * (y1 - y0)) / length)));
        return [Math.min(...at), Math.max(...at)];
      };
      /** What a stretch of a stroke draws; a curve is told as a whole. */
      const pieceOf = ({ stroke: k, from, to }: Stretch): readonly number[] => {
        const { kind, pts } = strokes[side][k]!;
        const length = lengthOn(k);
        if (kind !== 'line' || (from === 0 && to === length)) return pts;
        const at = (s: number) => [pts[0]! + ((pts[2]! - pts[0]!) * s) / length, pts[1]! + ((pts[3]! - pts[1]!) * s) / length];
        return [...at(from), ...at(to)];
      };
      /** Which stretches of a piece have lines of a version along them, no further off than shows. */
      const linesAlong = (piece: InkSegment, version: 'old' | 'new', isOne: (id: number, stroke: number) => boolean): Interval[] => {
        const { x0, y0, x1, y1 } = piece;
        const length = Math.hypot(x1 - x0, y1 - y0);
        const on: Interval[] = [];
        for (const id of length > 0 ? ink[version].grid.querySegment(x0, y0, x1, y1, seen) : []) {
          const segment = ink[version].segments[id]!;
          const [dx, dy] = [segment.x1 - segment.x0, segment.y1 - segment.y0];
          if (!isOne(id, segment.stroke) || Math.abs((x1 - x0) * dy - (y1 - y0) * dx) > ALONG * length * Math.hypot(dx, dy)) continue;
          const stretch = stretchNear({ x: x0, y: y0 }, { x: x1, y: y1 }, length, segment, seen, 0, false);
          if (stretch) on.push(stretch);
        }
        return mergeIntervals(on, 0);
      };
      const dashes = new Map<number, boolean>();
      /**
       * Whether a piece the other version draws lies along the lines of this
       * one, all of it: a line that crosses them at a small angle, or begins on
       * them, is no dash of theirs. Nor is one of the lines side by side that a
       * dot is filled in with.
       */
      const isDash = (id: number): boolean => {
        let found = dashes.get(id);
        if (found === undefined) {
          const piece = ink[across].segments[id]!;
          const length = Math.hypot(piece.x1 - piece.x0, piece.y1 - piece.y0);
          found =
            sum(linesAlong(piece, side, (_, stroke) => !mates[side].has(stroke))) >= params.changeOverlap * length &&
            sum(linesAlong(piece, across, (other) => other !== id)) <= BESIDE * length;
          dashes.set(id, found);
        }
        return found;
      };
      /** What the other version draws along each stroke looked at, by the strokes there that draw it. */
      const over = new Map<number, Map<number, Interval[]>>();
      const drawnOn = (k: number): Drawn[] | null => {
        const stroke = strokes[side][k]!;
        const own = changesOf[side].get(k) ?? [];
        if (stroke.dashes || own.some(({ kind, mark }) => kind === 'moved' || mark !== undefined)) return null;
        const length = lengthOn(k);
        if (own.length === 0 && mates[side].has(k)) return [{ from: 0, to: length, hidden: false }];
        // Of the lines there it is the one whose pen draws the most of it.
        const pens = new Map<string, Map<number, Interval[]>>();
        const points = pointsOf(stroke.pts);
        let at = 0;
        for (let n = 1; n < points.length; n++) {
          const [a, b] = [points[n - 1]!, points[n]!];
          const span = Math.hypot(b.x - a.x, b.y - a.y);
          if (span === 0) continue;
          for (const id of ink[across].grid.querySegment(a.x, a.y, b.x, b.y, seen)) {
            const segment = ink[across].segments[id]!;
            if ((mates[across].get(segment.stroke) ?? k) !== k || !isDash(id)) continue;
            const [dx, dy] = [segment.x1 - segment.x0, segment.y1 - segment.y0];
            const wide = Math.hypot(dx, dy);
            if (wide === 0 || Math.abs((b.x - a.x) * dy - (b.y - a.y) * dx) > ALONG * span * wide) continue;
            const stretch = stretchNear(a, b, span, segment, seen, 0, false);
            if (!stretch) continue;
            const key = `${segment.color}|${Math.round(segment.width / params.widthTolerance)}`;
            const pen = pens.get(key) ?? new Map<number, Interval[]>();
            pens.set(key, pen);
            pen.set(segment.stroke, [...(pen.get(segment.stroke) ?? []), [at + stretch[0], at + stretch[1]]]);
          }
          at += span;
        }
        let best: { by: Map<number, Interval[]>; on: Interval[] } = { by: new Map(), on: [] };
        for (const by of pens.values()) {
          const on = mergeIntervals([...by.values()].flat(), 0);
          if (sum(on) > sum(best.on)) best = { by, on };
        }
        over.set(k, best.by);
        // What is not drawn and does not show, since other lines are over it, is no gap.
        const bare = mergeIntervals(own.map((change) => placeOn(change, k)), 0);
        const drawn = mergeIntervals([...subtractIntervals([[0, length]], bare), ...best.on], params.dashEven);
        const gaps = subtractIntervals([[0, length]], drawn).filter(
          ([from, to]) => to - from > (from === 0 || to === length ? seen : 0) && !covered(pieceOf({ stroke: k, from, to }), stroke, side),
        );
        const rest = subtractIntervals([[0, length]], gaps);
        const under = subtractIntervals(rest, mergeIntervals(best.on, params.dashEven)).filter(([from, to]) => best.on.length === 0 || to - from > params.dashEven);
        return [
          ...subtractIntervals(rest, under).map(([from, to]) => ({ from, to, hidden: false })),
          ...under.map(([from, to]) => ({ from, to, hidden: true })),
        ].sort((a, b) => a.from - b.from);
      };
      const turned = Math.sin((params.dashTurn * Math.PI) / 180);
      /** Whether a line of the other version goes another way at a place on a stroke. */
      const crosses = (k: number, at: number): boolean => {
        const points = pointsOf(strokes[side][k]!.pts);
        let [n, left] = [1, at];
        for (; n < points.length - 1 && left > distance(points[n - 1]!, points[n]!); n++) left -= distance(points[n - 1]!, points[n]!);
        const [a, b] = [points[n - 1]!, points[n]!];
        const span = distance(a, b);
        if (span === 0) return false;
        const [ux, uy] = [(b.x - a.x) / span, (b.y - a.y) / span];
        const p = { x: a.x + ux * left, y: a.y + uy * left };
        const reach = params.positionTolerance;
        return ink[across].grid.querySegment(p.x, p.y, p.x, p.y, reach).some((id) => {
          const { x0, y0, x1, y1 } = ink[across].segments[id]!;
          return (
            Math.abs((x1 - x0) * uy - (y1 - y0) * ux) > turned * Math.hypot(x1 - x0, y1 - y0) &&
            pointSegmentDistance(p, { x: x0, y: y0 }, { x: x1, y: y1 }) <= reach
          );
        });
      };
      const from = new Set([...left].flatMap((change) => (change.line === undefined && change.kind !== 'moved' ? (strokesOf.get(change)?.[side] ?? []) : [])));
      const outlines = dashedOutlines(strokes[side], from, { drawnOn, crosses, known: dashedOn[across] }, params, near);

      /** What is said of each stroke by these outlines. */
      const said = new Map<number, Interval[]>();
      for (const { gaps, drawn } of outlines.flatMap(({ lines }) => lines)) {
        for (const { stroke, from, to } of [...gaps, ...drawn]) said.set(stroke, [...(said.get(stroke) ?? []), [from, to]]);
      }
      const taken = new Set<StrokeChange>();
      /** How much of each stroke of the other version lies along these outlines (points). */
      const covering = new Map<number, number>();
      for (const [k, on] of said) {
        const all = mergeIntervals(on, params.dashEven);
        for (const change of changesOf[side].get(k) ?? []) {
          if (!left.has(change) || change.line !== undefined) continue;
          const [start, end] = placeOn(change, k);
          if (!all.some(([from, to]) => Math.min(end, to) - Math.max(start, from) > tol)) continue;
          taken.add(change);
          if (change.kind === 'changed') continue;
          // What else there is to it: a wider opening.
          for (const [from, to] of subtractIntervals([[start, end]], mergeIntervals([...all, ...[...over.get(k)!.values()].flat()], 0))) {
            if (to - from <= seen) continue;
            const pts = pieceOf({ stroke: k, from, to });
            out.push({ kind: change.kind, was: side === 'old' ? pts : null, now: side === 'old' ? null : pts, width: change.width });
          }
          for (const [id, stretches] of over.get(k)!) {
            covering.set(id, (covering.get(id) ?? 0) + sum(mergeIntervals(stretches, 0)));
          }
        }
      }
      // Those that do are the dashes, and no lines of their own.
      for (const [id, length] of covering) {
        const drawn = drawnIn(strokes[across][id]!).reduce((all, pts) => all + lengthAlong(pointsOf(pts)), 0);
        if (length < params.changeOverlap * drawn) continue;
        for (const change of changesOf[across].get(id) ?? []) if (left.has(change) && change.line === undefined && change.kind !== 'moved') taken.add(change);
      }
      const say = (stretches: readonly Stretch[], line: number) => {
        const on = new Map<number, Interval[]>();
        for (const { stroke, from, to } of stretches) on.set(stroke, [...(on.get(stroke) ?? []), [from, to]]);
        for (const [stroke, list] of on) {
          for (const [from, to] of mergeIntervals(list, params.dashEven)) {
            const pts = pieceOf({ stroke, from, to });
            out.push({ kind: 'changed', was: pts, now: pts, width: strokes[side][stroke]!.width, line });
          }
        }
      };
      for (const { lines, between } of outlines) {
        const first = line + 1;
        for (const { gaps, drawn } of lines) {
          const ids = new Set(gaps.map(({ stroke }) => stroke));
          const mine = new Set([...ids].flatMap((k) => changesOf[side].get(k) ?? []).filter((change) => taken.has(change)));
          if (mine.size === 0) continue;
          line++;
          // Those that are told from end to end already stay as they are.
          const whole = new Set<number>();
          for (const change of mine) {
            if (change.kind !== 'changed') continue;
            for (const k of strokesOf.get(change)![side]) whole.add(k);
            if (left.delete(change)) out.push({ ...change, line });
          }
          say([...gaps, ...drawn].filter(({ stroke }) => !whole.has(stroke)), line);
        }
        if (line >= first) say(between, first);
      }
      for (const { was, now, width } of taken) for (const pts of [was, now]) if (pts) alike.push({ pts, width });
      for (const change of taken) left.delete(change);
    }
    return [...out, ...found.filter((change) => left.has(change))];
  };

  return {
    unchanged: same.pairs.length - relayed + kept.length,
    kept,
    changes: strokesOf.size > 0 ? withOutlines(withCurves()) : changes,
    alike,
    pens: { widths: pens.widths, dashes: pens.dashes },
    throughText: through.size,
    gate,
  };
}

// ---- Shared helpers ----

/** Whether a box begins in the neighbourhood of one of the changes. */
function closeTo(changes: Iterable<StrokeChange>): (box: Rect) => boolean {
  const cell = 32;
  const keyOf = (ix: number, iy: number) => (ix + 0x2000000) * 0x4000000 + (iy + 0x2000000);
  const cells = new Set<number>();
  for (const { was, now } of changes) {
    for (const pts of [was, now]) {
      const outline = pts ? outlinePoints(pts) : [];
      for (let n = 1; n < outline.length; n++) {
        const [a, b] = [outline[n - 1]!, outline[n]!];
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / cell) + 1;
        for (let s = 0; s <= steps; s++) {
          const [ix, iy] = [Math.floor((a.x + ((b.x - a.x) * s) / steps) / cell), Math.floor((a.y + ((b.y - a.y) * s) / steps) / cell)];
          for (let x = ix - 1; x <= ix + 1; x++) for (let y = iy - 1; y <= iy + 1; y++) cells.add(keyOf(x, y));
        }
      }
    }
  }
  return ({ x, y }) => cells.has(keyOf(Math.floor(x / cell), Math.floor(y / cell)));
}

const NONE: ReadonlySet<number> = new Set();

/** What is left of strokes, piece by piece, each with the stroke it is of. */
const inPieces = (left: ReadonlyMap<number, readonly (readonly number[])[]>, strokes: readonly StrokeEntity[], marks: ReadonlyMap<number, number>) =>
  [...left].flatMap(([id, pieces]) => pieces.map((pts) => ({ ...strokes[id]!, pts: [...pts], id, mark: marks.get(id) })));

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
  /** How many strokes the item stands for; where some took the place of others, how many there are now… */
  count: number;
  /** …and how many there were. */
  oldCount?: number;
  /** Bounds of the strokes as they were / as they are (new page coordinates). */
  was: Rect | null;
  now: Rect | null;
  /** Those strokes one by one, as they were and as they are. */
  lines: { was: (readonly number[])[]; now: (readonly number[])[] };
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

const cornerToCorner = ({ width, height }: Rect) => Math.hypot(width, height);

/** The one box lies in the other. */
const liesIn = (a: Rect, b: Rect) =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

/** How far apart two boxes are, in the direction they are further apart in; below 0 where they overlap. */
const apart = (a: Rect, b: Rect) =>
  Math.max(a.x - b.x - b.width, b.x - a.x - a.width, a.y - b.y - b.height, b.y - a.y - a.height);

/**
 * What was taken out at a place and what was put in there are one change, not
 * two: a symbol in the place of another, a detail drawn anew, a mark a little
 * further along its wall. Each group is joined with one other first, those most
 * alike before the rest; and what is left over at such a place and about as
 * large belongs to it too: the two faces of a wall are apart, and it is one
 * window that took their place. So does the line a wall ends with now, where a
 * piece of it was cut off. A long line and the small marks along it stay
 * apart: each is found by a frame of its own.
 */
function withReplaced(
  groups: readonly (StrokeGroup & { marks: ReadonlyMap<number, number>; shapes: readonly (readonly number[])[] })[],
  params: StrokeParams,
): StrokeGroup[] {
  const small = ({ width, height }: Rect) => Math.max(width, height) <= params.markSize;
  const added = new Grid<number>(32);
  groups.forEach(({ kind, now }, n) => {
    if (kind === 'added') added.insert(now!, n);
  });
  /** The same lines, or most of what the one group has, a little way off. */
  const sameLines = (a: (typeof groups)[number], b: (typeof groups)[number]) => {
    let shared = 0;
    for (const [mark, count] of a.marks) shared += Math.min(count, b.marks.get(mark) ?? 0);
    if (shared > 0 && shared >= params.replacedShare * Math.min(a.count, b.count)) return true;
    // A beam in line with the next one was a piece of a longer line: it has no mark.
    const [few, many] = a.shapes.length <= b.shapes.length ? [a.shapes, b.shapes] : [b.shapes, a.shapes];
    if (few.length > params.markLines || few.length < params.replacedShare * many.length) return false;
    return few.some((from) =>
      many.some((to) => {
        const by = [to[0]! - from[0]!, to[1]! - from[1]!];
        const isThere = (one: readonly number[]) =>
          many.some((other) => one.length === other.length && one.every((v, k) => Math.abs(v + by[k % 2]! - other[k]!) <= params.visibleTolerance));
        return few.filter(isThere).length >= params.replacedShare * many.length;
      }),
    );
  };
  /** Whether the one is a line across an end of the other, as long as that is wide. */
  const endsWith = (piece: Rect, { count }: StrokeGroup, end: Rect) =>
    count === 1 &&
    ([['x', 'width', 'y', 'height'], ['y', 'height', 'x', 'width']] as const).some(([along, length, across, width]) => {
      const shared = Math.min(piece[across] + piece[width], end[across] + end[width]) - Math.max(piece[across], end[across]);
      const near = Math.min(Math.abs(end[along] - piece[along]), Math.abs(end[along] - piece[along] - piece[length]));
      return end[length] <= params.positionTolerance && near <= params.positionTolerance && shared > 0 && shared >= params.changeOverlap * Math.max(piece[width], end[width]);
    });
  const pairs: { old: number; new: number; growth: number; share: number; inPlace: boolean }[] = [];
  groups.forEach((group, n) => {
    const { kind, was } = group;
    if (kind !== 'removed') return;
    for (const m of added.query(padded(was!, params.markSize))) {
      const other = groups[m]!;
      const [here, there] = [cornerToCorner(was!), cornerToCorner(other.now!)];
      const larger = Math.max(here, there);
      const growth = cornerToCorner(unionRect(was!, other.now!)) / larger;
      const share = Math.min(here, there) / larger;
      const marksOnly = small(was!) && small(other.now!);
      const within = marksOnly && (liesIn(was!, other.now!) || liesIn(other.now!, was!));
      if (share < params.replacedShare && !within && !endsWith(was!, other, other.now!) && !endsWith(other.now!, group, was!)) continue;
      const distance = apart(was!, other.now!);
      const inPlace = distance <= params.groupDistance && (marksOnly || growth <= params.replacedGrowth);
      if (inPlace || (distance <= params.markSize && sameLines(group, other))) pairs.push({ old: n, new: m, growth, share, inPlace });
    }
  });
  // How much more there is of the two together than of the smaller of them.
  const unlike = ({ growth, share }: (typeof pairs)[number]) => growth / share;
  pairs.sort((a, b) => unlike(a) - unlike(b) || a.old - b.old || a.new - b.new);
  const placeOf = new Map<number, { old: number[]; new: number[] }>();
  for (const { old, new: now } of pairs) {
    if (placeOf.has(old) || placeOf.has(now)) continue;
    const place = { old: [old], new: [now] };
    placeOf.set(old, place).set(now, place);
  }
  // Only what fits one of these two: lines side by side would lead on from place to place.
  const rest = pairs.filter(({ old, new: now, growth, inPlace }) => inPlace && growth <= params.replacedGrowth && placeOf.has(old) !== placeOf.has(now));
  for (const { old, new: now } of rest) {
    const [one, side, by] = placeOf.has(old) ? ([now, 'new', old] as const) : ([old, 'old', now] as const);
    if (placeOf.has(one)) continue;
    const place = placeOf.get(by)!;
    place[side].push(one);
    placeOf.set(one, place);
  }
  const out: StrokeGroup[] = [...new Set(placeOf.values())].map((place) => {
    const [was, now] = [place.old.map((n) => groups[n]!), place.new.map((n) => groups[n]!)];
    const all = (list: readonly StrokeGroup[]) => list.reduce((sum, { count }) => sum + count, 0);
    return {
      kind: 'changed',
      count: all(now),
      oldCount: all(was),
      was: was.map((g) => g.was!).reduce(unionRect),
      now: now.map((g) => g.now!).reduce(unionRect),
      lines: { was: was.flatMap(({ lines }) => lines.was), now: now.flatMap(({ lines }) => lines.now) },
    };
  });
  groups.forEach(({ marks: _, shapes: __, ...group }, n) => {
    if (!placeOf.has(n)) out.push(group);
  });
  return out;
}

/**
 * One list item per cluster of neighbouring changes of the same kind:
 * strokes that touch or lie within `groupDistance` of each other, and lines
 * side by side that are no part of a figure, as the treads of a stair or the
 * two faces of a wall are (for moves: that moved by the same amount); and one
 * for what took the place of what (see withReplaced). This is presentation
 * only — which strokes changed was decided above, one by one.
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
  /** How far off a line may be to lie beside this one; 0 for a curve. */
  const reaches = outlines.map((points) => (points.length === 2 ? Math.min(params.besideGap, params.besideShare * distance(points[0]!, points[1]!)) : 0));
  const isParallel = (i: number, j: number): boolean => {
    if (outlines[i]!.length !== 2 || outlines[j]!.length !== 2) return false;
    const [[a, b], [c, d]] = [outlines[i]!, outlines[j]!] as [[Point, Point], [Point, Point]];
    return Math.abs((b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)) <= PARALLEL * distance(a, b) * distance(c, d);
  };
  const isBeside = (i: number, j: number): boolean => {
    const reach = Math.min(reaches[i]!, reaches[j]!);
    if (reach <= near || !isParallel(i, j)) return false;
    const [[a, b], [c, d]] = [outlines[i]!, outlines[j]!] as [[Point, Point], [Point, Point]];
    const [length, other] = [distance(a, b), distance(c, d)];
    const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
    const [from, to] = [c, d].map((p) => (p.x - a.x) * ux + (p.y - a.y) * uy) as [number, number];
    const shared = Math.min(length, Math.max(from, to)) - Math.max(0, Math.min(from, to));
    const off = Math.abs(((c.x + d.x) / 2 - a.x) * uy - ((c.y + d.y) / 2 - a.y) * ux);
    return off <= reach && shared >= params.changeOverlap * Math.min(length, other);
  };

  const join = (i: number, j: number) => {
    const [a, b] = [find(i), find(j)];
    parent[Math.max(a, b)] = Math.min(a, b);
  };
  const beside: [number, number][] = [];
  const grids = new Map<string, Grid<number>>();
  changes.forEach((change, i) => {
    let grid = grids.get(change.kind);
    if (!grid) grids.set(change.kind, (grid = new Grid<number>(32)));
    const bounds = strokeBounds({ pts: shape(change) });
    const shift = shiftOf(change);
    for (const j of grid.query(padded(bounds, Math.max(near, reaches[i]!)))) {
      if (find(i) === find(j)) continue;
      const other = shiftOf(changes[j]!);
      if (shift && other && Math.hypot(shift.x - other.x, shift.y - other.y) > params.positionTolerance) {
        continue;
      }
      if (outlineDistance(outlines[i]!, outlines[j]!, near) <= near) join(i, j);
      else if (isBeside(i, j)) beside.push([i, j]);
    }
    grid.insert(padded(bounds, near), i);
  });
  // A line that meets others going another way is a side of a figure.
  const figures = new Set(changes.flatMap((_, i) => (isParallel(i, find(i)) ? [] : [find(i)])));
  for (const [i, j] of beside.filter((pair) => pair.every((k) => !figures.has(find(k))))) join(i, j);
  // The dashes of one curve are one line, however far apart they are.
  const firstOf = new Map<string, number>();
  changes.forEach(({ kind, line }, i) => {
    if (line === undefined) return;
    const key = `${kind}|${line}`;
    join(firstOf.get(key) ?? i, i);
    if (!firstOf.has(key)) firstOf.set(key, i);
  });

  const members = new Map<number, StrokeChange[]>();
  changes.forEach((change, i) => {
    const root = find(i);
    const list = members.get(root);
    if (list) list.push(change);
    else members.set(root, [change]);
  });

  /** How many lines they are. */
  const countOf = (list: readonly StrokeChange[]) => {
    const lines = new Set(list.flatMap(({ line }) => (line === undefined ? [] : [line])));
    return lines.size + list.filter(({ line }) => line === undefined).length;
  };
  const groups = [...members.values()].map((list) => ({
    kind: list[0]!.kind,
    count: countOf(list),
    was: boundsOfAll(list.flatMap((c) => (c.was ? [c.was] : []))),
    now: boundsOfAll(list.flatMap((c) => (c.now ? [c.now] : []))),
    marks: list.reduce((found, { mark }) => (mark === undefined ? found : found.set(mark, (found.get(mark) ?? 0) + 1)), new Map<number, number>()),
    shapes: list.map(shape),
    lines: { was: list.flatMap(({ was }) => (was ? [was] : [])), now: list.flatMap(({ now }) => (now ? [now] : [])) },
  }));
  const at = (g: StrokeGroup) => (g.now ?? g.was)!;
  return withReplaced(groups, params).sort((a, b) => at(a).y - at(b).y || at(a).x - at(b).x);
}
