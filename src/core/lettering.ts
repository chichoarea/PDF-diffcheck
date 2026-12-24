import { sameColour } from './colour';
import type { NotedText, PageContent, PathPiece, RawPath, RawText, Subpath } from './engine';
import { intersectionArea, type Point, type Rect, type Similarity } from './geometry';
import { normalizeString } from './normalize';
import type { StrokeParams, VisibilityParams } from './params';
import { pensOf } from './pens';
import { Grid } from './planar';
import { lengthOf, placesOf } from './redrawn';
import { registerPoints, registerRect, uniform, type Registration } from './registration';
import type { StrokeEntity } from './strokes';

// Text that is drawn as lines or shapes, and what the file says it is.
//
// Many drawings have no text one could compare: their letters are drawn. Two
// kinds of programs say beside them what is written there. AutoCAD notes it
// in annotations nobody sees, one to each text in one of its line fonts;
// MicroStation, KiCad and others write it once more as text that is not
// painted. Where such a text and what is drawn in its place belong together,
// it is read as if it were painted, and its letters are no lines.
//
// What a file says is not always what can be seen. AutoCAD leaves the stacked
// fractions out of its notes; one of two versions may have been put out
// without any. So nothing is read that the drawn letters contradict (see
// `mistaken`): there they stay the lines they are, and are compared as those.

/** Of a page, what says how a text on it reads. */
export type Saying = RawText | NotedText;

export interface Lettered {
  saying: Saying;
  /** As it is read: its box is that around its letters. */
  text: RawText;
  letters: readonly Subpath[];
  /** Width of the pen it is drawn with, so that its letters would be compared as lines; null: they are fills, which only the pictures show. */
  pen: Pen | null;
}

interface Pen {
  width: number;
  color: string;
}

interface Shape {
  subpath: Subpath;
  path: RawPath;
  bounds: Rect;
}

const GRID_CELL = 32;
/** AutoCAD gives the boxes of its notes in whole points. */
const ROUNDED = 1;
/** A letter is this many times as wide as it is high, along a line of text. */
const LETTER = [0.2, 2.2] as const;
/** A note is looked at in no more places along it than this. */
const MOST_PLACES = 24;
/** Of text that is on a sheet more often than this, no more are looked at. */
const MOST_TWINS = 50;

function boundsOf(subpaths: Iterable<Subpath>): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const subpath of subpaths) {
    for (const piece of subpath) {
      for (let k = 0; k < piece.length; k += 2) {
        x0 = Math.min(x0, piece[k]!);
        x1 = Math.max(x1, piece[k]!);
        y0 = Math.min(y0, piece[k + 1]!);
        y1 = Math.max(y1, piece[k + 1]!);
      }
    }
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

const isPainted = ({ layerOn, fill, stroke }: RawPath) => layerOn && ((fill !== null && fill.alpha > 0) || (stroke !== null && stroke.alpha > 0));

function shapesOf(paths: readonly RawPath[]): Grid<Shape> {
  const shapes = new Grid<Shape>(GRID_CELL);
  for (const path of paths) {
    if (!isPainted(path)) continue;
    for (const subpath of path.subpaths) {
      if (subpath.length === 0) continue;
      const bounds = boundsOf([subpath]);
      shapes.insert(bounds, { subpath, path, bounds });
    }
  }
  return shapes;
}

/** A place text is said to be in: a box that may be turned. Its letters stand along it at `places` (0 to 1). */
interface Place {
  middle: Point;
  angle: number;
  /** From its middle: how far back and on along it, and how far up and down across it. */
  half: number;
  up: number;
  down: number;
  length: number;
  places: readonly (readonly [number, number])[];
  around: Rect;
}

const grown = ({ x, y, width, height }: Rect, by: number): Rect => ({ x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by });

/** Letters that are drawn in one way. */
type Drawn = { letters: Shape[]; pen: Pen | null };

/**
 * What is drawn in a place in one way, filled or with one pen, if that is
 * enough to be the text said to be there. Lines that go through it are none
 * of its letters: they reach out of it.
 */
function lettersIn(place: Place, shapes: Grid<Shape>, isFree: (shape: Shape) => boolean, params: VisibilityParams): Drawn | null {
  const ways = new Map<string, Drawn & { drawn: Set<number> }>();
  for (const { shape, from, to } of shapesIn(place, shapes)) {
    if (!isFree(shape)) continue;
    const { fill, stroke } = shape.path;
    const isFilled = fill !== null && fill.alpha > 0;
    const key = isFilled ? 'fill' : `${stroke!.width} ${stroke!.color}`;
    let way = ways.get(key);
    if (!way) ways.set(key, (way = { letters: [], drawn: new Set(), pen: isFilled ? null : { width: stroke!.width, color: stroke!.color } }));
    way.letters.push(shape);
    place.places.forEach(([begin, end], n) => {
      if (from <= (end - 0.5) * place.length && to >= (begin - 0.5) * place.length) way.drawn.add(n);
    });
  }
  let best: (Drawn & { drawn: Set<number> }) | null = null;
  for (const way of ways.values()) if (!best || way.drawn.size > best.drawn.size) best = way;
  return best && best.drawn.size >= params.redrawnShare * place.places.length ? best : null;
}

/** What lies in a place as a whole: from where to where along it, and how far its middle is from that of the place across it. */
function shapesIn(place: Place, shapes: Grid<Shape>): { shape: Shape; from: number; to: number; off: number }[] {
  const within: { shape: Shape; from: number; to: number; off: number }[] = [];
  const [cos, sin] = [Math.cos((place.angle * Math.PI) / 180), Math.sin((place.angle * Math.PI) / 180)];
  for (const shape of shapes.query(place.around)) {
    let [from, to, top, foot] = [Infinity, -Infinity, Infinity, -Infinity];
    const { x, y, width, height } = shape.bounds;
    if (width > 2 * place.half + 1 && height > 2 * place.half + 1) continue;
    for (const piece of shape.subpath) {
      for (let k = 0; k < piece.length; k += 2) {
        const [dx, dy] = [piece[k]! - place.middle.x, piece[k + 1]! - place.middle.y];
        const [along, across] = [dx * cos + dy * sin, dy * cos - dx * sin];
        from = Math.min(from, along);
        to = Math.max(to, along);
        top = Math.min(top, across);
        foot = Math.max(foot, across);
      }
    }
    if (from < -place.half || to > place.half || top < -place.up || foot > place.down) continue;
    if (Number.isFinite(x + y)) within.push({ shape, from, to, off: Math.abs(top + foot) / 2 });
  }
  return within;
}

/** Where text is that is not painted. Its box is about where it is drawn: a letter is as high as the text is large, and stands on its line. */
function placeOf(text: RawText, params: VisibilityParams): Place {
  const { bbox, size, angle } = text;
  const [length, slack] = [lengthOf(text), params.letteredReach * size];
  return {
    middle: { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 },
    angle,
    length,
    half: length / 2 + slack,
    up: size / 2 + slack,
    down: size / 2 + slack / 2,
    places: placesOf(text),
    around: grown(bbox, slack),
  };
}

/** Where a note of AutoCAD is, along the longer side of its box. */
function placeOfNote({ str, bbox }: NotedText): Place {
  const isUp = bbox.height > bbox.width;
  const [length, height] = isUp ? [bbox.height, bbox.width] : [bbox.width, bbox.height];
  const count = Math.min(MOST_PLACES, Math.max(1, [...str].filter((letter) => letter.trim() !== '').length));
  return {
    middle: { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 },
    angle: isUp ? -90 : 0,
    length,
    half: length / 2 + ROUNDED,
    up: height / 2 + ROUNDED,
    down: height / 2 + ROUNDED,
    places: Array.from({ length: count }, (_, n) => [n / count, (n + 1) / count] as const),
    around: grown(bbox, ROUNDED),
  };
}

/** How high the rows are that letters stand in, over the whole of them, and how many rows there are. */
function rowsOf(letters: readonly Shape[], isUp: boolean): { size: number; count: number } {
  const spans = letters.map(({ bounds: { x, y, width, height } }) => (isUp ? [x, x + width] : [y, y + height]) as [number, number]).sort((a, b) => a[0] - b[0]);
  const rows: [number, number][] = [];
  for (const [from, to] of spans) {
    const last = rows[rows.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else rows.push([from, to]);
  }
  return { size: Math.max(...rows.map(([from, to]) => to - from)), count: rows.length };
}

/** How large letters are: as most of them are high. A bracket or a fraction is higher than its text is large, a hyphen lower. */
function heightOf(letters: readonly Shape[], isUp: boolean): number {
  const heights = letters.map(({ bounds: { width, height } }) => (isUp ? width : height)).sort((a, b) => a - b);
  const full = heights.filter((height) => height >= 0.5 * heights[heights.length - 1]!);
  return full[full.length >> 1]!;
}

/**
 * A note as a text of the page. AutoCAD does not say how it is turned: it is
 * level, or runs up where only that makes letters of its size. One that is
 * neither stands at a slant, in a box that is mostly of other things: null.
 */
function textOfNote(note: NotedText, letters: readonly Shape[], clip: number): RawText | null {
  const bbox = inkOf(letters);
  const chars = [...note.str].length;
  // The height of a hyphen says nothing of how large it is.
  const isLow = Math.min(bbox.width, bbox.height) < 0.4 * Math.min(note.bbox.width, note.bbox.height);
  const fits = (isUp: boolean) => {
    const { size, count } = isLow ? { size: Math.min(note.bbox.width, note.bbox.height), count: 1 } : rowsOf(letters, isUp);
    const each = (((isUp ? bbox.height : bbox.width) / size) * count) / chars;
    return each > LETTER[0] && each < LETTER[1] ? (isLow ? size : heightOf(letters, isUp)) : null;
  };
  const standing = chars > 2 && note.bbox.height > 1.5 * note.bbox.width ? fits(true) : null;
  const size = standing ?? (chars <= 2 ? Math.max(heightOf(letters, false), 0.6 * Math.min(note.bbox.width, note.bbox.height)) : fits(false));
  if (size === null) return null;
  const isUp = standing !== null;
  const { order } = letters[0]!.path;
  return {
    str: note.str,
    x: isUp ? bbox.x + bbox.width : bbox.x,
    y: bbox.y + bbox.height,
    bbox,
    angle: isUp ? -90 : 0,
    size,
    invisible: false,
    whole: true,
    order,
    layerOn: true,
    clip,
  };
}

/** The box around the ink of letters. */
const inkOf = (letters: readonly Shape[]): Rect => {
  const { fill, stroke } = letters[0]!.path;
  return grown(boundsOf(letters.map(({ subpath }) => subpath)), fill || !stroke ? 0 : stroke.width / 2);
};

/** The box around the letters, for text that lies along an edge of the page; of a slanted one the box says how long it is. */
const boxOfLetters = (text: RawText, letters: readonly Shape[]): Rect => (Math.abs(text.angle / 90 - Math.round(text.angle / 90)) < 0.01 ? inkOf(letters) : text.bbox);

/**
 * The texts of a page whose letters are drawn, and what is drawn of each.
 *
 * @param unread what is said here is not to be believed.
 * @param isPicture the page is a scan: text under it was read off it by a machine.
 * @param seen whether what is drawn can be seen at a point.
 */
export function letteredTexts(
  content: PageContent,
  { unread, isPicture }: { unread: ReadonlySet<Saying>; isPicture: boolean },
  seen: (path: RawPath, at: Point) => boolean,
  params: VisibilityParams,
): Lettered[] {
  const notes = content.noted ?? [];
  const unpainted = isPicture ? [] : content.texts.filter(({ str, invisible, layerOn }) => invisible && layerOn && str.trim() !== '');
  if (notes.length === 0 && unpainted.length === 0) return [];
  const shapes = shapesOf(content.paths);
  const taken = new Set<Subpath>();
  const sights = new Map<Shape, boolean>();
  const isFree = (shape: Shape) => {
    if (taken.has(shape.subpath)) return false;
    let isSeen = sights.get(shape);
    if (isSeen === undefined) {
      const { x, y, width, height } = shape.bounds;
      sights.set(shape, (isSeen = seen(shape.path, { x: x + width / 2, y: y + height / 2 })));
    }
    return isSeen;
  };
  const read: Lettered[] = [];
  const take = (saying: Saying, text: RawText, { letters, pen }: Drawn) => {
    for (const { subpath } of letters) taken.add(subpath);
    read.push({ saying, text, letters: letters.map(({ subpath }) => subpath), pen });
  };

  // Text that is not painted. On a page where it mostly has no letters it is
  // something else, the names of the parts of a circuit for one.
  const found = unpainted.map((text) => {
    const drawn = lettersIn(placeOf(text, params), shapes, isFree, params);
    if (drawn) take(text, { ...text, invisible: false, bbox: boxOfLetters(text, drawn.letters), clips: undefined, clip: drawn.letters[0]!.path.clip }, drawn);
    return drawn !== null;
  });
  if (found.filter(Boolean).length < params.letteredShare * unpainted.length) {
    read.length = 0;
    taken.clear();
  }

  // What is written there as text already is not noted for its letters.
  const painted = new Grid<RawText>(GRID_CELL);
  for (const text of content.texts) if (!text.invisible && text.layerOn) painted.insert(text.bbox, text);
  const places = new Map<NotedText, Place>();
  /** Boxes of lines one below the other overlap. A letter is of the one whose far edge is nearest: of a line, not of the block it is in; of its own line, not of the next. */
  const owners = new Map<Shape, { note: NotedText; far: number }>();
  for (const note of [...notes].sort((a, b) => a.bbox.width * a.bbox.height - b.bbox.width * b.bbox.height)) {
    if (normalizeString(note.str) === '' || note.bbox.width <= 0 || note.bbox.height <= 0) continue;
    if (painted.query(note.bbox).some(({ str, bbox }) => normalizeString(str) === normalizeString(note.str) && intersectionArea(bbox, note.bbox) > 0)) continue;
    const place = placeOfNote(note);
    places.set(note, place);
    for (const { shape, off } of shapesIn(place, shapes)) {
      const far = off + place.up;
      if (far < (owners.get(shape)?.far ?? Infinity)) owners.set(shape, { note, far });
    }
  }
  for (const [note, place] of places) {
    const drawn = lettersIn(place, shapes, (shape) => owners.get(shape)!.note === note && isFree(shape), params);
    const text = drawn && textOfNote(note, drawn.letters, drawn.letters[0]!.path.clip);
    if (text) take(note, text, drawn);
  }
  return unread.size === 0 ? read : read.filter(({ saying }) => !unread.has(saying));
}

// ---- What the letters say against it ----

/** In a note, not under the letters. */
const isNoted = (saying: Saying) => !('invisible' in saying);

/** A sheet, for the comparison of what is drawn with what is said of it. */
export interface LetteredSheet {
  content: PageContent;
  texts: readonly RawText[];
  lettered: readonly Lettered[];
}

/** Whether each piece is among others, drawn from either end, no further off than `within`. */
function isAmong(pieces: Iterable<PathPiece>, others: readonly PathPiece[], r: Registration, within: number): boolean {
  for (const piece of pieces) {
    const at = registerPoints(r, piece);
    const last = at.length - 2;
    const isAt = (other: PathPiece, k: number, m: number) => Math.abs(other[m]! - at[k]!) <= within && Math.abs(other[m + 1]! - at[k + 1]!) <= within;
    if (
      !others.some((other) => {
        if (other.length !== at.length) return false;
        for (const back of [false, true]) {
          let same = true;
          for (let k = 0; same && k <= last; k += 2) same = isAt(other, k, back ? last - k : k);
          if (same) return true;
        }
        return false;
      })
    ) {
      return false;
    }
  }
  return true;
}

/** Whether two texts are drawn alike, the one laid on the other, with whatever pen. */
function isDrawnAlike(a: Lettered, b: Lettered, within: number): boolean {
  const [p, q] = [boundsOf(a.letters), boundsOf(b.letters)];
  const scale = Math.max(p.width, p.height) > 0 ? Math.max(q.width, q.height) / Math.max(p.width, p.height) : 1;
  if (!(scale > 0) || Math.abs(p.width * scale - q.width) > 2 * within || Math.abs(p.height * scale - q.height) > 2 * within) return false;
  const over: Similarity = { scale, dx: q.x - scale * p.x, dy: q.y - scale * p.y };
  const back: Similarity = { scale: 1 / scale, dx: p.x - q.x / scale, dy: p.y - q.y / scale };
  return isAmong(a.letters.flat(), b.letters.flat(), uniform(over), within) && isAmong(b.letters.flat(), a.letters.flat(), uniform(back), within / scale);
}

const IN_PLACE: Registration = { scaleX: 1, scaleY: 1, dx: 0, dy: 0 };
const inverse = ({ scaleX, scaleY, dx, dy }: Registration): Registration => ({ scaleX: 1 / scaleX, scaleY: 1 / scaleY, dx: -dx / scaleX, dy: -dy / scaleY });

/**
 * What must not be read, because the letters on the two sheets say otherwise:
 *
 * - Something is drawn in its place on the other sheet of which nothing is
 *   said there: the same letters, or what became of them.
 * - The same letters stand in its place on the other sheet, where they are said
 *   to be something else: nothing changed there.
 * - Two texts read the same but are drawn otherwise: what changed (a fraction
 *   AutoCAD leaves out) can only be told from the lines.
 *
 * Where a sheet says nothing at all of letters it has, or of most of those the
 * other does in the same way, the other is not read either: what was changed on
 * it would look as if it was gone.
 *
 * One of another pen is as good as drawn otherwise, unless the whole sheet was
 * put out with other pens (see pens.ts).
 */
export function mistaken(older: LetteredSheet, newer: LetteredSheet, r: Registration, { visibility: params, strokes }: { visibility: VisibilityParams; strokes: StrokeParams }): Mistaken {
  const unread = { old: new Set<Saying>(), new: new Set<Saying>() };
  if (older.lettered.length === 0 && newer.lettered.length === 0) return { ...unread, widths: false };
  /** Drawn alike in one place, with a pen each. */
  const alike: [Lettered, Lettered][] = [];
  const within = (size: number) => Math.min(params.letteredTolerance, 0.05 * size);
  const shapes = { old: once(() => shapesOf(older.content.paths)), new: once(() => shapesOf(newer.content.paths)) };
  const near = { old: gridOf(older), new: gridOf(newer) };
  const twins = { old: twinsOf(older.lettered), new: twinsOf(newer.lettered) };
  const letteredBy = { old: new Map(older.lettered.map((one) => [one.text, one])), new: new Map(newer.lettered.map((one) => [one.text, one])) };

  /** Whether all that is drawn of a text is on the other sheet as well, where it is in the drawing or on the sheet. */
  const isThere = ({ letters, text }: Lettered, side: 'old' | 'new'): Registration | null => {
    const there = side === 'old' ? shapes.new() : shapes.old();
    const box = boundsOf(letters);
    for (const by of [side === 'old' ? r : inverse(r), IN_PLACE]) {
      const around = there.query(grown(registerRect(by, box), 1)).flatMap(({ subpath }) => subpath);
      if (isAmong(letters.flat(), around, by, within(text.size))) return by;
    }
    return null;
  };

  const letters = { old: new Set(older.lettered.flatMap((one) => one.letters)), new: new Set(newer.lettered.flatMap((one) => one.letters)) };
  /** Whether something is drawn where a text would be on the other sheet, of which that sheet says nothing: its letters, perhaps. */
  const isFilled = ({ text, letters: { length } }: Lettered, box: Rect, far: 'old' | 'new'): boolean => {
    if (length === 0) return false;
    const by = Math.max(box.width, box.height) / Math.max(text.bbox.width, text.bbox.height);
    const place = placeOf({ ...text, bbox: box, size: text.size * by }, params);
    return lettersIn(place, shapes[far](), ({ subpath }) => !letters[far].has(subpath), params) !== null;
  };

  for (const [side, sheet, other] of [['old', older, newer], ['new', newer, older]] as const) {
    const far = side === 'old' ? 'new' : 'old';
    const alone = new Set<Saying>();
    for (const one of sheet.lettered) {
      const str = normalizeString(one.text.str);
      const here = [side === 'old' ? r : inverse(r), IN_PLACE].map((by) => registerRect(by, one.text.bbox));
      const beside = [...new Set(here.flatMap((box) => near[far].query(grown(box, 1)).filter(({ bbox }) => overlaps(box, bbox))))];
      const same = beside.find((text) => normalizeString(text.str) === str);
      if (same) {
        const its = letteredBy[far].get(same);
        if (its && one.pen !== null && its.pen !== null) {
          if (!isDrawnAlike(one, its, within(one.text.size))) {
            unread[side].add(one.saying);
            unread[far].add(its.saying);
          } else if (side === 'old') alike.push([one, its]);
        }
        continue;
      }
      if (beside.length === 0) {
        if (here.some((box) => isFilled(one, box, far)) || isThere(one, side)) {
          unread[side].add(one.saying);
          alone.add(one.saying);
          continue;
        }
      } else if (isThere(one, side)) {
        const others = beside.flatMap((text) => letteredBy[far].get(text) ?? []);
        if (others.length === beside.length && others.every((its) => isThere(its, far))) {
          unread[side].add(one.saying);
          for (const its of others) unread[far].add(its.saying);
        }
        continue;
      }
      // Elsewhere on the sheet, and not as it was.
      const again = one.pen !== null ? (twins[far].get(str) ?? []) : [];
      if (again.length > 0 && again.length <= MOST_TWINS && again.every((its) => its.pen !== null && !isDrawnAlike(one, its, within(one.text.size)))) {
        unread[side].add(one.saying);
      }
    }
    // The other file does not say such things: then nothing is made of what this one says.
    for (const isNote of [true, false]) {
      const such = sheet.lettered.filter(({ saying }) => isNoted(saying) === isNote);
      const count = such.filter(({ saying }) => alone.has(saying)).length;
      const isSilent = other.lettered.length === 0 ? alone.size > 0 : count > params.letteredShare * such.length;
      if (isSilent) for (const { saying } of such) unread[side].add(saying);
    }
  }
  const lineOf = ({ pen }: Lettered): StrokeEntity => ({ kind: 'line', pts: [0, 0, 0, 0], ...pen! });
  const pens = pensOf([], [], strokes, alike.map(([a, b]) => [lineOf(a), lineOf(b)] as const));
  for (const [a, b] of alike) {
    const [was, now] = [a.pen!, b.pen!];
    if (sameColour(was.color, now.color, strokes.colorTolerance) && (Math.abs(was.width - now.width) <= strokes.widthTolerance || pens.usual(was.width, now.width, false))) continue;
    unread.old.add(a.saying);
    unread.new.add(b.saying);
  }
  return { ...unread, widths: pens.widths };
}

/** What is not to be read on either sheet, and whether the letters that are the same are all of other pens. */
export interface Mistaken {
  old: ReadonlySet<Saying>;
  new: ReadonlySet<Saying>;
  widths: boolean;
}

/** Whether two boxes are about the same place: the one has half of the other in it. */
const overlaps = (a: Rect, b: Rect) => {
  // The box of a hyphen has no height.
  const [p, q] = [grown(a, 0.5), grown(b, 0.5)];
  return intersectionArea(p, q) >= 0.5 * Math.min(p.width * p.height, q.width * q.height);
};

function gridOf({ texts }: LetteredSheet): Grid<RawText> {
  const grid = new Grid<RawText>(GRID_CELL);
  for (const text of texts) if (text.str.trim() !== '') grid.insert(text.bbox, text);
  return grid;
}

function twinsOf(lettered: readonly Lettered[]): Map<string, Lettered[]> {
  const twins = new Map<string, Lettered[]>();
  for (const one of lettered) {
    const str = normalizeString(one.text.str);
    const list = twins.get(str);
    if (list) list.push(one);
    else twins.set(str, [one]);
  }
  return twins;
}

/** Reads something when it is first asked for, and once. */
function once<T>(read: () => T): () => T {
  let kept: { value: T } | null = null;
  return () => (kept ??= { value: read() }).value;
}
