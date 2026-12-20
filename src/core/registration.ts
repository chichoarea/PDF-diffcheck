import type { Point, Rect, Similarity } from './geometry';
import type { AlignParams } from './params';
import { Grid } from './planar';
import type { StrokeEntity } from './strokes';

// The alignment found from the text is one scale and a shift for the whole
// sheet. That is what the two pages are shown under. It is not always exact
// enough to tell that a line is the same line: a figure pasted into a document
// gets resized a little differently in each direction from one edition to the
// next, and a quarter of a point is all that lines are allowed. So before the
// comparison the old page is registered on the new one more finely, from the
// ends of the lines themselves.

/** A scale per direction followed by a shift. */
export interface Registration {
  scaleX: number;
  scaleY: number;
  dx: number;
  dy: number;
}

export const uniform = (t: Similarity): Registration => ({
  scaleX: t.scale,
  scaleY: t.scale,
  dx: t.dx,
  dy: t.dy,
});

export const applyRegistration = (r: Registration, p: Point): Point => ({
  x: p.x * r.scaleX + r.dx,
  y: p.y * r.scaleY + r.dy,
});

export const registerRect = (r: Registration, box: Rect): Rect => ({
  x: box.x * r.scaleX + r.dx,
  y: box.y * r.scaleY + r.dy,
  width: box.width * r.scaleX,
  height: box.height * r.scaleY,
});

/** A box on the new page, back on the old one. */
export const unregisterRect = (r: Registration, box: Rect): Rect => ({
  x: (box.x - r.dx) / r.scaleX,
  y: (box.y - r.dy) / r.scaleY,
  width: box.width / r.scaleX,
  height: box.height / r.scaleY,
});

/** The scale to apply to a size that has no direction (text size, line width). */
export const meanScale = (r: Registration) => Math.sqrt(r.scaleX * r.scaleY);

// Bound on the work done, whatever the page holds.
const MAX_POINTS = 20_000;
// Ends closer together than this along a direction say too little about its scale.
const MIN_SPREAD = 20;

const roundTo = (value: number, digits: number) => {
  const f = 10 ** digits;
  const r = Math.round(value * f) / f;
  return r === 0 ? 0 : r;
};

function lineEnds(strokes: readonly StrokeEntity[]): Point[] {
  const out: Point[] = [];
  for (const s of strokes) {
    if (s.kind !== 'line') continue;
    out.push({ x: s.pts[0]!, y: s.pts[1]! }, { x: s.pts[2]!, y: s.pts[3]! });
  }
  if (out.length <= MAX_POINTS) return out;
  const stride = out.length / MAX_POINTS;
  return Array.from({ length: MAX_POINTS }, (_, i) => out[Math.floor(i * stride)]!);
}

/**
 * The old page registered on the new one from the ends of their lines,
 * starting from the alignment the text gave.
 *
 * Each old line end is taken to be the new line end it lands nearest to, if
 * that is close and there is no second one to confuse it with; a scale and a
 * shift per direction are fitted to those pairs by least squares, and this is
 * repeated with a tighter notion of close. The result replaces the start only
 * if it puts more line ends exactly in place than the start did, so pages
 * that already line up, and pages whose lines have nothing to do with each
 * other, keep what they were given.
 */
export function registerStrokes(
  older: readonly StrokeEntity[],
  newer: readonly StrokeEntity[],
  start: Similarity,
  params: AlignParams,
): Registration {
  const given = uniform(start);
  const from = lineEnds(older);
  const to = lineEnds(newer);
  if (from.length < params.registerMinPoints || to.length < params.registerMinPoints) return given;

  const radius = params.registerRadius;
  const grid = new Grid<Point>(radius);
  for (const q of to) grid.insert({ x: q.x, y: q.y, width: 0, height: 0 }, q);

  /** The new end an old end lands on: the only one within reach, or none. */
  const partner = (p: Point, reach: number): Point | null => {
    let found: Point | null = null;
    for (const q of grid.query({ x: p.x - reach, y: p.y - reach, width: 2 * reach, height: 2 * reach })) {
      if (Math.hypot(q.x - p.x, q.y - p.y) > reach) continue;
      if (found && Math.hypot(q.x - found.x, q.y - found.y) > 1e-6) return null;
      found = q;
    }
    return found;
  };
  const inPlace = (r: Registration) => {
    let n = 0;
    for (const p of from) if (partner(applyRegistration(r, p), params.registerExact)) n++;
    return n;
  };

  let current = given;
  for (const reach of [radius, radius / 2, radius / 4]) {
    const pairs: { p: Point; q: Point }[] = [];
    for (const p of from) {
      const q = partner(applyRegistration(current, p), reach);
      if (q) pairs.push({ p, q });
    }
    if (pairs.length < params.registerMinPoints) break;
    // One direction at a time: q = scale · p + shift, by least squares.
    const fit = (at: (point: Point) => number, scale: number): [scale: number, shift: number] => {
      const n = pairs.length;
      let meanP = 0;
      let meanQ = 0;
      for (const { p, q } of pairs) {
        meanP += at(p) / n;
        meanQ += at(q) / n;
      }
      let spread = 0;
      let along = 0;
      for (const { p, q } of pairs) {
        spread += (at(p) - meanP) ** 2;
        along += (at(p) - meanP) * (at(q) - meanQ);
      }
      // Ends all in one place say nothing about the scale: keep it, move only.
      const fitted = Math.sqrt(spread / n) >= MIN_SPREAD ? along / spread : scale;
      return [fitted, meanQ - fitted * meanP];
    };
    const [scaleX, dx] = fit((point) => point.x, current.scaleX);
    const [scaleY, dy] = fit((point) => point.y, current.scaleY);
    current = { scaleX, scaleY, dx, dy };
  }

  const refined: Registration = {
    scaleX: roundTo(current.scaleX, 6),
    scaleY: roundTo(current.scaleY, 6),
    dx: roundTo(current.dx, 4),
    dy: roundTo(current.dy, 4),
  };
  return inPlace(refined) > inPlace(given) ? refined : given;
}
