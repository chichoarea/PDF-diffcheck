import { sameColour } from './colour';
import type { StrokeParams } from './params';
import { Grid } from './planar';
import type { StrokeEntity } from './strokes';

// How a sheet was put out, as far as the comparison of its lines goes. The
// same drawing printed again with other settings has all its lines wider, or
// dashed otherwise: thousands of lines "changed", and none of them says
// anything of the drawing. That is found here from the lines that are where
// they were, so that it can be told once and left out of the list.

/** A dash pattern: the longest dash of it, and the gap (points). */
export interface DashPattern {
  dash: number;
  gap: number;
}

/** What is drawn otherwise all over a sheet. */
export interface Pens {
  /** The lines are of other widths, or all those of a pen are. */
  widths: boolean;
  /** So many of them that a line where another one was is of no other width for it, whatever its own is. */
  whole: boolean;
  /** The dashed lines have other dashes. */
  dashes: boolean;
  /** Whether lines this wide in the old version, dashed or not, are this wide in the new one: where `widths`, else never. */
  usual(older: number, newer: number, dashed: boolean): boolean;
  /** How a line with these dashes in one version is dashed in the `side` one, as far as the sheet tells. */
  dashIn(side: 'old' | 'new', pattern: DashPattern): DashPattern;
}

const patterns = new WeakMap<StrokeEntity, DashPattern>();

/** How a line is dashed: the longest dash that is not the first or the last, and the gap; null if it is drawn through. */
export function patternOf(stroke: StrokeEntity): DashPattern | null {
  const { dashes, pts } = stroke;
  if (!dashes) return null;
  let pattern = patterns.get(stroke);
  if (!pattern) {
    const length = Math.hypot(pts[2]! - pts[0]!, pts[3]! - pts[1]!);
    let dash = 0;
    const gaps: number[] = [];
    for (let k = 0; k < dashes.length; k += 2) {
      if (k > 0) gaps.push((dashes[k]! - dashes[k - 1]!) * length);
      if (k > 0 && k + 2 < dashes.length) dash = Math.max(dash, (dashes[k + 1]! - dashes[k]!) * length);
    }
    pattern = { dash, gap: gaps.sort((a, b) => a - b)[gaps.length >> 1]! };
    patterns.set(stroke, pattern);
  }
  return pattern;
}

/** Dashed the same way: as far as the dots of a printer let it be told. */
export function samePattern(a: DashPattern, b: DashPattern, params: StrokeParams): boolean {
  const near = (p: number, q: number) => Math.abs(p - q) <= Math.max(params.dashEven, 0.1 * Math.max(p, q));
  return near(a.dash, b.dash) && near(a.gap, b.gap);
}

/** What is as wide as another line in one version may be one of so many widths in the other; rarer ones are none of them. */
const RARE = 0.01;
/** All the lines of a pen: but for a few that were drawn anew. */
const ALL = 0.9;

/**
 * How the lines of two versions were put out. `known` are lines that are one
 * another though they are not where they were, and are in neither list: the
 * rules of a table that is set anew.
 */
export function pensOf(
  older: readonly StrokeEntity[],
  newer: readonly StrokeEntity[],
  params: StrokeParams,
  known: readonly (readonly [StrokeEntity, StrokeEntity])[] = [],
): Pens {
  const tol = params.positionTolerance;

  // ---- Widths: from the strokes that have one other in their place, and are its only one ----
  const starts = new Grid<number>(1);
  newer.forEach(({ pts }, j) => starts.insert({ x: pts[0]!, y: pts[1]!, width: 0, height: 0 }, j));
  const partners = older.map((a) => {
    let partner = -1;
    for (const j of starts.query({ x: a.pts[0]! - tol, y: a.pts[1]! - tol, width: 2 * tol, height: 2 * tol })) {
      const b = newer[j]!;
      if (b.kind !== a.kind || !b.dashes !== !a.dashes || !sameColour(a.color, b.color, params.colorTolerance)) continue;
      if (a.pts.some((v, k) => Math.abs(v - b.pts[k]!) > tol)) continue;
      if (partner >= 0) return -1;
      partner = j;
    }
    return partner;
  });
  const claims = new Map<number, number>();
  for (const j of partners) if (j >= 0) claims.set(j, (claims.get(j) ?? 0) + 1);
  const asWide = (a: number, b: number) => Math.abs(a - b) <= params.widthTolerance;
  /** Width by width: how many of the lines were this wide, and are that wide now. */
  const became = new Map<string, { was: number; now: number; n: number }>();
  let pairs = 0;
  let restyled = 0;
  const count = ({ width: was }: StrokeEntity, { width: now }: StrokeEntity) => {
    pairs++;
    if (!asWide(was, now)) restyled++;
    const key = `${was}|${now}`;
    const one = became.get(key) ?? { was, now, n: 0 };
    one.n++;
    became.set(key, one);
  };
  partners.forEach((j, i) => {
    if (j >= 0 && claims.get(j) === 1) count(older[i]!, newer[j]!);
  });
  for (const [a, b] of known) if (!a.dashes === !b.dashes) count(a, b);
  const whole = restyled >= params.penLines && restyled >= params.penShare * pairs;
  const shares = new Map<string, { n: number; of: number }>();
  /** Of the lines about this wide, how many there are, and how many became about that wide. */
  const shareOf = (was: number, now: number) => {
    const key = `${was}|${now}`;
    let share = shares.get(key);
    if (!share) {
      share = { n: 0, of: 0 };
      for (const one of became.values()) {
        if (!asWide(one.was, was)) continue;
        share.of += one.n;
        if (asWide(one.now, now)) share.n += one.n;
      }
      shares.set(key, share);
    }
    return share;
  };
  /** Whether all lines of a pen came out a dot wider or narrower. */
  const isDot = (was: number, now: number, least: number) => {
    const { n, of } = shareOf(was, now);
    return Math.abs(was - now) <= params.penDot && n >= least && n >= ALL * of;
  };
  const dots = !whole && [...became.values()].some(({ was, now }) => !asWide(was, now) && isDot(was, now, params.penLines));
  // The dashed lines are few: one that is where it was from end to end tells its pen.
  const dashedBecame = new Map<string, readonly [was: number, now: number]>();
  const usual = (was: number, now: number, dashed: boolean) => {
    if (!whole && !dots) return false;
    if (dashed && (whole || Math.abs(was - now) <= params.penDot)) {
      for (const [a, b] of dashedBecame.values()) if (asWide(a, was) && asWide(b, now)) return true;
    }
    if (!whole) return isDot(was, now, 1);
    const { n, of } = shareOf(was, now);
    return n > 0 && n >= RARE * of;
  };

  // ---- Dashes: from the dashed lines that lie along one another from end to end ----
  const told: { old: DashPattern; new: DashPattern }[] = [];
  const bodies = new Grid<number>(32);
  newer.forEach(({ dashes, pts }, j) => {
    if (dashes) bodies.insertSegment(pts[0]!, pts[1]!, pts[2]!, pts[3]!, tol, j);
  });
  let redashed = 0;
  const tell = (a: StrokeEntity, was: DashPattern, { width }: StrokeEntity, now: DashPattern) => {
    told.push({ old: was, new: now });
    dashedBecame.set(`${a.width}|${width}`, [a.width, width]);
    if (!samePattern(was, now, params)) redashed++;
  };
  for (const a of older) {
    const was = patternOf(a);
    if (!was) continue;
    const near = new Set(bodies.querySegment(a.pts[0]!, a.pts[1]!, a.pts[2]!, a.pts[3]!, tol));
    const there = [...near].flatMap((j) => {
      const b = newer[j]!;
      const now = patternOf(b)!;
      return sameColour(a.color, b.color, params.colorTolerance) && sameExtent(a, b, Math.max(was.gap, now.gap) + tol, tol) ? [b] : [];
    });
    if (there.length === 1) tell(a, was, there[0]!, patternOf(there[0]!)!);
  }
  for (const [a, b] of known) {
    const [was, now] = [patternOf(a), patternOf(b)];
    if (was && now) tell(a, was, b, now);
  }
  const dashes = redashed >= (whole ? 1 : params.penDashed) && redashed >= params.penShare * told.length;
  const dashIn = (side: 'old' | 'new', pattern: DashPattern): DashPattern => {
    const from = side === 'new' ? 'old' : 'new';
    const known = told.filter((one) => samePattern(one[from], pattern, params));
    return known.reduce((most, one) => (one[side].dash > most.dash ? one[side] : most), known.length > 0 ? known[0]![side] : pattern);
  };
  return { widths: whole || dots, whole, dashes, usual, dashIn };
}

/** Whether two lines lie along each other, no further apart than `across`, and end no further apart than `along`. */
function sameExtent(a: StrokeEntity, b: StrokeEntity, along: number, across: number): boolean {
  const [x0, y0, x1, y1] = a.pts as [number, number, number, number];
  const length = Math.hypot(x1 - x0, y1 - y0);
  const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
  const at = (k: 0 | 2): readonly [number, number] => {
    const [dx, dy] = [b.pts[k]! - x0, b.pts[k + 1]! - y0];
    return [dx * ux + dy * uy, Math.abs(dx * uy - dy * ux)];
  };
  const [[from, off], [to, away]] = [at(0), at(2)];
  if (off > across || away > across) return false;
  return Math.abs(Math.min(from, to)) <= along && Math.abs(Math.max(from, to) - length) <= along;
}
