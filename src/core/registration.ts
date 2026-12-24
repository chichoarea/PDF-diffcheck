import { alignTexts, anchorsOf, MIN_BASELINE, sampled, twoOf, type Alignment, type Anchor } from './align';
import type { Point, Rect, Similarity } from './geometry';
import type { TextEntity } from './normalize';
import type { AlignParams } from './params';
import { Grid } from './planar';
import type { StrokeEntity } from './strokes';

// The alignment found from the text is one scale and a shift for the whole
// sheet. That is what the two pages are shown under. It is not always exact
// enough to tell that a line is the same line: a figure pasted into a document
// gets resized a little differently in each direction from one edition to the
// next, and a quarter of a point is all that lines are allowed. So before the
// comparison the old page is registered on the new one more finely, from the
// ends of the lines themselves. Where the two directions are further apart
// than the lines can make good, the labels say so (see eachWay).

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

/** Points of the old page, x and y in turn, on the new one. */
export const registerPoints = (r: Registration, pts: readonly number[]): number[] => pts.map((v, i) => (i % 2 === 0 ? v * r.scaleX + r.dx : v * r.scaleY + r.dy));

/** The scale to apply to a size that has no direction (text size, line width). */
export const meanScale = (r: Registration) => Math.sqrt(r.scaleX * r.scaleY);

/** Old texts expressed in the new page's coordinates; their letters larger by `size`, if that is not the scale. */
export function textsIntoNewFrame(texts: readonly TextEntity[], r: Registration, size = meanScale(r)): TextEntity[] {
  return texts.map((text) => ({ ...text, ...applyRegistration(r, text), bbox: registerRect(r, text.bbox), size: text.size * size }));
}

/** Old strokes expressed in the new page's coordinates; wider by `pen`, if that is not the scale. */
export function strokesIntoNewFrame(strokes: readonly StrokeEntity[], r: Registration, pen = meanScale(r)): StrokeEntity[] {
  return strokes.map((stroke) => ({
    ...stroke,
    pts: registerPoints(r, stroke.pts),
    width: stroke.width * pen,
  }));
}

// Bound on the work done, whatever the page holds: so many ends are asked after.
// They are looked for among all of the other page: of a sample there too, few
// would be the ones asked for.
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
  return out;
}

function someOf(ends: Point[]): Point[] {
  if (ends.length <= MAX_POINTS) return ends;
  const stride = ends.length / MAX_POINTS;
  return Array.from({ length: MAX_POINTS }, (_, i) => ends[Math.floor(i * stride)]!);
}

/** The line ends of a page, to find the one a point lands on: the only one within reach, or none. */
export function landing(ends: readonly Point[], radius: number): (p: Point, reach: number) => Point | null {
  const grid = new Grid<Point>(radius);
  for (const q of ends) grid.insert({ x: q.x, y: q.y, width: 0, height: 0 }, q);
  return (p, reach) => {
    let found: Point | null = null;
    for (const q of grid.query({ x: p.x - reach, y: p.y - reach, width: 2 * reach, height: 2 * reach })) {
      if (Math.hypot(q.x - p.x, q.y - p.y) > reach) continue;
      if (found && Math.hypot(q.x - found.x, q.y - found.y) > 1e-6) return null;
      found = q;
    }
    return found;
  };
}

/**
 * A registration fitted to the ends of the lines: each old one is taken to be
 * the new one it lands nearest to, a scale and a shift per direction are fitted
 * to those pairs by least squares, and again with a tighter notion of close.
 */
export function refined(from: readonly Point[], partner: ReturnType<typeof landing>, start: Registration, params: AlignParams): Registration {
  let current = start;
  for (const reach of [params.registerRadius, params.registerRadius / 2, params.registerRadius / 4]) {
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
  return {
    scaleX: roundTo(current.scaleX, 6),
    scaleY: roundTo(current.scaleY, 6),
    dx: roundTo(current.dx, 4),
    dy: roundTo(current.dy, 4),
  };
}

/**
 * A scale for each direction from the labels, or null where they say no more
 * than what was `found` without them. A drawing pasted into a document anew may
 * come out a hundredth wider and a hundredth lower, which is many points at the
 * edge of a sheet. One scale for both directions then puts the labels in place
 * here and there only, and from so far off the lines do not find their way by
 * themselves where one looks like the next, as in hatching.
 *
 * It is made from two labels at a time, the way the one scale is (see
 * alignTexts). It has to put more labels in place than there were, at least
 * half of them, and more than the few that agree on some scale by chance. Nor
 * may the two directions differ by much: rows set further apart are a stretch
 * as well as far as the labels know, but the letters in them are not.
 */
function eachWay(anchors: readonly Anchor[], found: Registration, params: AlignParams): Registration | null {
  if (anchors.length < params.minPartAnchors) return null;
  const agreeing = (r: Registration) => {
    let n = 0;
    for (const { p, q } of anchors) {
      const at = applyRegistration(r, p);
      if (Math.hypot(at.x - q.x, at.y - q.y) <= params.inlierTolerance) n++;
    }
    return n;
  };
  let best: Registration | null = null;
  let most = Math.max(agreeing(found), params.minPartAnchors - 1, Math.ceil(anchors.length * params.minInlierShare) - 1);
  for (const [a, b] of twoOf(anchors, (dx, dy) => Math.min(Math.abs(dx), Math.abs(dy)) >= MIN_BASELINE)) {
    const scaleX = (b.q.x - a.q.x) / (b.p.x - a.p.x);
    const scaleY = (b.q.y - a.q.y) / (b.p.y - a.p.y);
    if (!(scaleX > 0 && scaleY > 0) || Math.abs(scaleX - scaleY) > params.registerStretch * Math.min(scaleX, scaleY)) continue;
    const r = { scaleX, scaleY, dx: a.q.x - a.p.x * scaleX, dy: a.q.y - a.p.y * scaleY };
    const n = agreeing(r);
    if (n > most) [best, most] = [r, n];
  }
  return best;
}

/**
 * The old page registered on the new one from the ends of their lines,
 * starting from the alignment the text gave, and then from the scale per
 * direction that the labels (`anchors`) speak for, if they speak for one.
 *
 * Each old line end is taken to be the new line end it lands nearest to, if
 * that is close and there is no second one to confuse it with; a scale and a
 * shift per direction are fitted to those pairs by least squares, and this is
 * repeated with a tighter notion of close. The result replaces what the text
 * gave only if it puts more line ends in place than that did, or as many and
 * more of them to the last digit: pages that already line up, and pages whose lines
 * have nothing to do with each other, keep what they were given. So do pages
 * where at least half the ends are to the last digit where they were: that
 * sheet has not moved, and drawn a hair off its picture would fall on other
 * pixels and differ all over.
 */
export function registerStrokes(
  older: readonly StrokeEntity[],
  newer: readonly StrokeEntity[],
  start: Similarity,
  params: AlignParams,
  anchors: readonly Anchor[] = [],
): Registration {
  const given = uniform(start);
  const from = someOf(lineEnds(older));
  const to = lineEnds(newer);
  if (from.length < params.registerMinPoints || to.length < params.registerMinPoints) return given;

  const radius = params.registerRadius;
  const partner = landing(to, radius);
  const inPlace = (r: Registration, reach = params.registerExact) => {
    let n = 0;
    for (const p of from) if (partner(applyRegistration(r, p), reach)) n++;
    return n;
  };
  if (2 * inPlace(given, params.registerSame) >= from.length) return given;

  let best = given;
  let most = inPlace(given);
  let same = inPlace(given, params.registerSame);
  const startFrom = (first: Registration) => {
    const r = refined(from, partner, first, params);
    const n = inPlace(r);
    if (n < most) return;
    const exactly = inPlace(r, params.registerSame);
    if (n > most || exactly > same) [best, most, same] = [r, n, exactly];
  };
  startFrom(given);
  const stretched = eachWay(sampled(anchors), best, params);
  if (stretched) startFrom(stretched);
  return best;
}

/** What a sheet, or a part of it, can be laid on another by. */
export interface Marks {
  texts: readonly TextEntity[];
  strokes: readonly StrokeEntity[];
}

/**
 * How the old sheet lies on the new one: from the text for all of it, then
 * finely from the lines.
 *
 * The text of a table says where its rows are, and they go down with a row
 * put in above them, as does the table below; on a sheet with a long list
 * they are more than all the rest, and the sheet would seem to have gone down
 * with them. So where both sheets have tables, what is `beside` them (null:
 * there are none) is asked as well, and the lines there decide between the
 * two answers: under the right one they fit, under a wrong one hardly any
 * does. Where none is there, it is all the text that counts.
 */
export function registerSheets(
  older: Marks,
  newer: Marks,
  beside: { old: Marks; new: Marks } | null,
  params: AlignParams,
): { alignment: Alignment; registration: Registration } {
  const lying = (alignment: Alignment, by: { old: Marks; new: Marks }) => ({
    alignment,
    registration: registerStrokes(older.strokes, newer.strokes, alignment.transform, params, anchorsOf(by.old.texts, by.new.texts)),
  });
  const whole = lying(alignTexts(older.texts, newer.texts, params), { old: older, new: newer });
  if (!beside) return whole;
  const alignment = alignTexts(beside.old.texts, beside.new.texts, params);
  const [a, b] = [alignment.transform, whole.alignment.transform];
  if (a.scale === b.scale && a.dx === b.dx && a.dy === b.dy) return whole;
  const rest = lying(alignment, beside);
  const from = someOf(lineEnds(beside.old.strokes));
  const partner = landing(lineEnds(beside.new.strokes), params.registerRadius);
  const fitting = (r: Registration) => from.filter((p) => partner(applyRegistration(r, p), params.registerExact)).length;
  return fitting(rest.registration) > fitting(whole.registration) ? rest : whole;
}
