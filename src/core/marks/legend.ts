import { containsPoint, liesIn, type Point, type Rect } from '../geometry';
import type { TextEntity } from '../normalize';
import type { MarkParams } from '../params';
import { Grid } from '../planar';
import { strokeBounds, type StrokeEntity } from '../strokes';
import { joinText } from '../tables/grid';
import { titleRank } from './title';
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
  /** The lines round it, 4 numbers a line and 8 a curve; none for one that is only told by where it is. */
  outline?: readonly (readonly number[])[];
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
  /** It has no lines, and is only filled: its lines are those round what is. */
  solid?: true;
  /** It is a character, and has no lines at all: ◎ of a font. It is in `letters`. */
  glyph?: true;
  /** The letters written small beside it, which are part of it as well: WP beside a socket that is waterproof. */
  beside: string;
  /** What the sheet says it is: the cells of its row, or the words beside it. */
  words: string[];
  /** It is another sheet of the set that says so: how large the marks of that are drawn on this one, and with how wide a pen, against the legend. */
  elsewhere?: { scale: number; ratio: number };
}

const isLevel = ({ angle }: TextEntity) => Math.abs(angle) < 1;
const isAcross = ({ kind, pts }: StrokeEntity) => kind === 'line' && Math.abs(pts[1]! - pts[3]!) < 0.3;
const isDown = ({ kind, pts }: StrokeEntity) => kind === 'line' && Math.abs(pts[0]! - pts[2]!) < 0.3;
const isRule = (line: StrokeEntity) => isAcross(line) || isDown(line);
const wordless = (text: string) => text.replace(/\s/gu, '');
/** Few letters or figures, as they are written in a mark or beside it. */
const isTag = ({ text }: TextEntity) => [...wordless(text)].length <= 4;

/** Written twice at one place, to look bold, it is one text. */
function onceEach(texts: readonly TextEntity[]): TextEntity[] {
  const seen = new Map<string, TextEntity[]>();
  return texts.filter((text) => {
    const same = seen.get(text.text) ?? [];
    if (same.some(({ bbox, size }) => Math.abs(bbox.x - text.bbox.x) < 0.3 * size && Math.abs(bbox.y - text.bbox.y) < 0.3 * size)) return false;
    seen.set(text.text, [...same, text]);
    return true;
  });
}

/** Characters that are shapes, as marks are: ◎ ▲ ⊗ ☆. A ※ or a + is none. */
export const isGlyph = (text: string) => /^[\u25A0-\u25FF\u2605\u2606\u2295-\u229B\u3007\u2B24\u2B55]$/u.test(text.trim());

/** What is in a mark that is drawn in `box`. */
export function insideOf(box: Rect, sheet: Pick<MarkSheet, 'texts' | 'fills'>): Inside {
  // A text that only begins or ends in it is written in it as well: ⑤ of 「⑤．施工」.
  const core = { x: box.x + 0.35 * box.width, y: box.y + 0.35 * box.height, width: 0.3 * box.width, height: 0.3 * box.height };
  const letters = onceEach(sheet.texts.filter((text) => containsPoint(box, middleOf(text.bbox)) || overlap(text.bbox, core)));
  letters.sort((a, b) => a.bbox.x - b.bbox.x);
  const area = box.width * box.height;
  const fills = sheet.fills.filter((fill) => containsPoint(box, middleOf(fill.box)) && sizeOf(fill.box) <= 1.1 * sizeOf(box) && fill.box.width * fill.box.height >= 0.05 * area);
  return { letters: letters.map(({ text }) => wordless(text)).join(''), fill: [...new Set(fills.map(({ color }) => color))].sort().join() };
}

/** What is written so near to a mark, a share of its size, is written beside it. */
export const BESIDE = 0.6;

/** The few letters written right beside a mark, each text by itself. */
export function tagsBeside(box: Rect, texts: readonly TextEntity[]): string[] {
  const reach = BESIDE * sizeOf(box);
  const around = { x: box.x - reach, y: box.y - reach, width: box.width + 2 * reach, height: box.height + 2 * reach };
  return texts.filter((text) => isTag(text) && overlap(text.bbox, around) && !containsPoint(box, middleOf(text.bbox))).map(({ text }) => wordless(text));
}

/** Lines that touch one another, each group as large as a mark at most. */
function groupsOf(lines: readonly StrokeEntity[], params: MarkParams): Shape[] {
  const most = params.size[1];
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
  return [...groups.values()].filter((group) => group.length <= params.lines).map(shapeOf).filter(({ box }) => sizeOf(box) <= most);
}

/** Enough lines for a mark, and as large as one. */
const isMarkLike = ({ lines, box }: Shape, { size: [least] }: MarkParams) => lines.length >= (lines[0]!.kind === 'curve' ? 2 : 3) && sizeOf(box) >= least && Math.min(box.width, box.height) >= least / 2;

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

/** The lines that are drawn through it or right beside it, but for the rules of a table. */
function closeTo({ box, lines }: Shape, index: LineIndex, params: MarkParams): StrokeEntity[] {
  const own = new Set(lines);
  const clear = Math.max(1, params.clear * sizeOf(box));
  const around = { x: box.x - clear, y: box.y - clear, width: box.width + 2 * clear, height: box.height + 2 * clear };
  return index.touching(around).filter((line) => !own.has(line) && crosses(line, isRule(line) ? box : around));
}

/**
 * The marks that stand by themselves. What a mark is drawn with need not touch
 * all of it: the two bars in a socket, the cross in a box. So what is drawn
 * close to some lines is taken with them, until nothing is.
 */
function standing(sheet: MarkSheet, index: LineIndex, params: MarkParams): Shape[] {
  const groups = groupsOf(sheet.lines, params);
  const groupOf = new Map(groups.flatMap((group) => group.lines.map((line) => [line, group] as const)));
  const seen = new Set<StrokeEntity>();
  const isWhole = (shape: Shape) => isMarkLike(shape, params) && !isBracket(shape) && !isFlat(shape);
  return groups.flatMap((group) => {
    let shape = group;
    for (;;) {
      const close = closeTo(shape, index, params);
      if (close.length === 0) break;
      const more = new Set(close.map((line) => groupOf.get(line)));
      if (more.has(undefined)) return [];
      shape = shapeOf([...shape.lines, ...[...more].flatMap((one) => one!.lines)]);
      if (sizeOf(shape.box) > params.size[1] || shape.lines.length > params.lines) return [];
    }
    // The same one is come to from each of its parts.
    if (shape !== group && shape.lines.some((line) => seen.has(line))) return [];
    if (!isWhole(shape)) return [];
    if (shape !== group) for (const line of shape.lines) seen.add(line);
    return [shape];
  });
}

/** The areas that are filled and have no lines, and nothing close to them: ● and ▼. */
function solids(sheet: MarkSheet, index: LineIndex, params: MarkParams): (Shape & { color: string })[] {
  const [least, most] = params.size;
  const fills = new Grid<Fill>(4 * 8);
  for (const fill of sheet.fills) fills.insert(fill.box, fill);
  return sheet.fills.flatMap((fill) => {
    const shape = solidOf(fill);
    if (!shape || sizeOf(fill.box) < least || sizeOf(fill.box) > most || Math.min(fill.box.width, fill.box.height) < least / 2) return [];
    const { x, y, width, height } = fill.box;
    const clear = Math.max(1, params.clear * sizeOf(fill.box));
    const around = { x: x - clear, y: y - clear, width: width + 2 * clear, height: height + 2 * clear };
    if (closeTo(shape, index, params).length > 0 || fills.query(around).some((other) => other !== fill && overlap(other.box, around))) return [];
    return [{ ...shape, color: fill.color }];
  });
}

/** A filled area by the lines round it; null where those are not known. */
export function solidOf({ box, color, outline }: Fill): Shape | null {
  if (!outline || outline.length === 0) return null;
  // As lines are written: from left to right, and one that goes straight down from its top.
  const lines = outline
    .filter((pts) => pts.length === 4 || pts.length === 8)
    .map((pts): StrokeEntity => ({ kind: pts.length === 4 ? 'line' : 'curve', pts: [...pts], width: 0, color }))
    .filter(({ kind, pts }) => kind === 'curve' || Math.hypot(pts[2]! - pts[0]!, pts[3]! - pts[1]!) > 0.01);
  return lines.length === 0 ? null : { lines, box };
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

/** Two rows of one table: as wide, and its side goes on from one to the other. Boxes one below the other are none. */
function isOneTable(a: Row, b: Row, index: LineIndex): boolean {
  if (Math.abs(a.right - b.right) >= 1 || Math.abs(a.left - b.left) >= 1) return false;
  const [upper, lower] = a.top < b.top ? [a, b] : [b, a];
  const hasSide = (y: number) => index.touching({ x: a.left - 1, y, width: 2, height: 0 }).some(isDown);
  return lower.top - upper.foot < 1 || !hasSide((upper.top + upper.foot) / 2) || hasSide((upper.foot + lower.top) / 2);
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

/** As the one above it: that says nothing by itself. */
const isAsAbove = (text: string) => /^(?:同上|〃|ditto\b)/iu.test(text);
const isAllAsAbove = (text: string) => /^(?:同上|〃|ditto)[.。]?$/iu.test(wordless(text));

/** Letters or figures that stand in a mark, and are no word: D of Ⓓ. */
const isLettered = (text: TextEntity) => isTag(text) && !/\p{Script=Han}/u.test(text.text);

/** From where to where a column of a table goes. */
type Column = readonly [left: number, right: number];

/** The columns between the rules of a row. */
const columnsOf = ({ left, right, parts }: Row): Column[] => {
  const edges = [left, ...parts, right];
  return edges.slice(1).map((edge, n) => [edges[n]!, edge]);
};
const isSameColumn = (a: Column, b: Column) => Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 1;

/** A cell with something drawn in it and no words, but for letters that are part of that. */
function isDrawnIn([left, right]: Column, { top, foot }: Row, written: readonly TextEntity[], sheet: MarkSheet, index: LineIndex): boolean {
  const within = { x: left, y: top, width: right - left, height: foot - top };
  if (!written.every((text) => !containsPoint(within, middleOf(text.bbox)) || isLettered(text))) return false;
  // A stroke from corner to corner leaves it empty.
  return index.touching(within).some((line) => liesIn(within, line.pts, line.kind === 'curve' ? 0.5 : -1)) || sheet.fills.some((fill) => containsPoint(within, middleOf(fill.box)));
}

/** The columns of the tables that have marks in them, told by all their rows together: one row alone may have a note there. */
function markColumns(rows: readonly (Row | null)[], sheet: MarkSheet, index: LineIndex): Column[] {
  const seen: Row[] = [];
  const columns: { column: Column; count: number }[] = [];
  for (const row of rows) {
    if (!row || seen.some((one) => Math.abs(one.top - row.top) < 1 && Math.abs(one.left - row.left) < 1)) continue;
    seen.push(row);
    const all = columnsOf(row);
    if (all.length < 3) continue;
    const inside = { x: row.left, y: row.top, width: row.right - row.left, height: row.foot - row.top };
    const written = sheet.texts.filter((text) => isLevel(text) && containsPoint(inside, middleOf(text.bbox)));
    if (written.length === 0) continue;
    for (const column of all) {
      if (!isDrawnIn(column, row, written, sheet, index)) continue;
      const known = columns.find((one) => isSameColumn(one.column, column));
      if (known) known.count++;
      else columns.push({ column, count: 1 });
    }
  }
  return columns.filter(({ count }) => count > 1).map(({ column }) => column);
}

interface Said {
  words: string[];
  beside: string;
  /** Where its words begin, to see whether they are set flush with those above and below. */
  flush: number;
  /** The texts that are its words. */
  own: readonly TextEntity[];
  /** Of the row of a table: the column each of its words is in. */
  columns?: readonly number[];
}

interface Entry extends LegendMark, Said {
  row: Row | null;
}

/** A mark in a row of a table: every cell of the row up to the next mark. */
function inRow(shape: Shape, row: Row, sheet: MarkSheet, others: readonly Shape[], ofMarks: readonly Column[], index: LineIndex): Said | null {
  const { box } = shape;
  const { x } = middleOf(box);
  const inside = { x: row.left, y: row.top, width: row.right - row.left, height: row.foot - row.top };
  const cellOf = (at: number) => row.parts.filter((part) => part <= at).length;
  const own = cellOf(x);
  const isThere = (point: Point) => containsPoint(inside, point) && !containsPoint(box, point);
  const written = sheet.texts.filter((text) => isLevel(text) && isThere(middleOf(text.bbox)));
  if (written.length === 0) return null;
  const all = columnsOf(row);
  // A cell with something drawn in it and no words is that of another mark, whether that was made out as one or not.
  const marked = new Set(others.map((other) => middleOf(other.box)).filter((at) => containsPoint(inside, at)).map((at) => cellOf(at.x)));
  const isMarks = all.map((column, cell) => marked.has(cell) || ofMarks.some((one) => isSameColumn(one, column)) || isDrawnIn(column, row, written, sheet, index));
  let last = own;
  while (last + 1 < all.length && !isMarks[last + 1]) last++;
  let first = own;
  while (first > 0 && !isMarks[first - 1]) first--;
  // What is at its left belongs to it where no other mark is there, or where nothing is at its right: a mark on either side of its name.
  // Of a table that ends with marks each has its name before it.
  const isBefore = first < own && (last === own || (isMarks.at(-1)! && !isMarks[0]));
  const left = first === 0 || isBefore ? all[first]![0] : all[own]![0];
  const right = isBefore ? all[own]![1] : all[last]![1];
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
  const columns: number[] = [];
  const words = [...cells]
    .sort(([a], [b]) => a - b)
    .flatMap(([cell, list]) => {
      // A rule between two lines of it makes two cells of it.
      const parted: TextEntity[][][] = [];
      for (const line of linesOf(list)) {
        const last = parted.at(-1)?.at(-1)?.[0];
        const [from, to] = [last ? middleOf(last.bbox).y : 0, middleOf(line[0]!.bbox).y];
        const isRuledOff = !last || index.touching({ x: Math.max(last.bbox.x, line[0]!.bbox.x) + 0.5, y: from, width: 0, height: to - from }).some((one) => isAcross(one) && one.pts[2]! - one.pts[0]! > 3 * line[0]!.size);
        if (isRuledOff) parted.push([line]);
        else parted.at(-1)!.push(line);
      }
      columns.push(...parted.map(() => cell));
      return parted.map(asRead);
    });
  if (words.length === 0) return null;
  return { words, columns, beside: isTagged ? tags.map(({ text }) => wordless(text)).join('') : '', flush: Math.min(...[...cells.values()].flat().map(({ bbox }) => bbox.x)), own: [...cells.values()].flat() };
}

/** What a row says is as in the one above, in the words of that. */
function asAbove(entries: readonly Entry[]): Entry[] {
  const read: Entry[] = [];
  // From the top down, so that the one above is known already.
  for (const entry of entries) {
    const { row, columns, words } = entry;
    if (!row || !columns || !words.some(isAllAsAbove)) {
      read.push(entry);
      continue;
    }
    const above = read.find((one) => one.row && Math.abs(one.row.foot - row.top) < 1 && Math.abs(one.row.left - row.left) < 1 && Math.abs(middleOf(one.box).x - middleOf(entry.box).x) < sizeOf(entry.box));
    const said = (n: number) => above?.words[above.columns?.indexOf(columns[n]!) ?? -1];
    read.push({ ...entry, words: words.map((text, n) => (isAllAsAbove(text) ? (said(n) ?? text) : text)) });
  }
  // One that is all as the one above says nothing of what is other in it.
  return read.filter((_, n) => !entries[n]!.columns || !entries[n]!.words.every(isAllAsAbove));
}

/** A mark with no rules around it, but for a frame that goes round several: the words on its line, right after it. */
function besideIt(shape: Shape, sheetTexts: readonly TextEntity[], others: readonly Shape[], isIn: (text: TextEntity) => boolean, frame: Row | null = null): Said | null {
  const { box } = shape;
  const texts = frame ? sheetTexts.filter(({ bbox }) => containsPoint({ x: frame.left, y: frame.top, width: frame.right - frame.left, height: frame.foot - frame.top }, middleOf(bbox))) : sheetTexts;
  const { y } = middleOf(box);
  const right = box.x + box.width;
  const onLine = texts
    .filter((text) => isLevel(text) && text.bbox.x >= right - 0.5 && Math.abs(middleOf(text.bbox).y - y) <= Math.max(0.5 * box.height, 0.75 * text.size))
    .sort((a, b) => a.bbox.x - b.bbox.x);
  const first = onLine[0];
  // What is written in another mark is part of that.
  if (!first || isIn(first)) return null;
  const isParted = frame?.parts.some((part) => part > right - 0.5 && part < first.bbox.x + 0.5);
  if (!isParted && first.bbox.x - right > Math.max(4 * sizeOf(box), 5 * first.size)) return null;
  // Another mark before the words: they are that one's.
  if (others.some((other) => containsPoint({ x: right, y: y - 0.5 * box.height, width: first.bbox.x - right, height: box.height }, middleOf(other.box)))) return null;
  // Letters right beside it are part of it where what it is comes after them.
  const next = onLine.find((text) => text !== first && text.bbox.x - first.bbox.x - first.bbox.width > first.size && Math.abs(middleOf(text.bbox).y - y) < text.size);
  if (next && isTag(first) && !/\p{Script=Han}/u.test(first.text) && !isIn(next)) {
    const rest = besideIt({ box: { ...box, width: next.bbox.x - 1 - box.x }, lines: [] }, texts, others, isIn, frame);
    if (!rest || first.bbox.x - right <= Math.max(BESIDE * sizeOf(box), 0.8 * first.size)) return rest && { ...rest, beside: wordless(first.text) };
    return { ...rest, words: [`${first.text} ${rest.words[0]!}`, ...rest.words.slice(1)] };
  }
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

/** The words of a legend with no rules go on below where the next line is no other mark's, whether that was made out or not. */
function goneOn(entries: readonly Entry[], { texts, fills }: MarkSheet, index: LineIndex): Entry[] {
  const isMarked = ({ box, lines }: Entry, { bbox }: TextEntity) => {
    const own = new Set(lines);
    const before = { x: box.x, y: bbox.y, width: bbox.x - 1 - box.x, height: bbox.height };
    return index.touching(before).some((line) => !own.has(line) && !isDown(line) && liesIn(before, line.pts, 0.5 * bbox.height)) || fills.some((fill) => containsPoint(before, middleOf(fill.box)) && !overlap(fill.box, box));
  };
  const taken = new Set(entries.flatMap(({ own }) => own));
  return entries.map((entry) => {
    if (entry.row) return entry;
    const own = [...entry.own];
    for (;;) {
      const last = own.reduce((low, text) => (text.bbox.y > low.bbox.y ? text : low));
      const next = texts.find((text) => !taken.has(text) && isLevel(text) && Math.abs(text.bbox.x - entry.flush) < 0.5 * text.size && Math.abs(text.size - last.size) < 0.1 * last.size && text.bbox.y > last.bbox.y + 0.5 * last.size && text.bbox.y - last.bbox.y <= 1.8 * last.size);
      if (!next || isMarked(entry, next)) break;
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
  a.solid === b.solid && a.glyph === b.glyph && a.color === b.color && a.letters === b.letters && a.fill === b.fill && a.beside === b.beside && (a.glyph === true || sameShape(a, b, params, turn));

/** Of a mark and what stands in it the mark; but of a box drawn round several, each with words of its own, those. */
function outermost(entries: readonly Entry[]): Entry[] {
  const holds = (outer: Entry, inner: Entry) => outer !== inner && outer.lines.length > inner.lines.length && liesIn(outer.box, [inner.box.x, inner.box.y, inner.box.x + inner.box.width, inner.box.y + inner.box.height], 0.01);
  const left = entries.filter((outer) => new Set(entries.filter((inner) => holds(outer, inner)).map(({ words }) => words.join())).size < 2);
  return left.filter((inner) => !left.some((outer) => holds(outer, inner)));
}

/** How many of it there are: nothing but a number, with or without what one counts by. */
const COUNT = /^\d+\s*(?:個|台|本|枚|組|式|灯|箇所|ヶ所|か所|カ所|个|只|套|盏|盞|組|樘|支|處|处|ea\.?|pcs?\.?|nos?\.?|units?|stk\.?|stück|st\.?|u\.?)?$/iu;

/** A count changes with every mark that comes or goes, and is no name: left out, unless without it two marks are called the same that were not. */
function uncounted(entries: readonly Entry[]): readonly Entry[] {
  const left = entries.map((entry) => ({ ...entry, words: entry.words.filter((word) => !COUNT.test(word.normalize('NFKC').trim())) }));
  const calls = (all: readonly Entry[]) => new Set(all.map(({ words }) => words.join('|'))).size;
  return left.every(({ words }) => words.some(isWorded)) && calls(left) === calls(entries) ? left : entries;
}

/** The marks the sheet itself says of what they are, from the top down. */
export function legendOf(given: MarkSheet, params: MarkParams): LegendMark[] {
  if (!given.texts.some(({ text }) => isWorded(text))) return [];
  const sheet = { ...given, texts: onceEach(given.texts) };
  const index = indexLines(sheet.lines);
  const drawn = standing(sheet, index, params);
  const alone: (Shape & { solid?: true; glyph?: true; color: string })[] = [...drawn.map((shape) => ({ ...shape, color: shape.lines[0]!.color })), ...solids(sheet, index, params).map((shape) => ({ ...shape, solid: true as const }))];
  const isInOne = (at: Point) => alone.some(({ box }) => containsPoint(box, at));
  alone.push(...sheet.texts.filter((text) => isGlyph(text.text) && !isInOne(middleOf(text.bbox))).map(({ bbox }) => ({ lines: [], box: bbox, color: '', glyph: true as const })));
  alone.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const isIn = (text: TextEntity) => alone.some(({ box, glyph }) => !glyph && liesIn(box, [text.bbox.x, text.bbox.y, text.bbox.x + text.bbox.width, text.bbox.y + text.bbox.height], 0.5));
  const rows = new Map(alone.map((shape) => [shape, rowOf(shape, index)] as const));
  const ofMarks = markColumns([...rows.values()], sheet, index);
  // A frame that goes round several rows is no row: marks one below the other in it, each with words on its own line.
  // Its words are in it as well, or beside it where it goes round the marks only.
  const inFrame = (shape: Shape, row: Row) => besideIt(shape, sheet.texts, alone, isIn, row) ?? besideIt(shape, sheet.texts, alone, isIn);
  const isFrame = (shape: Shape, row: Row) => {
    const [left, right] = columnsOf(row).find((column) => middleOf(shape.box).x < column[1]) ?? [row.left, row.right];
    const cell = { x: left, y: row.top, width: right - left, height: row.foot - row.top };
    const others = alone.filter(({ box }) => containsPoint(cell, middleOf(box)));
    if (!others.some(({ box }) => box.y > shape.box.y + shape.box.height || box.y + box.height < shape.box.y)) return false;
    return new Set(others.flatMap((other) => inFrame(other, row)?.words.join() ?? [])).size > 1;
  };
  const entries = alone.flatMap((shape): Entry[] => {
    const { color } = shape;
    if (!shape.lines.every((line) => line.color === color)) return [];
    const row = rows.get(shape)!;
    if (row && isFrame(shape, row)) {
      const said = inFrame(shape, row);
      return said ? [{ ...shape, ...insideOf(shape.box, sheet), ...said, row: null }] : [];
    }
    const inTable = row && inRow(shape, row, sheet, alone, ofMarks, index);
    // A box drawn round the mark alone is no row: its words are beside that.
    const isBoxed = row !== null && !inTable && !sheet.texts.some(({ bbox }) => containsPoint({ x: row.left, y: row.top, width: row.right - row.left, height: row.foot - row.top }, middleOf(bbox)) && !containsPoint(shape.box, middleOf(bbox)));
    // A room is no row, though walls go all round it as rules do: its name is under what is in it.
    const isUnder = ({ bbox }: TextEntity) => (bbox.y >= shape.box.y + shape.box.height - 0.5 || bbox.y + bbox.height <= shape.box.y + 0.5) && bbox.x < shape.box.x + shape.box.width && bbox.x + bbox.width > shape.box.x;
    if (inTable && inTable.own.every(isUnder)) return [];
    const said = inTable || (row === null || isBoxed ? besideIt(shape, sheet.texts, alone, isIn) : null);
    return said ? [{ ...shape, ...insideOf(shape.box, sheet), ...said, row: inTable ? row : null }] : [];
  });
  const read = goneOn(asAbove(outermost(entries)), sheet, index).filter((entry) => entry.words.some(isWorded) && !isAsAbove(entry.words[0]!) && entry.words.join('').length <= params.words && !isStruck(entry, index));
  // One of several, one below the other: each another mark, each with words of its own.
  // A legend of two rows is one in a table, or on a sheet that says it has one: the boxes of a diagram have words beside them just so.
  const least = titleRank(sheet.texts) > 0 ? 1 : 2;
  const isListed = (entry: Entry) => {
    let isInTable = false;
    const others = read.filter((other) => {
      if (other === entry || other.words.join() === entry.words.join()) return false;
      const [a, b] = [middleOf(entry.box), middleOf(other.box)];
      const size = Math.max(sizeOf(entry.box), sizeOf(other.box));
      if (Math.abs(a.x - b.x) > 0.5 * size || Math.abs(a.y - b.y) > params.rows || Math.abs(a.y - b.y) < 0.5 * size) return false;
      const isInOne = entry.row !== null && other.row !== null && isOneTable(entry.row, other.row, index);
      const isFlush = isInOne || Math.abs(entry.flush - other.flush) <= 0.5 * size;
      if (!isFlush || sameMark(entry, other, params)) return false;
      isInTable ||= isInOne;
      return true;
    });
    // Two characters before two lines are the signs of a list as well: ■ and □.
    return new Set(others.map(({ words }) => words.join())).size >= (isInTable ? 1 : least) && (!entry.glyph || others.length > 1 || others.some(({ glyph }) => !glyph));
  };
  const listed = read.filter(isListed);
  const sure = listed.filter((entry) => listed.every((other) => other === entry || other.words.join() === entry.words.join() || !sameMark(entry, other, params)));
  return uncounted(sure).map(({ lines, box, letters, fill, color, solid, glyph, beside, words }) => ({ lines, box, letters, fill, color, ...(solid ? { solid } : {}), ...(glyph ? { glyph } : {}), beside, words }));
}
