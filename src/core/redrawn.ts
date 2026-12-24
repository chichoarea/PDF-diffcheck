import type { PathPiece, RawPath, RawText, Subpath } from './engine';
import { widthOf } from './flow/runs';
import type { Point, Rect } from './geometry';
import type { VisibilityParams } from './params';
import { Grid } from './planar';

// Text that lies under a sheet and is drawn again on top of it.
//
// Some programs that print a drawing into a PDF write it twice: first every
// text, so that the file can be searched, then a sheet of paper over all of
// it, then the drawing with its letters as outlines. What is read on the page
// are the outlines; what they say is only in the text below. Such a text is
// as good as seen: it says what can be read in its place.
//
// It is told by two things, neither of which a patch over an old value has:
// the fill covers (nearly) every text painted before it, and (nearly) every
// one of these has its letters drawn over it again, each in its own place.
// Of such a sheet the texts that are drawn again are seen. One that is not
// was covered in the drawing already, and stays hidden.

/** A text that fills painted later cover, and these fills. */
export interface CoveredText<Cover> {
  text: RawText;
  covers: readonly Cover[];
}

export interface Redrawn {
  texts: ReadonlySet<RawText>;
  /** The outlines of their letters. */
  letters: ReadonlySet<Subpath>;
}

const NONE: Redrawn = { texts: new Set(), letters: new Set() };
const GRID_CELL = 32;

interface Shape {
  subpath: Subpath;
  path: RawPath;
  bounds: Rect;
}

function boundsOf(subpath: Subpath): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const piece of subpath) {
    for (let k = 0; k < piece.length; k += 2) {
      x0 = Math.min(x0, piece[k]!);
      x1 = Math.max(x1, piece[k]!);
      y0 = Math.min(y0, piece[k + 1]!);
      y1 = Math.max(y1, piece[k + 1]!);
    }
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** What is drawn in the places of a text's characters in one way. */
interface Way {
  /** The places something is drawn in. */
  drawn: Set<object>;
  letters: Subpath[];
  filled: boolean;
  /** Where in the painting order it begins. */
  first: number;
}

const isWithin = (a: Rect, b: Rect) =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

/** How long a text runs along its baseline, from the box around it. */
export function lengthOf({ bbox, angle, size }: RawText): number {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return Math.abs(cos) >= Math.abs(sin)
    ? (bbox.width - size * Math.abs(sin)) / Math.abs(cos)
    : (bbox.height - size * Math.abs(cos)) / Math.abs(sin);
}

/** Where along a text (0 to 1) each of its characters that shows anything begins and ends. */
export function placesOf({ str, edges }: RawText): [number, number][] {
  const places: [number, number][] = [];
  const whole = widthOf(str);
  let at = 0;
  for (const char of str) {
    const to = at + char.length;
    const reach = (n: number) => edges?.[n] ?? widthOf(str.slice(0, n)) / whole;
    if (char.trim() !== '') places.push([reach(at), reach(to)]);
    at = to;
  }
  return places;
}

/** The outlines that draw a text again over its covers; null if they do not. */
function lettersOver(text: RawText, after: number, shapes: Grid<Shape>, seen: (shape: Shape) => boolean, params: VisibilityParams): Subpath[] | null {
  const { bbox, angle, size } = text;
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const [length, slack] = [lengthOf(text), params.redrawnReach * size];
  const middle: Point = { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 };
  const places = placesOf(text).map(([from, to]) => ({ from: from * length - slack, to: to * length + slack }));
  if (places.length === 0) return null;

  // The letters of a text are all drawn in one way, filled or with one pen. What
  // else is in their places are lines that go through it, a piece at a time.
  const ways = new Map<string, Way>();
  for (const shape of shapes.query(bbox)) {
    if (shape.path.order <= after || !seen(shape)) continue;
    let [from, to, off] = [Infinity, -Infinity, 0];
    const reach = (piece: PathPiece) => {
      for (let k = 0; k < piece.length; k += 2) {
        const [dx, dy] = [piece[k]! - middle.x, piece[k + 1]! - middle.y];
        const along = dx * cos + dy * sin + length / 2;
        from = Math.min(from, along);
        to = Math.max(to, along);
        off = Math.max(off, Math.abs(dy * cos - dx * sin));
      }
    };
    shape.subpath.forEach(reach);
    // It is of the letter whose place it is in the middle of, and no larger than that.
    const beside = (one: { from: number; to: number }) => Math.abs(from + to - one.from - one.to);
    const place = places.reduce((best, one) => (beside(one) < beside(best) ? one : best));
    if (off > size / 2 + slack || from < place.from || to > place.to) continue;
    const { fill, stroke, order } = shape.path;
    const key = fill ? 'fill' : `${stroke!.width} ${stroke!.color}`;
    let way = ways.get(key);
    if (!way) ways.set(key, (way = { drawn: new Set(), letters: [], filled: fill !== null, first: order }));
    way.drawn.add(place);
    way.letters.push(shape.subpath);
    way.first = Math.min(way.first, order);
  }
  const [best] = [...ways.values()].sort((a, b) => b.drawn.size - a.drawn.size || Number(b.filled) - Number(a.filled) || a.first - b.first);
  return best && best.drawn.size >= params.redrawnShare * places.length ? best.letters : null;
}

/**
 * Which of the covered texts can be read all the same.
 *
 * @param uncovered the texts no fill covers, which are seen.
 * @param seen whether a path can be seen where this outline of it is, as far as its clip goes.
 */
export function redrawnTexts<Cover extends { order: number; bounds: Rect }>(
  covered: readonly CoveredText<Cover>[],
  uncovered: readonly RawText[],
  paths: readonly RawPath[],
  seen: (path: RawPath, at: Point) => boolean,
  params: VisibilityParams,
): Redrawn {
  // The fills that cover nearly all that was written before them.
  const under = new Map<Cover, CoveredText<Cover>[]>();
  for (const one of covered) {
    if (one.text.str.trim() === '') continue;
    for (const cover of one.covers) {
      const below = under.get(cover);
      if (below) below.push(one);
      else under.set(cover, [one]);
    }
  }
  const sheets: [Cover, CoveredText<Cover>[]][] = [];
  if (under.size > 0) {
    // Followed in the order of painting: how much was written by then.
    const written = [...covered.map(({ text }) => text), ...uncovered].filter(({ str }) => str.trim() !== '').map(({ order }) => order);
    written.sort((a, b) => a - b);
    let before = 0;
    for (const [cover, below] of [...under].sort(([a], [b]) => a.order - b.order)) {
      while (before < written.length && written[before]! < cover.order) before++;
      if (below.length >= params.sheetShare * before) sheets.push([cover, below]);
    }
  }
  if (sheets.length === 0) return NONE;

  const shapes = new Grid<Shape>(GRID_CELL);
  const first = Math.min(...sheets.map(([cover]) => cover.order));
  for (const path of paths) {
    if (path.order <= first || !path.layerOn) continue;
    if (!((path.fill && path.fill.alpha > 0) || (path.stroke && path.stroke.alpha > 0))) continue;
    for (const subpath of path.subpaths) {
      if (subpath.length === 0) continue;
      const bounds = boundsOf(subpath);
      shapes.insert(bounds, { subpath, path, bounds });
    }
  }
  const isSeen = ({ path, bounds }: Shape) => seen(path, { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });

  const over = new Map<CoveredText<Cover>, Subpath[] | null>();
  const lettersOf = (one: CoveredText<Cover>) => {
    if (!over.has(one)) {
      // A fill within the box of the text is one of these letters: a dense one covers all of its place.
      const covers = one.covers.filter(({ bounds }) => !isWithin(bounds, one.text.bbox));
      const after = Math.max(...covers.map(({ order }) => order));
      over.set(one, covers.length > 0 ? lettersOver(one.text, after, shapes, isSeen, params) : null);
    }
    return over.get(one)!;
  };
  const texts = new Set<RawText>();
  const letters = new Set<Subpath>();
  for (const [, below] of sheets) {
    const again = below.filter(lettersOf);
    if (again.length < params.sheetShare * below.length) continue;
    for (const one of again) {
      texts.add(one.text);
      for (const letter of lettersOf(one)!) letters.add(letter);
    }
  }
  return { texts, letters };
}
