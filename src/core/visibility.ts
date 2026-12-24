import type { PageContent, PathPiece, RawPath, RawText, Subpath } from './engine';
import type { Point, Rect } from './geometry';
import { letteredTexts, type Lettered, type Saying } from './lettering';
import type { VisibilityParams } from './params';
import {
  Grid,
  flattenCubic,
  insideIntervals,
  intersectIntervals,
  pointInPolygons,
  subtractIntervals,
  type Interval,
  type Polygon,
} from './planar';
import { lengthOf, redrawnTexts, type CoveredText } from './redrawn';

// Pipeline step 3: what can really be seen. The engine reports how each
// object was painted; here that is judged:
//
//   - text in an invisible rendering mode            → not there
//   - anything on a layer that is switched off       → not there
//   - anything outside its clip region               → cut away
//   - anything under an opaque fill painted later    → cut away (white masks)
//
// A fill that what is under it shows through hides nothing. Text under a
// sheet that is drawn again on top of it, letter by letter, can be read and is
// kept (see redrawn.ts); its letters are then neither lines of the drawing nor
// masks. Text that is not painted, or only noted, says what the letters drawn
// in its place are: where that is asked for it is read like that (see
// lettering.ts).
//
// A thin filled rectangle is a line drawn another way (office software draws
// table rules like that), and is passed on as one.
//
// Lines are cut exactly: only the hidden part goes. Text and curves are kept
// or dropped whole.

export interface VisibleStroke {
  kind: 'line' | 'curve';
  /** Line: x0, y0, x1, y1. Curve: the four Bézier points. */
  pts: number[];
  width: number;
  color: string;
}

export interface VisibleContent {
  texts: RawText[];
  strokes: VisibleStroke[];
  /** How many objects were there but cannot be seen at all. */
  hidden: { texts: number; strokes: number };
  /** Of the texts, those whose letters are drawn as lines or shapes; their letters are not among the strokes. */
  lettered: readonly Lettered[];
}

interface Outline {
  polygons: Polygon[];
  evenOdd: boolean;
  bounds: Rect;
}

interface Mask extends Outline {
  order: number;
  /** It hides nothing that was painted before this. */
  from: number;
  clip: number;
  subpaths: readonly Subpath[];
}

const GRID_CELL = 64;

/** The place this far along a text (0 to 1), in the middle of its height. */
function placeAlong(text: RawText, share: number): Point {
  const { bbox, angle } = text;
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const off = (share - 0.5) * lengthOf(text);
  return { x: bbox.x + bbox.width / 2 + off * cos, y: bbox.y + bbox.height / 2 + off * sin };
}

function outlineOf(subpaths: readonly Subpath[], evenOdd: boolean, flatness: number): Outline {
  const polygons: Point[][] = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const subpath of subpaths) {
    const polygon: Point[] = [];
    for (const piece of subpath) {
      const points =
        piece.length === 8
          ? flattenCubic(piece, flatness)
          : [
              { x: piece[0]!, y: piece[1]! },
              { x: piece[2]!, y: piece[3]! },
            ];
      // Each piece starts where the last one ended: skip the repeated point.
      for (let i = polygon.length === 0 ? 0 : 1; i < points.length; i++) polygon.push(points[i]!);
    }
    if (polygon.length < 3) continue;
    for (const p of polygon) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    polygons.push(polygon);
  }
  const bounds =
    polygons.length === 0
      ? { x: 0, y: 0, width: -1, height: -1 }
      : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  return { polygons, evenOdd, bounds };
}

const boundsOfLine = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

const overlap = (a: Rect, b: Rect) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

const pointAt = (piece: PathPiece, t: number): Point => {
  if (piece.length === 4) {
    return {
      x: piece[0]! + (piece[2]! - piece[0]!) * t,
      y: piece[1]! + (piece[3]! - piece[1]!) * t,
    };
  }
  const s = 1 - t;
  const w = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
  return {
    x: w[0]! * piece[0]! + w[1]! * piece[2]! + w[2]! * piece[4]! + w[3]! * piece[6]!,
    y: w[0]! * piece[1]! + w[1]! * piece[3]! + w[2]! * piece[5]! + w[3]! * piece[7]!,
  };
};

/**
 * The lines a dash pattern really draws along a subpath. The pattern runs on
 * around corners. Curves are passed through whole: they advance the pattern
 * by their length but are not cut into dashes.
 */
function applyDash(
  subpath: Subpath,
  dash: readonly number[],
  phase: number,
  flatness: number,
): PathPiece[] {
  // An odd number of entries repeats as on/off swapped (PDF 8.4.3.6).
  const pattern = dash.length % 2 === 1 ? [...dash, ...dash] : [...dash];
  const period = pattern.reduce((sum, v) => sum + v, 0);
  if (!(period > 0) || pattern.some((v) => v < 0)) return [...subpath];

  let index = 0;
  let left = pattern[0]!; // what is left of the current dash or gap
  let skip = ((phase % period) + period) % period;
  while (skip > 0) {
    const step = Math.min(skip, left);
    skip -= step;
    left -= step;
    if (left === 0) {
      index = (index + 1) % pattern.length;
      left = pattern[index]!;
    }
  }

  const out: PathPiece[] = [];
  const advance = (length: number, emit: ((from: number, to: number) => void) | null) => {
    let at = 0;
    while (length - at > 1e-9) {
      const step = Math.min(left, length - at);
      if (index % 2 === 0 && step > 0) emit?.(at, at + step);
      at += step;
      left -= step;
      if (left <= 1e-9) {
        index = (index + 1) % pattern.length;
        left = pattern[index]!;
      }
    }
  };

  for (const piece of subpath) {
    if (piece.length === 8) {
      const points = flattenCubic(piece, flatness);
      let length = 0;
      for (let i = 1; i < points.length; i++) {
        length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
      }
      out.push(piece);
      advance(length, null);
      continue;
    }
    const [x0, y0, x1, y1] = piece as unknown as [number, number, number, number];
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length === 0) continue;
    const ux = (x1 - x0) / length;
    const uy = (y1 - y0) / length;
    advance(length, (from, to) => {
      // A dash that ends at a corner and goes on after it stays two lines here;
      // that is also how separately drawn dashes would meet a corner.
      out.push([x0 + ux * from, y0 + uy * from, x0 + ux * to, y0 + uy * to]);
    });
  }
  return out;
}

/**
 * The line a filled outline stands for, if it is a rectangle no thicker than
 * `maxWidth`: from the middle of one short side to the middle of the other.
 */
function ruleOf(
  subpath: Subpath,
  maxWidth: number,
): { piece: [number, number, number, number]; width: number } | null {
  if (subpath.length < 3 || subpath.length > 5) return null;
  const corners: Point[] = [];
  const add = (x: number, y: number) => {
    const last = corners[corners.length - 1];
    if (!last || Math.hypot(last.x - x, last.y - y) > 1e-6) corners.push({ x, y });
  };
  for (const piece of subpath) {
    if (piece.length !== 4) return null;
    add(piece[0]!, piece[1]!);
    add(piece[2]!, piece[3]!);
  }
  // A closed outline ends where it began.
  const first = corners[0]!;
  const last = corners[corners.length - 1]!;
  if (corners.length > 1 && Math.hypot(first.x - last.x, first.y - last.y) <= 1e-6) corners.pop();
  if (corners.length !== 4) return null;

  const [a, b, c, d] = corners as [Point, Point, Point, Point];
  const side = Math.hypot(b.x - a.x, b.y - a.y);
  const next = Math.hypot(c.x - b.x, c.y - b.y);
  if (side === 0 || next === 0) return null;
  // A rectangle: opposite corners share a centre, and the diagonals are equal.
  const slack = 1e-3 * Math.max(side, next) + 1e-6;
  if (Math.hypot(a.x + c.x - b.x - d.x, a.y + c.y - b.y - d.y) > slack) return null;
  if (Math.abs(Math.hypot(c.x - a.x, c.y - a.y) - Math.hypot(d.x - b.x, d.y - b.y)) > slack) return null;
  if (Math.min(side, next) > maxWidth) return null;

  // Along the longer sides; a square is read along its first side.
  const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const [from, to] = side >= next ? [mid(d, a), mid(b, c)] : [mid(a, b), mid(c, d)];
  return { piece: [from.x, from.y, to.x, to.y], width: Math.min(side, next) };
}

/**
 * @param lettering reads text whose letters are drawn by what the file says of
 *   it; without it there is none of it, but the lines.
 */
export function resolveVisibility(
  content: PageContent,
  params: VisibilityParams,
  lettering?: { unread: ReadonlySet<Saying>; isPicture: boolean },
): VisibleContent {
  // ---- Clip regions, built on first use ----
  const clipOutlines = new Map<number, Outline>();
  const clipOutline = (index: number): Outline => {
    let outline = clipOutlines.get(index);
    if (!outline) {
      const clip = content.clips[index]!;
      outline = outlineOf(clip.subpaths, clip.evenOdd, params.flatness);
      clipOutlines.set(index, outline);
    }
    return outline;
  };
  const pointInClip = (p: Point, clip: number): boolean => {
    for (let i = clip; i >= 0; i = content.clips[i]!.parent) {
      const outline = clipOutline(i);
      if (!pointInPolygons(p, outline.polygons, outline.evenOdd)) return false;
    }
    return true;
  };
  const lineInClip = (a: Point, b: Point, clip: number, start: Interval[]): Interval[] => {
    let kept = start;
    for (let i = clip; i >= 0 && kept.length > 0; i = content.clips[i]!.parent) {
      const outline = clipOutline(i);
      kept = intersectIntervals(kept, insideIntervals(a, b, outline.polygons, outline.evenOdd));
    }
    return kept;
  };

  // ---- Masks: opaque fills, which hide whatever was painted before them ----
  const masks = new Grid<Mask>(GRID_CELL);
  let maskCount = 0;
  for (const path of content.paths) {
    const { fill } = path;
    if (!fill || fill.color === null || fill.alpha < params.opaqueAlpha || !path.layerOn) continue;
    // A rule is a line, and a line hides nothing.
    const areas = path.stroke
      ? path.subpaths
      : path.subpaths.filter((subpath) => !ruleOf(subpath, params.maxRuleWidth));
    const outline = outlineOf(areas, fill.evenOdd, params.flatness);
    if (outline.polygons.length === 0) continue;
    masks.insert(outline.bounds, { ...outline, order: path.order, from: fill.hidesFrom ?? 0, clip: path.clip, subpaths: path.subpaths });
    maskCount++;
  }
  const masksOver = (bounds: Rect, order: number): Mask[] =>
    maskCount === 0
      ? []
      : masks.query(bounds).filter((mask) => mask.order > order && mask.from <= order && overlap(mask.bounds, bounds));
  const maskCovers = (mask: Mask, p: Point) =>
    pointInPolygons(p, mask.polygons, mask.evenOdd) && pointInClip(p, mask.clip);

  const hidden = { texts: 0, strokes: 0 };

  // ---- Text: kept or dropped whole ----
  const covered: CoveredText<Mask>[] = [];
  const uncovered: RawText[] = [];
  for (const text of content.texts) {
    const { bbox } = text;
    const centre = { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 };
    const within = text.clips
      ? text.clips.some(({ from, to, clip }) => pointInClip(placeAlong(text, (from + to) / 2), clip))
      : pointInClip(centre, text.clip);
    if (text.invisible || !text.layerOn || !within) continue;
    // Hidden only if one mask covers all of it: the middle and, a little
    // way in, the four corners.
    const ix = bbox.width * 0.1;
    const iy = bbox.height * 0.1;
    const probes = [
      centre,
      { x: bbox.x + ix, y: bbox.y + iy },
      { x: bbox.x + bbox.width - ix, y: bbox.y + iy },
      { x: bbox.x + ix, y: bbox.y + bbox.height - iy },
      { x: bbox.x + bbox.width - ix, y: bbox.y + bbox.height - iy },
    ];
    const covers = masksOver(bbox, text.order).filter((mask) => probes.every((p) => maskCovers(mask, p)));
    if (covers.length > 0) covered.push({ text, covers });
    else uncovered.push(text);
  }
  const redrawn = redrawnTexts(covered, uncovered, content.paths, (path, at) => pointInClip(at, path.clip), params);
  const isInSight = (path: RawPath, at: Point) =>
    pointInClip(at, path.clip) && !masksOver({ ...at, width: 0, height: 0 }, path.order).some((mask) => maskCovers(mask, at));
  const lettered = lettering ? letteredTexts(content, lettering, isInSight, params) : [];
  const letters = new Set([...redrawn.letters, ...lettered.flatMap((one) => one.letters)]);
  const shown = new Map<Saying, RawText>([...uncovered, ...redrawn.texts].map((text) => [text, text]));
  for (const { saying, text } of lettered) shown.set(saying, text);
  const texts = content.texts.flatMap((text) => shown.get(text) ?? []);
  hidden.texts = content.texts.length - texts.length;
  for (const { saying, text } of lettered) if (text.whole) texts.push(shown.get(saying)!);

  // ---- Strokes ----
  // The letters of a text that is read are no masks: text hides no line either.
  const isLetters = ({ subpaths }: Mask) => letters.size > 0 && subpaths.every((subpath) => letters.has(subpath));
  const strokeMasksOver = (bounds: Rect, order: number) => masksOver(bounds, order).filter((mask) => !isLetters(mask));
  const strokes: VisibleStroke[] = [];
  const strokePiece = (path: RawPath, piece: PathPiece, width: number, color: string): boolean => {
    if (piece.length === 8) {
      const samples = [0, 0.25, 0.5, 0.75, 1].map((t) => pointAt(piece, t));
      const xs = samples.map((p) => p.x);
      const ys = samples.map((p) => p.y);
      const bounds = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
      const over = strokeMasksOver(bounds, path.order);
      const seen = samples.some(
        (p) => pointInClip(p, path.clip) && !over.some((mask) => maskCovers(mask, p)),
      );
      if (seen) strokes.push({ kind: 'curve', pts: [...piece], width, color });
      return seen;
    }

    const a = { x: piece[0]!, y: piece[1]! };
    const b = { x: piece[2]!, y: piece[3]! };
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) return false;
    let kept = lineInClip(a, b, path.clip, [[0, 1]]);
    for (const mask of kept.length > 0 ? strokeMasksOver(boundsOfLine(a, b), path.order) : []) {
      const covered = lineInClip(a, b, mask.clip, insideIntervals(a, b, mask.polygons, mask.evenOdd));
      kept = subtractIntervals(kept, covered);
      if (kept.length === 0) break;
    }
    let seen = false;
    for (const [from, to] of kept) {
      if ((to - from) * length < params.minLength) continue;
      seen = true;
      const whole = from === 0 && to === 1;
      strokes.push({
        kind: 'line',
        pts: whole
          ? [...piece]
          : [
              a.x + (b.x - a.x) * from,
              a.y + (b.y - a.y) * from,
              a.x + (b.x - a.x) * to,
              a.y + (b.y - a.y) * to,
            ],
        width,
        color,
      });
    }
    return seen;
  };

  for (const path of content.paths) {
    const { stroke } = path;
    if (!stroke) continue;
    const drawn = path.layerOn && stroke.alpha > 0;
    for (const subpath of path.subpaths) {
      if (letters.has(subpath)) continue;
      if (!drawn) {
        hidden.strokes += subpath.length;
        continue;
      }
      const pieces =
        stroke.dash.length > 0
          ? applyDash(subpath, stroke.dash, stroke.dashPhase, params.flatness)
          : subpath;
      for (const piece of pieces) {
        if (!strokePiece(path, piece, stroke.width, stroke.color)) hidden.strokes++;
      }
    }
  }

  // ---- Rules drawn as thin filled rectangles ----
  for (const path of content.paths) {
    const { fill } = path;
    if (!fill || path.stroke || fill.color === null || fill.alpha <= 0) continue;
    for (const subpath of path.subpaths) {
      const rule = letters.has(subpath) ? null : ruleOf(subpath, params.maxRuleWidth);
      if (!rule) continue;
      if (!path.layerOn || !strokePiece(path, rule.piece, rule.width, fill.color)) hidden.strokes++;
    }
  }

  return { texts, strokes, hidden, lettered };
}
