import { containsPoint, liesIn, type Point, type Rect } from '../geometry';
import type { TextEntity } from '../normalize';
import type { MarkParams } from '../params';
import { Grid } from '../planar';
import { strokeBounds, type StrokeEntity } from '../strokes';
import { joinText } from '../tables/grid';
import { indexLines, inkOf, middleOf, overlap, pointsAlong, sameShape, shapeOf, sizeOf, type LineIndex, type Shape, type Turn } from './shape';

// What the marks on a sheet are, in its own words: a table or a legend has
// each mark standing by itself and beside it what it is. That is not found by
// its title: on one drawing the table that says what the marks are was called
// something else, and four others on it 「凡例」 (legend). It is found by how
// it is laid out, and by nothing that only looks a little like it: marks that
// are not all one, one below the other, each with words of its own, and those
// set flush. A mark that stands there twice with different words says nothing.

/** What an area of a sheet is filled with. */
export interface Fill {
  box: Rect;
  color: string;
}

export interface MarkSheet {
  lines: readonly StrokeEntity[];
  texts: readonly TextEntity[];
  /** Small areas filled with a colour, but for white. */
  fills: readonly Fill[];
}

/** What a mark has in it besides its lines: ○ and ●, Ⓐ and Ⓑ are different ones. */
export interface Inside {
  letters: string;
  fill: string;
}

export interface LegendMark extends Shape, Inside {
  color: string;
  /** The letters written small beside it, which are part of it as well: WP beside a socket that is waterproof. */
  beside: string;
  /** What the sheet says it is: the cells of its row, or the words beside it. */
  words: string[];
}

const isLevel = ({ angle }: TextEntity) => Math.abs(angle) < 1;
const isAcross = ({ kind, pts }: StrokeEntity) => kind === 'line' && Math.abs(pts[1]! - pts[3]!) < 0.3;
const isDown = ({ kind, pts }: StrokeEntity) => kind === 'line' && Math.abs(pts[0]! - pts[2]!) < 0.3;
const isRule = (line: StrokeEntity) => isAcross(line) || isDown(line);
const wordless = (text: string) => text.replace(/\s/gu, '');
/** Few letters or figures, as they are written in a mark or beside it. */
const isTag = ({ text }: TextEntity) => [...wordless(text)].length <= 4;

/** What is in a mark that is drawn in `box`. */
export function insideOf(box: Rect, sheet: Pick<MarkSheet, 'texts' | 'fills'>): Inside {
  // A text that only begins or ends in it is written in it as well: ⑤ of 「⑤．施工」.
  const core = { x: box.x + 0.35 * box.width, y: box.y + 0.35 * box.height, width: 0.3 * box.width, height: 0.3 * box.height };
  const letters = sheet.texts.filter((text) => containsPoint(box, middleOf(text.bbox)) || overlap(text.bbox, core));
  letters.sort((a, b) => a.bbox.x - b.bbox.x);
  const area = box.width * box.height;
  const fills = sheet.fills.filter((fill) => containsPoint(box, middleOf(fill.box)) && sizeOf(fill.box) <= 1.1 * sizeOf(box) && fill.box.width * fill.box.height >= 0.05 * area);
  return { letters: letters.map(({ text }) => wordless(text)).join(''), fill: [...new Set(fills.map(({ color }) => color))].sort().join() };
}

/** The few letters written right beside a mark, each text by itself. */
export function tagsBeside(box: Rect, texts: readonly TextEntity[]): string[] {
  const reach = 0.6 * sizeOf(box);
  const around = { x: box.x - reach, y: box.y - reach, width: box.width + 2 * reach, height: box.height + 2 * reach };
  return texts.filter((text) => isTag(text) && overlap(text.bbox, around) && !containsPoint(box, middleOf(text.bbox))).map(({ text }) => wordless(text));
}

/** Lines that lie together, each group small enough to be a mark. */
function clusters(lines: readonly StrokeEntity[], params: MarkParams): Shape[] {
  const [least, most] = params.size;
  const small = lines.filter((line) => sizeOf(strokeBounds(line)) <= most);
  const parent = small.map((_, n) => n);
  const find = (n: number): number => {
    while (parent[n] !== n) n = parent[n] = parent[parent[n]!]!;
    return n;
  };
  const grid = new Grid<number>(8);
  const boxes = small.map(strokeBounds);
  const near = params.off;
  small.forEach((_, n) => {
    const { x, y, width, height } = boxes[n]!;
    const wide = { x: x - near, y: y - near, width: width + 2 * near, height: height + 2 * near };
    for (const m of grid.query(wide)) if (find(m) !== find(n) && overlap(wide, boxes[m]!)) parent[find(n)] = find(m);
    grid.insert(boxes[n]!, n);
  });
  const groups = new Map<number, StrokeEntity[]>();
  small.forEach((line, n) => {
    const root = find(n);
    const group = groups.get(root);
    if (group) group.push(line);
    else groups.set(root, [line]);
  });
  return [...groups.values()]
    .filter((group) => group.length >= (group[0]!.kind === 'curve' ? 2 : 3) && group.length <= params.lines)
    .map(shapeOf)
    .filter(({ box }) => sizeOf(box) >= least && sizeOf(box) <= most && Math.min(box.width, box.height) >= least / 2);
}

/** A line goes through a box itself, and not only its bounds. */
function crosses({ kind, pts }: StrokeEntity, box: Rect): boolean {
  if (kind !== 'line') return overlap(strokeBounds({ pts }), box);
  const [x0, y0, x1, y1] = pts as [number, number, number, number];
  let [from, to] = [0, 1];
  for (const [at, by, low, high] of [[x0, x1 - x0, box.x, box.x + box.width], [y0, y1 - y0, box.y, box.y + box.height]] as const) {
    if (Math.abs(by) < 1e-6) {
      if (at < low || at > high) return false;
      continue;
    }
    const [a, b] = [(low - at) / by, (high - at) / by];
    [from, to] = [Math.max(from, Math.min(a, b)), Math.min(to, Math.max(a, b))];
    if (from > to) return false;
  }
  return true;
}

/** Two or three rules that meet, ⊏ or ⊥, bracket what is beside them, and say nothing. */
const isBracket = ({ lines }: Shape) => lines.length <= 3 && lines.every(isRule);

/** A line drawn in several pieces, straight or nearly so, as a dash of a wide arc is: no shape. */
function isFlat({ lines, box }: Shape): boolean {
  const ends = lines.flatMap(({ pts }) => [{ x: pts[0]!, y: pts[1]! }, { x: pts.at(-2)!, y: pts.at(-1)! }]);
  const far = (from: Point) => ends.reduce((most, to) => (Math.hypot(to.x - from.x, to.y - from.y) > Math.hypot(most.x - from.x, most.y - from.y) ? to : most));
  const from = far(ends[0]!);
  const to = far(from);
  return lines.every(({ pts }) => pointsAlong(pts, sizeOf(box) / 4).every(inkOf([[from.x, from.y, to.x, to.y]], 0.12 * sizeOf(box))));
}

/** Nothing is drawn through it or right beside it, but the rules of a table. */
function standsAlone({ box, lines }: Shape, index: LineIndex, params: MarkParams): boolean {
  const own = new Set(lines);
  const clear = Math.max(1, params.clear * sizeOf(box));
  const around = { x: box.x - clear, y: box.y - clear, width: box.width + 2 * clear, height: box.height + 2 * clear };
  return index.touching(around).every((line) => own.has(line) || !crosses(line, isRule(line) ? box : around));
}

/** The row of a ruled table a mark stands in. */
interface Row {
  left: number;
  right: number;
  top: number;
  foot: number;
  /** Where the rules between its cells are, left to right. */
  parts: number[];
}

/** A row of a table is no higher than so many times its mark, or it is a frame with a mark in it. */
const HIGHEST = 8;

function rowOf({ box }: Shape, index: LineIndex): Row | null {
  const { x, y } = middleOf(box);
  const reach = HIGHEST * sizeOf(box);
  const over = index.touching({ x, y: y - reach, width: 0, height: 2 * reach }).filter((line) => isAcross(line) && line.pts[0]! < box.x && line.pts[2]! > box.x + box.width);
  const above = over.filter(({ pts }) => pts[1]! < box.y + 0.5).sort((a, b) => b.pts[1]! - a.pts[1]!)[0];
  const below = over.filter(({ pts }) => pts[1]! > box.y + box.height - 0.5).sort((a, b) => a.pts[1]! - b.pts[1]!)[0];
  if (!above || !below) return null;
  const [top, foot] = [above.pts[1]!, below.pts[1]!];
  if (foot - top > reach) return null;
  // As far as both go: another table beside it has rules of its own.
  const [left, right] = [Math.max(above.pts[0]!, below.pts[0]!), Math.min(above.pts[2]!, below.pts[2]!)];
  const parts = index
    .touching({ x: left, y, width: right - left, height: 0 })
    .filter((line) => isDown(line) && line.pts[1]! <= top + 1 && line.pts[3]! >= foot - 1)
    .map(({ pts }) => pts[0]!)
    .sort((a, b) => a - b);
  return { left, right, top, foot, parts };
}

/** Texts as lines of text, from the top down, each from its left end. */
function linesOf(texts: readonly TextEntity[]): TextEntity[][] {
  const lines: TextEntity[][] = [];
  for (const text of [...texts].sort((a, b) => middleOf(a.bbox).y - middleOf(b.bbox).y)) {
    const last = lines.at(-1);
    if (last && Math.abs(middleOf(last[0]!.bbox).y - middleOf(text.bbox).y) < 0.5 * text.size) last.push(text);
    else lines.push([text]);
  }
  for (const line of lines) line.sort((a, b) => a.bbox.x - b.bbox.x);
  return lines;
}

/** Lines of text as one. */
const asRead = (lines: readonly (readonly TextEntity[])[]): string =>
  lines
    .map((line) => line.map(({ text }) => text).reduce((all, text) => `${all} ${text}`))
    .reduce((all, text) => joinText(all, text), '')
    .trim();

/** Two letters that follow one another, or one that is a word (柱): a number or a sign says nothing of what a mark is. */
export const isWorded = (text: string) => /\p{L}{2}|\p{Script=Han}/u.test(text);

interface Said {
  words: string[];
  beside: string;
  /** Where its words begin, to see whether they are set flush with those above and below. */
  flush: number;
  /** The texts that are its words. */
  own: readonly TextEntity[];
}

interface Entry extends LegendMark, Said {
  row: Row | null;
}

/** A mark in a row of a table: every cell of the row up to the next mark. */
function inRow(shape: Shape, row: Row, sheet: MarkSheet, others: readonly Shape[], index: LineIndex): Said | null {
  const { box } = shape;
  const { x } = middleOf(box);
  const inside = { x: row.left, y: row.top, width: row.right - row.left, height: row.foot - row.top };
  const cellOf = (at: number) => row.parts.filter((part) => part <= at).length;
  const own = cellOf(x);
  const isThere = (point: Point) => containsPoint(inside, point) && !containsPoint(box, point);
  const written = sheet.texts.filter((text) => isLevel(text) && isThere(middleOf(text.bbox)));
  if (written.length === 0) return null;
  const edges = [row.left, ...row.parts, row.right];
  // A cell with something drawn in it and no words is that of another mark, whether that was made out as one or not.
  const marked = new Set(others.map((other) => middleOf(other.box)).filter((at) => containsPoint(inside, at)).map((at) => cellOf(at.x)));
  const worded = new Set(written.map((text) => cellOf(middleOf(text.bbox).x)));
  const isOthers = (cell: number) => {
    if (marked.has(cell)) return true;
    if (worded.has(cell)) return false;
    const within = { x: edges[cell]!, y: row.top, width: edges[cell + 1]! - edges[cell]!, height: row.foot - row.top };
    // A stroke from corner to corner leaves it empty.
    return index.touching(within).some((line) => liesIn(within, line.pts, -1)) || sheet.fills.some((fill) => containsPoint(within, middleOf(fill.box)));
  };
  let last = own;
  while (last + 1 < edges.length - 1 && !isOthers(last + 1)) last++;
  const right = edges[last + 1]!;
  // What is at its left belongs to it where no other mark is there.
  let first = own;
  while (first > 0 && !isOthers(first - 1)) first--;
  const left = first > 0 ? edges[own]! : row.left;
  const cells = new Map<number, TextEntity[]>();
  for (const text of written) {
    const at = middleOf(text.bbox);
    if (at.x < left || at.x > right) continue;
    const list = cells.get(cellOf(at.x));
    if (list) list.push(text);
    else cells.set(cellOf(at.x), [text]);
  }
  // Letters in the cell of the mark itself are part of it where other cells have the words.
  const tags = cells.size > 1 ? (cells.get(own) ?? []) : [];
  const isTagged = tags.length > 0 && tags.every(isTag);
  if (isTagged) cells.delete(own);
  const words = [...cells]
    .sort(([a], [b]) => a - b)
    .flatMap(([, list]) => {
      // A rule between two lines of it makes two cells of it.
      const parted: TextEntity[][][] = [];
      for (const line of linesOf(list)) {
        const last = parted.at(-1)?.at(-1)?.[0];
        const [from, to] = [last ? middleOf(last.bbox).y : 0, middleOf(line[0]!.bbox).y];
        const isRuledOff = !last || index.touching({ x: Math.max(last.bbox.x, line[0]!.bbox.x) + 0.5, y: from, width: 0, height: to - from }).some((one) => isAcross(one) && one.pts[2]! - one.pts[0]! > 3 * line[0]!.size);
        if (isRuledOff) parted.push([line]);
        else parted.at(-1)!.push(line);
      }
      return parted.map(asRead);
    });
  if (words.length === 0) return null;
  return { words, beside: isTagged ? tags.map(({ text }) => wordless(text)).join('') : '', flush: right, own: [...cells.values()].flat() };
}

/** A mark with no rules around it: the words on its line, right after it. */
function besideIt({ box }: Shape, texts: readonly TextEntity[], others: readonly Shape[]): Said | null {
  const { y } = middleOf(box);
  const right = box.x + box.width;
  const onLine = texts
    .filter((text) => isLevel(text) && text.bbox.x >= right - 0.5 && Math.abs(middleOf(text.bbox).y - y) <= Math.max(0.5 * box.height, 0.75 * text.size))
    .sort((a, b) => a.bbox.x - b.bbox.x);
  const first = onLine[0];
  if (!first || first.bbox.x - right > Math.max(4 * sizeOf(box), 5 * first.size)) return null;
  // Another mark before the words: they are that one's.
  if (others.some((other) => containsPoint({ x: right, y: y - 0.5 * box.height, width: first.bbox.x - right, height: box.height }, middleOf(other.box)))) return null;
  const own = [first];
  for (const text of onLine.slice(1)) {
    const last = own.at(-1)!;
    const isSameLine = Math.abs(middleOf(text.bbox).y - middleOf(last.bbox).y) < 0.5 * text.size;
    const isBelow = Math.abs(text.bbox.x - first.bbox.x) < 0.5 * text.size;
    if (isBelow || (isSameLine && text.bbox.x - last.bbox.x - last.bbox.width <= 2.5 * text.size)) own.push(text);
    else if (isSameLine) break;
  }
  return { words: [asRead(linesOf(own))], beside: '', flush: first.bbox.x, own };
}

/** The words of a legend with no rules go on below where the next line is no other mark's. */
function goneOn(entries: readonly Entry[], texts: readonly TextEntity[]): Entry[] {
  const taken = new Set(entries.flatMap(({ own }) => own));
  return entries.map((entry) => {
    if (entry.row) return entry;
    const own = [...entry.own];
    for (;;) {
      const last = own.reduce((low, text) => (text.bbox.y > low.bbox.y ? text : low));
      const next = texts.find((text) => !taken.has(text) && isLevel(text) && Math.abs(text.bbox.x - entry.flush) < 0.5 * text.size && Math.abs(text.size - last.size) < 0.1 * last.size && text.bbox.y > last.bbox.y + 0.5 * last.size && text.bbox.y - last.bbox.y <= 1.8 * last.size);
      if (!next) break;
      taken.add(next);
      own.push(next);
    }
    return own.length === entry.own.length ? entry : { ...entry, own, words: [asRead(linesOf(own))] };
  });
}

/** A row that is struck out says nothing any more: a slanted line goes through its words. */
const isStruck = ({ own }: Entry, index: LineIndex) =>
  own.some((text) => {
    const { x, y, width, height } = text.bbox;
    const middle = { x: x + 0.1 * width, y: y + 0.3 * height, width: 0.8 * width, height: 0.4 * height };
    return index.touching(middle).some((line) => line.kind === 'line' && !isRule(line) && sizeOf(strokeBounds(line)) > 3 * text.size && crosses(line, middle));
  });

/** The two are the same mark, as they are drawn or turned: the same lines in the same colour, and the same in them and beside them. */
export const sameMark = (a: LegendMark, b: LegendMark, params: MarkParams, turn: Turn = 0) =>
  a.color === b.color && a.letters === b.letters && a.fill === b.fill && a.beside === b.beside && sameShape(a, b, params, turn);

/** The marks the sheet itself says of what they are, from the top down. */
export function legendOf(sheet: MarkSheet, params: MarkParams): LegendMark[] {
  if (!sheet.texts.some(({ text }) => isWorded(text))) return [];
  const index = indexLines(sheet.lines);
  const alone = clusters(sheet.lines, params).filter((shape) => !isBracket(shape) && !isFlat(shape) && standsAlone(shape, index, params));
  alone.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const entries = alone.flatMap((shape): Entry[] => {
    const row = rowOf(shape, index);
    const said = row ? inRow(shape, row, sheet, alone, index) : besideIt(shape, sheet.texts, alone);
    const color = shape.lines[0]!.color;
    return said && shape.lines.every((line) => line.color === color) ? [{ ...shape, ...insideOf(shape.box, sheet), ...said, color, row }] : [];
  });
  const read = goneOn(entries, sheet.texts).filter((entry) => entry.words.some(isWorded) && entry.words.join('').length <= params.words && !isStruck(entry, index));
  // One of several, one below the other: each another mark, each with words of its own.
  const isListed = (entry: Entry) =>
    read.some((other) => {
      if (other === entry || other.words.join() === entry.words.join()) return false;
      const [a, b] = [middleOf(entry.box), middleOf(other.box)];
      const size = Math.max(sizeOf(entry.box), sizeOf(other.box));
      if (Math.abs(a.x - b.x) > 0.5 * size || Math.abs(a.y - b.y) > params.rows || Math.abs(a.y - b.y) < 0.5 * size) return false;
      const isFlush = entry.row && other.row ? Math.abs(entry.row.right - other.row.right) < 1 && Math.abs(entry.row.left - other.row.left) < 1 : !entry.row && !other.row && Math.abs(entry.flush - other.flush) <= 0.5 * size;
      return isFlush && !sameMark(entry, other, params);
    });
  const listed = read.filter(isListed);
  const sure = listed.filter((entry) => listed.every((other) => other === entry || other.words.join() === entry.words.join() || !sameMark(entry, other, params)));
  return sure.map(({ lines, box, letters, fill, color, beside, words }) => ({ lines, box, letters, fill, color, beside, words }));
}
