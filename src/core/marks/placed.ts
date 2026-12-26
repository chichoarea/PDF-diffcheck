import { containsPoint, liesIn, type Rect } from '../geometry';
import type { TextEntity } from '../normalize';
import type { MarkParams } from '../params';
import { Grid } from '../planar';
import { sameColour } from '../colour';
import { strokeBounds, type StrokeEntity } from '../strokes';
import type { Pool } from './pool';
import { BESIDE, insideOf, isGlyph, legendOf, sameMark, solidOf, tagsBeside, type Fill, type LegendMark, type MarkSheet } from './legend';
import { boundsOf, drawnOn, grown, indexLines, inkOf, isDrawnIn, isMirrored, laidIn, lengthOf, middleOf, onlyLines, overlap, pointsAlong, sameShape, sizeOf, slackOf, TURNS, type LineIndex, type Shape, type Turn } from './shape';

// Where on a sheet the marks of its legend stand. A mark is taken for one of
// them only where there is no doubt: all of its lines are there and none more
// drawn with the same pen, the same is written in it, it is filled with the
// same colour, and it is as large, and its pen as wide, as those around it.

/** A sheet to tell the changes on, its legend and its lines read when they are first asked for. */
export interface ReadSheet extends MarkSheet {
  legend: () => readonly LegendMark[];
  index: () => LineIndex;
  /** What is written and what is filled at a place: all that is, and some of what is near. */
  near: (box: Rect) => { texts: readonly TextEntity[]; fills: readonly Fill[] };
  /** How large the marks are drawn on the sheet, and how many times as wide their pen is as in the legend, for each that is there. */
  pens: () => readonly { mark: LegendMark; ratio: number; scale: number }[];
  /** Whether a box is that of a mark in the legend itself, beside its words. */
  isListed: (box: Rect) => boolean;
  /** Whether a mark is drawn on the sheet so large and with such a pen, once that was looked for. */
  used: Map<string, boolean>;
}

/** Two colours no further apart than this are one (see sameColour). */
export const SAME_COLOUR = 5;

const once = <T,>(read: () => T): (() => T) => {
  let kept: { value: T } | null = null;
  return () => (kept ??= { value: read() }).value;
};

/** A line of no width is drawn as thin as the printer can, and so is one thinner than this, in points. */
const HAIRLINE = 0.1;
const wide = (width: number) => Math.max(width, HAIRLINE);
const penWidth = ({ lines }: Shape) => Math.max(...lines.map(({ width }) => wide(width)));
const isPen = ({ width }: StrokeEntity, pen: number) => Math.abs(wide(width) - pen) <= 0.2 * pen;

/** So many lines of a mark are looked for on a sheet, and no more. */
const MOST_LINES = 40;

export interface Elsewhere {
  /** The sheet as it lies in its own file, where that is not how it lies here. */
  asFiled?: MarkSheet;
  /** What other sheets of the set say of their marks (see pool.ts). */
  pool?: Pool;
}

/**
 * The legend of another sheet is that of this one, too, where the marks of it
 * are drawn here: two at least, each another one, as large as in the legend,
 * give or take this, and both alike. The sheets of a set have one size, and
 * their marks, too; at any other size there is always something on a sheet
 * that looks like one, in a trademark or in a table of figures.
 */
const AS_LARGE = [0.9, 1.1] as const;
const IN_USE = 2;
/** …and then each of them, give or take no more than this. */
const JUST_AS_LARGE = 0.05;
/** So many of each are looked at. */
const OF_EACH = 12;

/** How the marks of a legend are drawn on a sheet that does not have it itself; null where they are not. */
function drawnAs(legend: readonly LegendMark[], index: LineIndex, near: ReadSheet['near'], params: MarkParams): { scale: number; ratio: number } | null {
  // Four lines and nothing in them are anything.
  const telling = legend.filter((mark) => !mark.solid && mark.lines.length <= MOST_LINES && (mark.lines.length > 4 || mark.letters !== '' || mark.fill !== ''));
  if (new Set(telling.map(({ words }) => words.join())).size < IN_USE) return null;
  const seen: { scale: number; ratio: number; words: string }[] = [];
  for (const mark of telling) {
    const isOther = (box: Rect) => {
      const inside = insideOf(box, near(box));
      return inside.letters !== mark.letters || inside.fill !== mark.fill;
    };
    const words = mark.words.join();
    for (const { scale, width } of drawnOn(mark, index, params, { enough: OF_EACH, sizes: AS_LARGE, turns: TURNS, isLeftOut: isOther })) {
      const one = { scale, ratio: wide(width) / penWidth(mark), words };
      seen.push(one);
      const alike = seen.filter((other) => Math.abs(other.scale / one.scale - 1) <= params.sameSize / 2 && Math.abs(other.ratio / one.ratio - 1) <= PEN_SHARE);
      if (new Set(alike.map((other) => other.words)).size >= IN_USE) return { scale: median(alike.map((other) => other.scale)), ratio: median(alike.map((other) => other.ratio)) };
    }
  }
  return null;
}

const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!;

export function readSheet(sheet: MarkSheet, params: MarkParams, { asFiled = sheet, pool = [] }: Elsewhere = {}): ReadSheet {
  const index = once(() => indexLines(sheet.lines));
  const own = once(() => legendOf(asFiled, params));
  const marks = once(() => {
    const more = pool.flatMap((legend) => {
      // What the sheet itself says goes before.
      const others = legend.filter((mark) => !own().some((one) => one.words.join() === mark.words.join() || TURNS.some((turn) => sameMark(one, mark, params, turn))));
      const elsewhere = drawnAs(others, index(), near, params);
      return elsewhere ? others.map((mark) => ({ ...mark, elsewhere })) : [];
    });
    // One that several sheets explain is one.
    return [...own(), ...more.filter((mark, n) => !more.slice(0, n).some((other) => sameMark(other, mark, params)))];
  });
  // It may lie a little elsewhere here than in its own file.
  const isListed = (box: Rect) => own().some((mark) => Math.hypot(middleOf(mark.box).x - middleOf(box).x, middleOf(mark.box).y - middleOf(box).y) < 0.5 * sizeOf(mark.box));
  // Not those of the legend itself.
  const pens = once(() =>
    marks().flatMap((mark) =>
      mark.solid || mark.glyph || mark.elsewhere || isPlain(mark) || mark.lines.length > MOST_LINES ? [] : drawnOn(mark, index(), params, { enough: 3, isLeftOut: isListed }).map(({ width, scale }) => ({ mark, ratio: wide(width) / penWidth(mark), scale })),
    ),
  );
  const grids = once(() => {
    const [texts, fills] = [new Grid<TextEntity>(32), new Grid<Fill>(32)];
    for (const text of sheet.texts) texts.insert(text.bbox, text);
    for (const fill of sheet.fills) fills.insert(fill.box, fill);
    return { texts, fills };
  });
  // In the order of the sheet, whatever way the grid gives them.
  const near = (box: Rect) => ({ texts: grids().texts.query(box), fills: grids().fills.query(box) });
  return { ...sheet, legend: marks, index, near, pens, isListed, used: new Map() };
}

/** A mark of the legend where it stands on the sheet. */
export interface Placed {
  mark: LegendMark;
  box: Rect;
  scale: number;
  turn: Turn;
  /** Whether a line, or a piece of one, is one of its own. */
  draws: (pts: readonly number[]) => boolean;
}

interface Match extends Placed {
  pen: number;
}

/** An upright box or a ring is a mark of many a sheet, and part of anything that is drawn. */
export function isPlain({ lines, box, letters, fill, beside }: LegendMark): boolean {
  if (letters !== '' || fill !== '' || beside !== '') return false;
  const { x, y } = middleOf(box);
  const points = lines.flatMap(({ pts }) => pointsAlong(pts, sizeOf(box) / 4));
  const isRing = points.every((point) => Math.abs(Math.hypot(point.x - x, point.y - y) - sizeOf(box) / 2) <= 0.06 * sizeOf(box));
  const isBox = points.every((point) => Math.abs(Math.abs(point.x - x) - box.width / 2) < 0.3 || Math.abs(Math.abs(point.y - y) - box.height / 2) < 0.3);
  return isRing || isBox;
}

/** Lines are drawn over one another, but a mark is not so many times as long as it is. */
const LONGEST = 1.5;
/** So far round a mark, as a share of its size, a line all round it makes it part of another one. */
const FRAMED = 0.75;

/** Lines go all round a box, right beside it: what stands in it is part of something larger. `inset`: or so far within it, a share of the way to its middle, as a small outline does with a letter. */
export function isFramed(box: Rect, lines: readonly (readonly number[])[], reach: number, inset = 0): boolean {
  if (lines.length === 0) return false;
  const { x, y } = middleOf(box);
  const isOn = inkOf(lines, 0.3);
  // From the middle out through the sides and the corners.
  return [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].every(([dx, dy]) => {
    const [from, to] = [[x + (dx! * (1 - inset) * box.width) / 2, y + (dy! * (1 - inset) * box.height) / 2], [x + dx! * (box.width / 2 + reach), y + dy! * (box.height / 2 + reach)]] as const;
    return pointsAlong([...from, ...to], 0.3).some(isOn);
  });
}

/** All the marks of the legend a box of the sheet could be, whichever way they are turned. */
function matchesAt(box: Rect, sheet: ReadSheet, params: MarkParams, marks: readonly LegendMark[] = sheet.legend()): Match[] {
  const size = sizeOf(box);
  if (size > params.scale[1] * params.size[1] || size < params.size[0] / 2) return [];
  const slack = slackOf(box, params);
  const inside = insideOf(box, sheet.near(box));
  const alike = marks.filter((mark) => !mark.glyph && inside.letters === mark.letters && inside.fill === mark.fill);
  if (alike.length === 0) return [];
  const near = sheet.index().touching(grown(box, slack));
  const middle = { x: box.x + box.width / 4, y: box.y + box.height / 4, width: box.width / 2, height: box.height / 2 };
  const all = alike.flatMap((mark) => TURNS.flatMap((turn): (Match & { isOwn: boolean })[] => {
    const laid = laidIn(mark, box, turn, params);
    if (!laid || !isJustAsLarge(mark, laid.scale)) return [];
    if (mark.solid) {
      const fill = sheet.near(box).fills.find((one) => one.color === mark.color && Math.hypot(one.box.x - box.x, one.box.y - box.y) <= slack && Math.abs(one.box.width - box.width) <= slack && Math.abs(one.box.height - box.height) <= slack);
      const shape = fill && solidOf(fill);
      return shape && sameShape(mark, shape, params, turn) ? [{ mark, box, scale: laid.scale, turn, draws: () => false, pen: 0, isOwn: true }] : [];
    }
    const drawn = near.filter(({ color }) => sameColour(color, mark.color, SAME_COLOUR));
    if (!isDrawnIn(mark, box, turn, drawn, params)) return [];
    const points = mark.lines.map(({ pts }) => pointsAlong(pts, sizeOf(mark.box) / 24).map(laid.put));
    const isOwn = inkOf(points.flatMap((list) => list.slice(1).map((to, n) => [list[n]!.x, list[n]!.y, to.x, to.y])), slack);
    const draws = (pts: readonly number[]) => pointsAlong(pts, size / 12).every(isOwn);
    // Drawn inside of it with its own pen, a line is part of the mark, and that is another one: a box is in a crossed box, too.
    const own = drawn.filter(({ pts }) => draws(pts));
    if (own.length === 0) return [];
    const pen = penWidth({ lines: own, box });
    // So is one that goes through the middle of it and is not much longer.
    const isPart = (line: StrokeEntity) => liesIn(box, line.pts, slack) || (sizeOf(strokeBounds(line)) <= LONGEST * size && pointsAlong(line.pts, size / 12).some((point) => containsPoint(middle, point)));
    const isAlike = (line: StrokeEntity) => isPen(line, pen) && sameColour(line.color, mark.color, SAME_COLOUR);
    if (near.some((line) => isPart(line) && !draws(line.pts) && isAlike(line))) return [];
    if (lengthOf(own.map(({ pts }) => pts)) > LONGEST * laid.scale * lengthOf(mark.lines.map(({ pts }) => pts))) return [];
    return [{ mark, box, scale: laid.scale, turn, draws, pen, isOwn: isDrawnIn(mark, box, turn, own, params) }];
  }));
  // One that is there by its own lines alone, before one that is only there together with what goes on past it: a ring on the two lines of a wall is no socket.
  const own = all.filter((match) => match.isOwn);
  return own.length > 0 ? own : all;
}

/** …but for those that are only a part of what is drawn there. */
function isPartOfMore({ box, pen, mark, draws }: Match, sheet: ReadSheet): boolean {
  const reach = FRAMED * sizeOf(box);
  const around = sheet.index().touching(grown(box, reach)).filter((line) => !mark.solid && isPen(line, pen) && sameColour(line.color, mark.color, SAME_COLOUR) && !draws(line.pts));
  return isFramed(box, around.map(({ pts }) => pts), reach);
}

/** A mark that another sheet explains is as large here as the others of that. */
const isJustAsLarge = ({ elsewhere }: LegendMark, scale: number) => !elsewhere || Math.abs(scale / elsewhere.scale - 1) <= JUST_AS_LARGE;

/** Two pens are the same so many times as wide, give or take this share. */
const PEN_SHARE = 0.25;

/**
 * It is drawn as the marks of that legend are on the sheet: a crossed box with
 * a thin pen is a post, and with the pen of the ◇ and the ▽ around it the
 * mark of the table. Where none of the others is there, it is drawn as in the
 * legend itself; and so many more of it are on the sheet at its size.
 */
function isUsed(match: Match, sheet: ReadSheet, params: MarkParams): boolean {
  const { mark, scale, turn, pen } = match;
  if (mark.elsewhere) return isJustAsLarge(mark, scale) && (mark.solid === true || Math.abs(pen / penWidth(mark) / mark.elsewhere.ratio - 1) <= PEN_SHARE);
  const others = sheet.pens().filter((other) => other.mark.words.join() !== mark.words.join());
  if (!mark.solid) {
    const like = others.length > 0 ? others.map((other) => other.ratio) : [1];
    if (!like.some((one) => Math.abs(pen / penWidth(mark) - one) <= PEN_SHARE * one)) return false;
  }
  if (turn === 0 && Math.abs(scale - 1) <= params.sameSize) return true;
  // As much larger than in the legend as another one of it.
  const isAsLarge = others.some((other) => Math.abs(scale / other.scale - 1) <= params.sameSize);
  if (mark.solid) return isAsLarge || sheet.fills.filter((fill) => Math.abs(sizeOf(fill.box) - sizeOf(match.box)) <= params.off && matchesAt(fill.box, sheet, params, [mark]).length > 0).length >= 3;
  // The little ring of a switch is no lamp, nor is the end of a pipe: a plain one is as large as the others are for what they are in the legend.
  if (isPlain(mark) && !isAsLarge) return false;
  // The one that changed is one of them.
  const least = 1 + (isPlain(mark) || turn !== 0 ? 2 : mark.lines.length <= 4 ? 1 : 0);
  if (least === 1 || mark.lines.length > MOST_LINES || (isAsLarge && !isPlain(mark))) return true;
  const isOther = (box: Rect) => !matchesAt(box, sheet, params, [mark]).some((one) => !isPartOfMore(one, sheet));
  return drawnOn(mark, sheet.index(), params, { enough: least, scale, turns: TURNS, isLeftOut: isOther }).length >= least;
}

/** Which mark of the legend is drawn in a box, all of it and nothing more. Null for none, and where it could be one or another. */
export function markAt(box: Rect, sheet: ReadSheet, params: MarkParams): Placed | null {
  const matches = matchesAt(box, sheet, params);
  if (matches.length === 0) return null;
  const tags = tagsBeside(box, sheet.near(grown(box, sizeOf(box))).texts);
  // With what is written beside it: of two sockets the one with WP is the waterproof one.
  const tagged = matches.filter(({ mark }) => mark.beside !== '' && tags.includes(mark.beside));
  const found = tagged.length > 0 ? tagged : matches.filter(({ mark }) => mark.beside === '');
  // As the sheet draws it beside the words, before one that is only so when it is turned, and that before one in a mirror.
  const rank = ({ turn }: Match) => (turn === 0 ? 0 : isMirrored(turn) ? 2 : 1);
  const first = Math.min(...found.map(rank));
  const best = found.filter((match) => rank(match) === first);
  if (best.length === 0 || best.some(({ mark }) => mark.words.join() !== best[0]!.mark.words.join())) return null;
  const [match] = best as [Match];
  if (isPartOfMore(match, sheet)) return null;
  const key = `${sheet.legend().indexOf(match.mark)}|${match.turn}|${Math.round(20 * match.scale)}|${match.pen.toFixed(2)}`;
  let used = sheet.used.get(key);
  if (used === undefined) sheet.used.set(key, (used = isUsed(match, sheet, params)));
  return used ? match : null;
}

/**
 * Where a mark of the other sheet is drawn by nothing but what changed on this
 * one. It may stand on a wall there, or on words, and not be seen for them:
 * but all that is new there is the one that is gone elsewhere.
 */
export function placesOf({ mark, scale, turn }: Placed, changed: MarkSheet, sheet: ReadSheet, params: MarkParams): Placed[] {
  if (mark.glyph || mark.solid) return [];
  const alone = readSheet(changed, params);
  const one = sheet.legend().find((other) => sameMark(other, mark, params)) ?? mark;
  return drawnOn(one, alone.index(), params, { scale, turns: TURNS, isLeftOut: sheet.isListed }).flatMap(({ box }) => {
    const matches = matchesAt(box, alone, params, [one]);
    return matches.find((match) => match.turn === turn) ?? matches[0] ?? [];
  });
}

/** A character that the legend says is a mark; not one before the words of a list, or with an outline round it. */
function glyphAt({ text, bbox: box, size }: TextEntity, sheet: ReadSheet): Placed | null {
  const own = sheet.legend().filter((mark) => mark.glyph && mark.letters === text.trim());
  const tags = tagsBeside(box, sheet.near(grown(box, sizeOf(box))).texts);
  const mark = own.find(({ beside }) => beside !== '' && tags.includes(beside)) ?? own.find(({ beside }) => beside === '');
  if (!mark) return null;
  const right = box.x + box.width;
  const isBefore = sheet.near(grown(box, 2 * size)).texts.some((other) => [...other.text.trim()].length > 4 && Math.abs(middleOf(other.bbox).y - middleOf(box).y) < 0.5 * size && other.bbox.x > right - 0.3 * size && other.bbox.x < right + 1.5 * size);
  const reach = FRAMED * sizeOf(box);
  if (isBefore || isFramed(box, sheet.index().touching(grown(box, reach)).map(({ pts }) => pts), reach)) return null;
  return { mark, box, scale: sizeOf(box) / sizeOf(mark.box), turn: 0, draws: () => false };
}

/** A mark is looked for with so many times the room it is held to. */
const ROOM = 1.6;

/** The marks of the legend that stand at some places of the sheet, or reach into them. */
export function placesOn(sheet: ReadSheet, areas: readonly Rect[], params: MarkParams): Placed[] {
  const legend = areas.length === 0 ? [] : sheet.legend();
  if (legend.length === 0) return [];
  const index = sheet.index();
  const changed = new Grid<Rect>(32);
  for (const area of areas) changed.insert(area, area);
  // What is written beside a mark is part of it where the legend has it so.
  const beside = legend.some((mark) => mark.beside !== '') ? BESIDE : 0;
  const isThere = (box: Rect) => {
    const wide = grown(box, beside * sizeOf(box));
    return changed.query(wide).some((area) => overlap(area, wide));
  };
  // The longest line of a mark need not be one that changed: only a letter in it did.
  const reach = Math.max(1, ...legend.map(({ elsewhere }) => elsewhere?.scale ?? 1), ...sheet.pens().map(({ scale }) => scale)) * Math.max(...legend.map(({ box }) => sizeOf(box)));
  const near = new Set<StrokeEntity>();
  for (const area of areas) for (const line of index.touching(grown(area, reach))) near.add(line);
  const among = onlyLines(index, [...near]);

  const found: Placed[] = [];
  const at = new Grid<Placed>(32);
  const isKnown = (box: Rect) => at.query(box).some((one) => Math.abs(one.box.x - box.x) <= 1 && Math.abs(one.box.y - box.y) <= 1 && Math.abs(one.box.width - box.width) <= 1 && Math.abs(one.box.height - box.height) <= 1);
  // Marks that look alike lead to the same places again.
  const seen = new Set<string>();
  const look = (box: Rect) => {
    const key = [box.x, box.y, box.width, box.height].map((v) => Math.round(20 * v)).join();
    if (seen.has(key)) return;
    seen.add(key);
    // In the legend a mark is explained, and stands for nothing: what changed there is the legend.
    if (!isThere(box) || isKnown(box) || sheet.isListed(box)) return;
    const placed = markAt(box, sheet, params);
    if (!placed) return;
    found.push(placed);
    at.insert(placed.box, placed);
  };
  // Reckoned from one of its lines, a mark lies a little off: it is looked for with some room, and then held against the box of its own lines.
  const roomy = { ...params, off: ROOM * params.off, offShare: ROOM * params.offShare };
  for (const text of sheet.texts) {
    if (!isGlyph(text.text) || !isThere(text.bbox) || sheet.isListed(text.bbox)) continue;
    const placed = glyphAt(text, sheet);
    if (placed) found.push(placed);
    if (placed) at.insert(placed.box, placed);
  }
  for (const mark of legend) {
    if (mark.glyph) continue;
    if (mark.solid) {
      for (const fill of sheet.fills) if (fill.color === mark.color) look(fill.box);
      continue;
    }
    const sizes = mark.elsewhere && ([1 - 2 * JUST_AS_LARGE, 1 + 2 * JUST_AS_LARGE] as const).map((share) => share * mark.elsewhere!.scale) as unknown as readonly [number, number] | undefined;
    for (const { box } of drawnOn(mark, among, roomy, { ...(sizes ? { sizes } : {}), turns: TURNS, isAt: isThere })) look(asDrawn(mark, box, index, params));
  }
  // What lies in another one is part of that.
  const holds = (a: Placed, b: Placed) => a !== b && sizeOf(a.box) > 1.05 * sizeOf(b.box) && liesIn(a.box, [b.box.x, b.box.y, b.box.x + b.box.width, b.box.y + b.box.height], slackOf(a.box, params));
  return found.filter((one) => !at.query(one.box).some((other) => holds(other, one)));
}

/** The box a mark is drawn in, by its own lines: it was reckoned from one of them, and that is only as exact as that is long. */
function asDrawn(mark: LegendMark, box: Rect, index: LineIndex, params: MarkParams): Rect {
  const slack = 2 * slackOf(box, params);
  const own = index.touching(grown(box, slack)).filter(({ pts, color }) => liesIn(box, pts, slack) && sameColour(color, mark.color, SAME_COLOUR));
  if (own.length === 0) return box;
  const bounds = boundsOf(own);
  const isClose = [bounds.x - box.x, bounds.y - box.y, bounds.x + bounds.width - box.x - box.width, bounds.y + bounds.height - box.y - box.height].every((off) => Math.abs(off) <= slack);
  return isClose ? bounds : box;
}
