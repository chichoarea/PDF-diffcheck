import type { StrokeChange } from '../diffStrokes';
import type { TextDiff } from '../diffText';
import type { RawText } from '../engine';
import { flowRuns, isCjk, type FlowRun } from '../flow/runs';
import { center, containsPoint, distance, liesIn, stretchIn, unionRect, type Point, type Rect, type Size } from '../geometry';
import { normalizeTexts, type TextEntity } from '../normalize';
import type { PipelineParams, TableParams } from '../params';
import { Grid, mergeIntervals, subtractIntervals, type Interval } from '../planar';
import { applyRegistration, meanScale, registerRect, unregisterRect, type Registration } from '../registration';
import type { ChangeItem, TableWhere, TextAttrs } from '../report';
import { strokeBounds, type StrokeEntity } from '../strokes';
import type { VisibleStroke } from '../visibility';
import { keyOf, shared } from './align';
import { cutAtRules } from './cut';
import { CELL_SEPARATOR, matchTables, pairTables, readsAsTable, tableItems, type TableItem, type TableMatch } from './compare';
import { findTables, titleOf, type Table, type TableCell } from './grid';
import { wordedColumns } from './names';
import { namedTables, placeOf, tellsNames, type NamedTable } from './place';
import { wholeTables, type Whole } from './whole';

// The tables of two sheets, page against page. Text on a sheet is compared
// where it lies; in a table that is wrong as soon as a row or a column is put
// in or taken out, or a column set wider: everything after it lies where
// something else was, and reads as changed into it. A table both sheets have
// is compared cell by cell, by the names of its rows and columns, as in
// flowing text; one that only one of them has is one thing put in or taken
// out. Their text is not compared by its place as well, nor are their rules
// where these stand elsewhere now.

/** A sheet as it is seen. */
export interface Sheet {
  /** 0-based page in its file. */
  page: number;
  size: Size;
  texts: readonly RawText[];
  strokes: readonly VisibleStroke[];
}

/** One of each: what the old sheet has, and the new one. */
export interface Both<T> {
  old: T;
  new: T;
}

/** A table of both sheets. */
export interface SheetPair extends Both<Whole> {
  match: TableMatch;
}

export interface SheetTables {
  /** Those both sheets have, compared cell by cell. */
  pairs: SheetPair[];
  /** Those only one of them has: put in, or taken out. */
  lone: Both<Table[]>;
  /** The others that name what is in them: their text is compared by its place, under these names. */
  named: Both<NamedTable[]>;
  /** The text in the pairs and the lone ones, which is not compared by its place. */
  aside: Both<ReadonlySet<RawText>>;
}

/** The text of a sheet as its tables count it: Table.runs and TableCell.runs are indices into it. */
const runsOf = (sheet: Sheet) => sheet.texts.filter((text) => text.str !== '');

/** A header over one row, every cell of it filled in and every column named: too little to tell it from labels beside what they say. */
const oneRow = ({ table, names }: Whole) =>
  table.head > 0 &&
  table.rows - table.head === 1 &&
  table.columns >= 3 &&
  table.cells.every((cell) => cell.text !== '') &&
  names.columns.every((path) => path.length > 0) &&
  wordedColumns(names) * 2 >= table.columns;

/** Where the rules of a table stand, across it and down it; over its title too. */
const rulesOf = (table: Table) => {
  const ys = table.drawn?.ys ?? table.bounds;
  return { xs: table.drawn?.xs ?? table.edges, ys: table.titled ? [table.box.y, ...ys] : ys };
};

/** The rules of a table at another place, where its box is `there`. */
function rulesAt(table: Table, there: Rect): { xs: number[]; ys: number[] } {
  const { box } = table;
  const { xs, ys } = rulesOf(table);
  return {
    xs: xs.map((v) => there.x + ((v - box.x) * there.width) / box.width),
    ys: ys.map((v) => there.y + ((v - box.y) * there.height) / box.height),
  };
}

const centerIn = (box: Rect, text: { bbox: Rect }) => containsPoint(box, center(text.bbox));

/** A place of a table that holds text and that no rule parts, though its text may part it into more cells. */
interface Place {
  box: Rect;
  /** The text in it, as Table.runs counts it. */
  runs: readonly number[];
}

function placesOf(table: Table): Place[] {
  const { drawn } = table;
  if (!drawn) return table.cells.filter((cell) => cell.text !== '');
  const { xs, ys, regions } = drawn;
  return regions
    .filter((region) => region.runs.length > 0)
    .map(({ c0, c1, r0, r1, runs }) => ({
      box: { x: xs[c0]!, y: ys[r0]!, width: xs[c1 + 1]! - xs[c0]!, height: ys[r1 + 1]! - ys[r0]! },
      runs: runs.map(({ run }) => run),
    }));
}

/** A measured area, as rooms are given theirs (「45.20 m²」, 「8帖」): NFKC has made m2 of ㎡. */
const AREA = /[\d.,]*\d ?(?:m ?[2²]|sq\.? ?(?:ft|m)\.?|sf|帖|畳|坪|平米|平方米)(?![\p{L}\p{N}])/iu;

/** Whether a place gives a name and an area, as a room does; a cell of a list of areas gives the one or the other. */
function tellsArea({ runs }: Place, texts: readonly FlowRun[]): boolean {
  const said = runs.map((run) => texts[run]!.text).join(' ');
  return AREA.test(said) && /\p{L}/u.test(said.replace(AREA, ''));
}

/** Whether a place has much room all round its text: a room of a plan has, a cell of a table is no higher than what it says takes, or no wider. */
function isRoomy({ box, runs }: Place, texts: readonly FlowRun[], params: TableParams): boolean {
  const said = runs.map((run) => texts[run]!);
  if (said.length === 0) return false;
  const ink = said.map((text) => text.bbox).reduce(unionRect);
  const size = said.map((text) => text.size).sort((a, b) => a - b)[said.length >> 1]!;
  return box.height - ink.height > params.roomHigh * size && box.width - ink.width > params.roomWide * size;
}

/**
 * Whether a line runs through a place, in at a side of it or out: a pipe goes
 * through the walls. Not one from edge to edge of the whole table, which
 * crosses it out.
 */
function runsThrough({ box }: Place, table: Table, pts: readonly number[], params: TableParams): boolean {
  const [a, b] = [{ x: pts[0]!, y: pts[1]! }, { x: pts[2]!, y: pts[3]! }];
  const inner = (rect: Rect, by: number): Rect => ({ x: rect.x + by, y: rect.y + by, width: rect.width - 2 * by, height: rect.height - 2 * by });
  const [inside, middle] = [inner(box, params.join), inner(table.box, params.minCell)];
  if (inside.width <= 0 || inside.height <= 0) return false;
  if (!containsPoint(middle, a) && !containsPoint(middle, b)) return false;
  const length = distance(a, b);
  const stretch = stretchIn(inside, a, (b.x - a.x) / length, (b.y - a.y) / length);
  return stretch !== null && Math.min(stretch[1], length) - Math.max(stretch[0], 0) >= params.minRule;
}

/**
 * The grids of a sheet that are tables on it, not of the drawing itself: the
 * rooms of a plan say what they are, as the cells of a table do, but in most
 * of them something is drawn as well (a door, a line to what is named). In a
 * table, also one of symbols or sections, most places that say something only
 * say it. A level line is nothing drawn (one under a text, a rule that goes
 * part of the way), nor are the dots of a dotted rule.
 *
 * Where less is drawn, rooms still tell by the room there is round their
 * names, and by what goes through their walls. A table may have high rows, or
 * a line through some of its cells, but the names in its header are set close:
 * they are asked by themselves too. At a small scale rooms are no larger than
 * what is written in them, but then it is their names and areas as a rule, and
 * no column is named so.
 */
function tablesAmong(grids: readonly Table[], texts: readonly FlowRun[], strokes: readonly VisibleStroke[], params: TableParams): Table[] {
  const asked = grids.map((table) => ({ table, places: placesOf(table), drawn: new Set<Place>(), crossed: new Set<Place>() }));
  const slack = params.straight;
  for (const { kind, pts } of strokes) {
    const [x, y] = [pts[0]!, pts[1]!];
    if (kind === 'line') {
      const [across, down] = [Math.abs(pts[2]! - x), Math.abs(pts[3]! - y)];
      if (down <= slack || (across <= slack && down < params.minRule)) continue;
    }
    const ends = [{ x, y }, { x: pts.at(-2)!, y: pts.at(-1)! }];
    for (const { table, places, drawn, crossed } of asked) {
      if (!ends.some((end) => containsPoint(table.box, end, slack))) continue;
      const place = places.find((one) => liesIn(one.box, pts, slack));
      if (place) {
        if (!drawn.has(place) && !isRuleOf(table, pts, params)) drawn.add(place);
      } else if (kind === 'line' && !isRuleOf(table, pts, params)) {
        for (const one of places) if (!crossed.has(one) && runsThrough(one, table, pts, params)) crossed.add(one);
      }
    }
  }
  const most = (places: readonly Place[], are: (place: Place) => boolean) => places.filter(are).length > params.drawnShare * places.length;
  return asked
    .filter(({ table, places, drawn, crossed }) => {
      if (most(places, (place) => drawn.has(place))) return false;
      const names = table.cells.filter((cell) => cell.row < table.head && cell.text !== '').map((cell) => center(cell.box));
      const header = places.filter(({ box }) => names.some((name) => containsPoint(box, name)));
      const isRoom = (place: Place) => drawn.has(place) || crossed.has(place) || isRoomy(place, texts, params) || tellsArea(place, texts);
      return !most(places, isRoom) || (header.length > 0 && !most(header, isRoom));
    })
    .map(({ table }) => table);
}

/**
 * Whether a table is on the other sheet still, though it reads otherwise
 * there: half its rules at least stand there, at `at` (its box there) or
 * where it is on its own sheet, and either little text is in them (it is
 * drawn as lines, or a picture), or they part another table row by row and
 * column by column just so.
 */
function stillThere(table: Table, own: readonly RawText[], at: Rect, other: { sheet: Sheet; tables: readonly Table[] }, params: TableParams): boolean {
  const length = (texts: readonly RawText[]) => texts.reduce((sum, text) => sum + keyOf(text.str).length, 0);
  return [at, table.box].some((there) => {
    const { xs, ys } = rulesAt(table, there);
    const near = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, n) => Math.abs(v - b[n]!) <= params.join);
    const same = other.tables.some((one) => {
      const rules = rulesOf(one);
      return one.rows === table.rows && one.columns === table.columns && near(xs, rules.xs) && near(ys, rules.ys);
    });
    if (same) return true;
    if (length(other.sheet.texts.filter((text) => centerIn(there, text))) * 2 >= length(own)) return false;
    /** How much of a rule at `where`, from `from` to `to`, has a line along it: `across` of the line, then along it. */
    const covered = (where: number, from: number, to: number, level: boolean) => {
      const pieces: [number, number][] = [];
      for (const { kind, pts } of other.sheet.strokes) {
        if (kind !== 'line') continue;
        const [a0, l0, a1, l1] = level ? [pts[1]!, pts[0]!, pts[3]!, pts[2]!] : [pts[0]!, pts[1]!, pts[2]!, pts[3]!];
        if (Math.abs(a0 - where) > params.join || Math.abs(a1 - where) > params.join) continue;
        const [start, end] = [Math.max(from, Math.min(l0, l1)), Math.min(to, Math.max(l0, l1))];
        if (start < end) pieces.push([start, end]);
      }
      return mergeIntervals(pieces, 0).reduce((sum, [start, end]) => sum + end - start, 0) * 2 >= to - from;
    };
    const standing =
      ys.filter((v) => covered(v, there.x, there.x + there.width, true)).length +
      xs.filter((v) => covered(v, there.y, there.y + there.height, false)).length;
    return standing * 2 >= xs.length + ys.length;
  });
}

/** What is read of two sheets before it is known how one lies on the other. */
export interface SheetsRead {
  /**
   * Each sheet, its text as its tables count it, and these. A text that goes
   * on from one cell of a table into the next is two there (see cutAtRules):
   * what is compared from here on is this sheet, not the one given.
   */
  sheets: Both<{ sheet: Sheet; runs: readonly RawText[]; tables: readonly Table[] }>;
  pairs: SheetPair[];
}

/**
 * The tables of the two sheets, and which of them are compared cell by cell:
 * those both have (see pairTables), where one of the two at least names what
 * is in it. A table of one row under its header only where a row or a column
 * more or less puts its cells elsewhere: labels beside what they say look the
 * same (「材質」 「FCD700」 「内圧」 「0.4MPa」), and their names are not those
 * of rows and columns.
 */
export function readSheets(older: Sheet, newer: Sheet, params: PipelineParams): SheetsRead {
  const tablesOn = (sheet: Sheet) => {
    const texts = flowRuns(runsOf(sheet), sheet.page);
    const grids = findTables(sheet.strokes, texts, sheet.page, sheet.size, params.tables, true);
    return tablesAmong(grids, texts, sheet.strokes, params.tables);
  };
  const read = (given: Sheet) => {
    const found = tablesOn(given);
    const texts = cutAtRules(given.texts, found, params.tables);
    const sheet = texts ? { ...given, texts } : given;
    const tables = texts ? tablesOn(sheet) : found;
    return { sheet, runs: runsOf(sheet), tables, wholes: wholeTables(tables, params.tables).filter(readsAsTable) };
  };
  const sheets = { old: read(older), new: read(newer) };
  const pairs: SheetPair[] = [];
  for (const [i, j] of pairTables(sheets.old.wholes, sheets.new.wholes, params.tables)) {
    const [a, b] = [sheets.old.wholes[i]!, sheets.new.wholes[j]!];
    const sameShape = a.table.rows === b.table.rows && a.table.columns === b.table.columns;
    if (!tellsNames(a) && !tellsNames(b) && (sameShape || !(oneRow(a) || oneRow(b)))) continue;
    pairs.push({ old: a, new: b, match: matchTables(a, b, params.tables) });
  }
  return { sheets, pairs };
}

/** The text of a sheet that is in none of these tables. */
function outside({ runs }: SheetsRead['sheets']['old'], tables: Iterable<Table>): RawText[] {
  const taken = new Set([...tables].flatMap((table) => table.runs));
  return runs.filter((_, run) => !taken.has(run));
}

/** The text beside the tables that are compared cell by cell. */
export const textBeside = ({ sheets, pairs }: SheetsRead): Both<RawText[]> => ({
  old: outside(sheets.old, pairs.flatMap((pair) => pair.old.parts)),
  new: outside(sheets.new, pairs.flatMap((pair) => pair.new.parts)),
});

/** The lines of a sheet beside those tables. */
export const linesBeside = <T extends { pts: readonly number[] }>({ pairs }: SheetsRead, side: 'old' | 'new', lines: readonly T[], params: TableParams): T[] =>
  lines.filter(({ pts }) => !pairs.some((pair) => pair[side].parts.some((table) => liesIn(table.box, pts, params.minCell))));

/**
 * How each table of the two sheets is compared: cell by cell (see
 * readSheets); or as a whole, one that names what is in it and has no
 * counterpart, unless it is on the other sheet all the same: (mostly) the
 * same text outside its tables (the table without some of its rules), or its
 * rules where they were (see stillThere). That one is compared by its place.
 */
export function tablesOfSheets(read: SheetsRead, registration: Registration, params: PipelineParams): SheetTables {
  const { sheets, pairs } = read;
  const inPairs = { old: new Set(pairs.flatMap((pair) => pair.old.parts)), new: new Set(pairs.flatMap((pair) => pair.new.parts)) };
  const besides = textBeside(read);
  const words = (texts: readonly RawText[]) => normalizeTexts(texts, params.normalize).map((text) => keyOf(text.text));
  const others = (side: 'old' | 'new') => {
    const { runs, tables } = sheets[side];
    const across = side === 'old' ? 'new' : 'old';
    const there = words(besides[across]);
    const [lone, named]: [Table[], NamedTable[]] = [[], []];
    for (const table of namedTables(tables.filter((one) => !inPairs[side].has(one)))) {
      const own = table.table.runs.map((run) => runs[run]!);
      const mine = words(own);
      const { box } = table.table;
      const at = side === 'old' ? registerRect(registration, box) : unregisterRect(registration, box);
      const other = sheets[across];
      if (shared(mine, there) >= params.tables.pairShare * mine.length || stillThere(table.table, own, at, other, params.tables)) named.push(table);
      else lone.push(table.table);
    }
    return { lone, named };
  };
  const rest = { old: others('old'), new: others('new') };
  const aside = (side: 'old' | 'new') => {
    const free = new Set(outside(sheets[side], [...inPairs[side], ...rest[side].lone]));
    return new Set(sheets[side].runs.filter((text) => !free.has(text)));
  };
  return {
    pairs,
    lone: { old: rest.old.lone, new: rest.new.lone },
    named: { old: rest.old.named, new: rest.new.named },
    aside: { old: aside('old'), new: aside('new') },
  };
}

const around = (boxes: readonly Rect[]) => boxes.reduce(unionRect);

/** An item for the list, but for what the page gives it; and where on the new sheet it is, or would be. */
export type SheetItem = Omit<ChangeItem, 'id' | 'page' | 'review'> & { at: Rect };

/** A table whose rules do not stand where they did, with its cells that say the same on both sheets. */
export interface RuledAnew extends Both<Table> {
  cells: [TableCell, TableCell][];
}

/** What the tables leave to say, and what they account for in the pictures of the two sheets. */
export interface SheetOutcome {
  items: SheetItem[];
  /** For each item of a table put in, taken out or moved: where the title above the table is on either sheet (see Table.captionBox). */
  titles: Map<SheetItem, Both<Rect | null>>;
  /** Tables whose lines are not compared by their place (see linesOfTables). */
  ruledAnew: RuledAnew[];
  /** The rows, columns and tables taken out of the old sheet and put in the new: what is drawn in them is told with them. In the frame of the new sheet. */
  put: Both<Rect[]>;
  /** Boxes of text that is not where it was, or not there any more, or new: in the frame of the new sheet. */
  rects: Rect[];
  /** The text of the pairs that is not on the other sheet, or says something else there: in the same frame. */
  anew: Both<TextEntity[]>;
  /** Text that is the same, in its place: its box as it was (in that frame) and as it is. */
  same: [Rect, Rect][];
}

/** A change of the cells of a table: its boxes are round all the cells of it, or of a side that has nothing of it, none. */
const itemOf = (change: TableItem): SheetItem => {
  const [was, now] = [change.oldSpans, change.newSpans].map((spans) => around(spans.map((span) => span.box))) as [Rect, Rect];
  return {
    ...change,
    target: 'table',
    oldBox: change.kind === 'added' ? null : was,
    newBox: change.kind === 'removed' ? null : now,
    oldAttrs: null,
    newAttrs: null,
    at: now,
  };
};

/** All a table says: a line for each of its rows, each cell once. */
export function textOfTable(table: Table): string {
  const rows: string[][] = Array.from({ length: table.rows }, () => []);
  for (const cell of [...table.cells].sort((a, b) => a.row - b.row || a.column - b.column)) {
    if (cell.text !== '') rows[cell.row]!.push(cell.text);
  }
  return rows
    .filter((row) => row.length > 0)
    .map((row) => row.join(CELL_SEPARATOR))
    .join('\n');
}

/**
 * Whether a line on a sheet is one of the rules a table is made of: along one
 * of them, and no longer than the table is.
 */
export function isRuleOf(table: Table, pts: readonly number[], params: TableParams): boolean {
  if (pts.length !== 4 || !liesIn(table.box, pts, params.minCell)) return false;
  const [x0, y0, x1, y1] = pts as [number, number, number, number];
  const near = (at: number, others: readonly number[]) => others.some((other) => Math.abs(other - at) <= params.minCell);
  const { xs, ys } = rulesOf(table);
  if (Math.abs(y0 - y1) <= params.straight) return near((y0 + y1) / 2, ys);
  return Math.abs(x0 - x1) <= params.straight && near((x0 + x1) / 2, xs);
}

/**
 * How a piece of a cell's text looks, its characters set one under the other
 * as good as written down the page.
 */
interface Look extends TextAttrs {
  box: Rect;
}

const looksOf = (pieces: readonly TextEntity[]): Look[] => {
  const box = around(pieces.map((piece) => piece.bbox));
  const down = pieces.length > 1 && pieces.every((piece) => piece.angle === 0 && [...piece.text].length === 1 && isCjk(piece.text)) && box.height > box.width;
  if (down) return [{ size: pieces[0]!.size, angle: 90, box }];
  return pieces.map((piece) => ({ size: piece.size, angle: piece.angle, box: piece.bbox }));
};

/** The items of the tables of two sheets, and what of the sheets is told by them. */
export function compareSheetTables(
  { pairs, lone }: Pick<SheetTables, 'pairs' | 'lone'>,
  older: Sheet,
  newer: Sheet,
  registration: Registration,
  params: PipelineParams,
): SheetOutcome {
  const out: SheetOutcome = { items: [], titles: new Map(), ruledAnew: [], put: { old: [], new: [] }, rects: [], anew: { old: [], new: [] }, same: [] };
  const runs = { old: runsOf(older), new: runsOf(newer) };
  const { positionTolerance, sizeTolerance, angleTolerance } = params.text;
  const scale = meanScale(registration);
  const register = (box: Rect) => registerRect(registration, box);
  const add = (item: SheetItem, titles: Both<Rect | null>) => {
    out.items.push(item);
    out.titles.set(item, titles);
  };
  const piecesOf = (side: 'old' | 'new', of: readonly number[]) =>
    normalizeTexts(
      of.map((run) => runs[side][run]!),
      params.normalize,
    );
  /** Where it was in the drawing. */
  const inDrawing = (a: Point, b: Point, tolerance: number) => distance(applyRegistration(registration, a), b) <= tolerance;
  /** …or on the sheet: not everything on a sheet moves with the drawing. */
  const inPlace = (a: Point, b: Point, tolerance: number) => inDrawing(a, b, tolerance) || distance(a, b) <= tolerance;
  /** Two boxes at the same place on the sheet as far as one sees: every edge of the one by that of the other. */
  const sameBox = (a: Rect, b: Rect) =>
    [register(a), a].some(
      (box) =>
        Math.max(
          Math.abs(box.x - b.x),
          Math.abs(box.y - b.y),
          Math.abs(box.x + box.width - b.x - b.width),
          Math.abs(box.y + box.height - b.y - b.height),
        ) <= params.tables.join,
    );
  const sameSize = (a: number, b: number) => Math.abs(a - b) <= sizeTolerance * Math.max(a, b);
  const sameLook = (a: Look, b: Look) => {
    const angle = Math.abs(a.angle - b.angle);
    return (sameSize(a.size * scale, b.size) || sameSize(a.size, b.size)) && Math.min(angle, 360 - angle) <= angleTolerance;
  };
  /** The rules of a table stand where they stood, in the drawing or on the sheet. */
  const sameRules = (a: Table, b: Table) => {
    const [was, now] = [rulesOf(a), rulesOf(b)];
    const at = (from: readonly number[], to: readonly number[], factor: number, shift: number) =>
      from.length === to.length &&
      (from.every((one, n) => Math.abs(one * factor + shift - to[n]!) <= params.strokes.visibleTolerance) ||
        from.every((one, n) => Math.abs(one - to[n]!) <= params.strokes.visibleTolerance));
    return at(was.xs, now.xs, registration.scaleX, registration.dx) && at(was.ys, now.ys, registration.scaleY, registration.dy);
  };
  const whole = (caption: string | null): TableWhere => ({ caption, part: 'table', row: [], column: [] });
  /** As far off as one another, each within its tolerance. */
  const together = (offs: readonly number[]) => offs.length === 0 || Math.max(...offs) - Math.min(...offs) <= 2 * positionTolerance;

  for (const { old: a, new: b, match } of pairs) {
    const [was, now] = [a.parts[0]!, b.parts[0]!];
    out.items.push(...tableItems(match.changes).map(itemOf));

    // The cells that say what they said: set in another type, or somewhere else.
    const known = { old: new Set<number>(), new: new Set<number>() };
    const restyled: { left: TableCell[]; right: TableCell[]; look: [Look, Look]; was: Rect; now: Rect }[] = [];
    let moved = false;
    // How far each rule and each text is from where it was in the drawing: a
    // table that moved is off as a whole, one laid out otherwise is not.
    const [from, to] = [rulesOf(was), rulesOf(now)];
    const off = {
      x: from.xs.map((x, n) => to.xs[n]! - (x * registration.scaleX + registration.dx)),
      y: from.ys.map((y, n) => to.ys[n]! - (y * registration.scaleY + registration.dy)),
    };
    let relaid = from.xs.length !== to.xs.length || from.ys.length !== to.ys.length;
    for (const [left, right] of match.same) {
      const [mine, theirs] = [left, right].map((cells) => cells.flatMap((cell) => cell.runs)) as [number[], number[]];
      for (const run of mine) known.old.add(run);
      for (const run of theirs) known.new.add(run);
      const [as, bs] = [piecesOf('old', mine), piecesOf('new', theirs)];
      if (as.length === 0 || bs.length === 0) continue;
      const box = { was: around(as.map((piece) => piece.bbox)), now: around(bs.map((piece) => piece.bbox)) };
      const [la, lb] = [looksOf(as), looksOf(bs)];
      // Piece by piece where it is in the same pieces; else the first of them.
      const other = la.length === lb.length ? la.findIndex((look, n) => !sameLook(look, lb[n]!)) : sameLook(la[0]!, lb[0]!) ? -1 : 0;
      if (other >= 0) restyled.push({ left, right, look: [la[other]!, lb[other]!], ...box });
      else if (as.length === bs.length && as.every((piece, n) => piece.text === bs[n]!.text)) {
        if (as.every((piece, n) => inDrawing(piece, bs[n]!, positionTolerance))) {
          as.forEach((piece, n) => out.same.push([register(piece.bbox), bs[n]!.bbox]));
          continue;
        }
        if (!as.every((piece, n) => inPlace(piece, bs[n]!, positionTolerance))) moved = true;
        as.forEach((piece, n) => {
          const there = applyRegistration(registration, piece);
          off.x.push(bs[n]!.x - there.x);
          off.y.push(bs[n]!.y - there.y);
        });
      } // In other pieces (a line broken elsewhere): where all of it is.
      else if (!sameBox(box.was, box.now)) moved = relaid = true;
      out.rects.push(...as.map((piece) => register(piece.bbox)), ...bs.map((piece) => piece.bbox));
    }
    // Whatever else is in the two tables is not what it was, or not there any more, or new.
    const rest = (side: 'old' | 'new', table: Whole) =>
      piecesOf(
        side,
        table.parts.flatMap((part) => part.runs.filter((run) => !known[side].has(run))),
      );
    const gone = rest('old', a).map((piece) => ({ ...piece, bbox: register(piece.bbox), size: piece.size * scale }));
    const fresh = rest('new', b);
    out.anew.old.push(...gone);
    out.anew.new.push(...fresh);
    out.rects.push(...[...gone, ...fresh].map((piece) => piece.bbox));

    const caption = titleOf(now) ?? titleOf(was);
    if (restyled.length >= params.tables.sameLook) out.items.push(looksItem(restyled, { value: textOfTable(now), table: whole(caption) }));
    else {
      const names = namedTables([now]);
      for (const { right, look, ...box } of restyled) {
        const where = placeOf(names, box.now);
        const value = right.map((cell) => cell.text).join(' ');
        out.items.push({
          kind: 'changed',
          target: 'text',
          count: 1,
          oldValue: value,
          newValue: value,
          oldBox: box.was,
          newBox: box.now,
          oldAttrs: { size: look[0].size, angle: look[0].angle },
          newAttrs: { size: look[1].size, angle: look[1].angle },
          ...(where ? { table: where } : {}),
          at: box.now,
        });
      }
    }

    // Where the table is: said once, if at all. A row or a column put in or
    // taken out puts the others elsewhere: that is said already.
    const anew = !sameRules(was, now);
    if (anew) {
      const cells = match.same.flatMap(([[left], [right]]): [TableCell, TableCell][] => (left && right ? [[left, right]] : []));
      out.ruledAnew.push({ old: was, new: now, cells });
    }
    const put = match.changes.filter((change) => change.part === 'row' || change.part === 'column');
    for (const { kind, oldSpans, newSpans } of put) {
      if (kind === 'removed') out.put.old.push(...oldSpans.map((span) => register(span.box)));
      else out.put.new.push(...newSpans.map((span) => span.box));
    }
    if (put.length > 0 ? !inPlace(was.box, now.box, params.tables.join) : anew || moved) {
      relaid ||= !together(off.x) || !together(off.y);
      const item: SheetItem = {
        kind: 'moved',
        target: 'table',
        count: 1,
        oldValue: textOfTable(was),
        newValue: textOfTable(now),
        oldBox: was.box,
        newBox: now.box,
        oldAttrs: null,
        newAttrs: null,
        table: { ...whole(caption), ...(put.length === 0 && relaid ? { relaid } : {}) },
        at: now.box,
      };
      add(item, { old: was.captionBox, new: now.captionBox });
    }
  }

  for (const [side, table] of [...lone.old.map((one) => ['old', one] as const), ...lone.new.map((one) => ['new', one] as const)]) {
    const text = textOfTable(table);
    const old = side === 'old';
    const at = old ? register(table.box) : table.box;
    out.put[side].push(at);
    out.rects.push(...piecesOf(side, table.runs).map((piece) => (old ? register(piece.bbox) : piece.bbox)));
    const item: SheetItem = {
      kind: old ? 'removed' : 'added',
      target: 'table',
      count: 1,
      oldValue: old ? text : null,
      newValue: old ? null : text,
      oldBox: old ? table.box : null,
      newBox: old ? null : table.box,
      oldAttrs: null,
      newAttrs: null,
      table: whole(titleOf(table)),
      at,
    };
    add(item, { old: old ? table.captionBox : null, new: old ? null : table.captionBox });
  }
  return out;
}

/** What became of the text beside the tables, as far as it was put in, taken out or moved: indices into it, on the old sheet and the new. */
export type TextGone = Pick<TextDiff, 'moved' | 'added' | 'removed'>;

/**
 * The items of the tables with their titles, and the text that leaves to
 * tell. A table that moved took its title along, one put in or taken out has
 * its own put in or taken out: the item says what the table is called, and to
 * list the title as well would say everything twice. What it says is told in
 * the frame of the item. (A title that says something else now is a change of
 * its own, and one that stayed is none.) `notes`: the items of the notes,
 * which a title with a number before it is one of.
 */
export function withTitles(
  { items, titles }: Pick<SheetOutcome, 'items' | 'titles'>,
  gone: TextGone,
  notes: readonly SheetItem[],
  texts: Both<readonly TextEntity[]>,
  registration: Registration,
): { items: SheetItem[]; gone: TextGone; notes: SheetItem[] } {
  let { moved, added, removed } = gone;
  let others = [...notes];
  const told = items.map((item): SheetItem => {
    const title = titles.get(item);
    if (!title) return item;
    const within = (side: 'old' | 'new', n: number) => title[side] !== null && centerIn(title[side], texts[side][n]!);
    const boxes: Both<Rect[]> = { old: [], new: [] };
    /** The text of `all` that is in the title goes into the frame, the rest stays. */
    const take = <T>(all: readonly T[], one: (text: T) => [old: number | null, now: number | null]): T[] =>
      all.filter((text) => {
        const [i, j] = one(text);
        if ((i !== null && !within('old', i)) || (j !== null && !within('new', j))) return true;
        if (i !== null) boxes.old.push(texts.old[i]!.bbox);
        if (j !== null) boxes.new.push(texts.new[j]!.bbox);
        return false;
      });
    if (item.kind === 'moved') moved = take(moved, ([i, j]) => [i, j]);
    else if (item.kind === 'added') added = take(added, (j) => [null, j]);
    else removed = take(removed, (i) => [i, null]);
    others = others.filter((note) => {
      const { oldBox, newBox } = note;
      if (note.kind !== item.kind || !isAllIn(title.old, oldBox) || !isAllIn(title.new, newBox)) return true;
      if (oldBox) boxes.old.push(oldBox);
      if (newBox) boxes.new.push(newBox);
      return false;
    });
    const oldBox = item.oldBox && around([item.oldBox, ...boxes.old]);
    const newBox = item.newBox && around([item.newBox, ...boxes.new]);
    return { ...item, oldBox, newBox, at: newBox ?? registerRect(registration, oldBox!) };
  });
  return { items: told, gone: { moved, added, removed }, notes: others };
}

/** Whether what a note is told by on a sheet, if anything, is of the title there and nothing else: this far beyond it (points) at most. */
function isAllIn(title: Rect | null, box: Rect | null): boolean {
  if (!box) return true;
  const slack = 1;
  return (
    title !== null &&
    box.x >= title.x - slack &&
    box.y >= title.y - slack &&
    box.x + box.width <= title.x + title.width + slack &&
    box.y + box.height <= title.y + title.height + slack
  );
}

/** Many cells of a table set in another type: one item, with how most of them changed, framed as the cells they are. */
function looksItem(
  cells: readonly { left: readonly TableCell[]; right: readonly TableCell[]; look: [Look, Look] }[],
  { value, table }: { value: string; table: TableWhere },
): SheetItem {
  const key = ([a, b]: [Look, Look]) => [a.size, a.angle, b.size, b.angle].map((n) => Math.round(n * 10)).join();
  const counts = new Map<string, number>();
  for (const { look } of cells) counts.set(key(look), (counts.get(key(look)) ?? 0) + 1);
  const most = cells.reduce((best, one) => (counts.get(key(one.look))! > counts.get(key(best.look))! ? one : best)).look;
  const boxOf = (some: readonly (readonly TableCell[])[]) => around(some.flat().map((cell) => cell.box));
  const [was, now] = [boxOf(cells.map(({ left }) => left)), boxOf(cells.map(({ right }) => right))];
  return {
    kind: 'changed',
    target: 'table',
    count: cells.length,
    oldValue: value,
    newValue: value,
    oldBox: was,
    newBox: now,
    oldAttrs: { size: most[0].size, angle: most[0].angle },
    newAttrs: { size: most[1].size, angle: most[1].angle },
    table,
    at: now,
  };
}

/** The largest number of lines in a cell that are compared as one drawing. */
const DRAWING_LIMIT = 500;

/** Set anew, a drawing in a cell is this much larger or smaller at most, each way. */
const DRAWING_SCALE = 1.25;

/** Whether the lines of one cell and those of another are the same drawing: set larger or smaller, maybe, and elsewhere in the cell. */
function sameDrawing(a: readonly StrokeEntity[], b: readonly StrokeEntity[], tolerance: number): boolean {
  if (a.length !== b.length || a.length > DRAWING_LIMIT) return false;
  const [from, to] = [around(a.map(strokeBounds)), around(b.map(strokeBounds))];
  const scale = (was: number, now: number) => (Math.max(was, now) <= 2 * tolerance ? 1 : now / was);
  const [sx, sy] = [scale(from.width, to.width), scale(from.height, to.height)];
  if ([sx, sy].some((one) => !(one <= DRAWING_SCALE && one >= 1 / DRAWING_SCALE))) return false;
  // As far off as shows, or 2% of the drawing: lines beside a word keep the room it takes, whatever their length.
  const near = Math.max(tolerance, 0.02 * Math.max(to.width, to.height));
  const left = new Set(b);
  return a.every((stroke) => {
    const pts = stroke.pts.map((v, n) => (n % 2 === 0 ? to.x + (v - from.x) * sx : to.y + (v - from.y) * sy));
    for (const other of left) {
      if (other.kind !== stroke.kind) continue;
      const gap = (at: (n: number) => number) =>
        Math.max(...pts.map((_, n) => (n % 2 === 0 ? Math.hypot(pts[n]! - other.pts[at(n)]!, pts[n + 1]! - other.pts[at(n) + 1]!) : 0)));
      // Its start is the lesser of its ends: a line about level or upright may come out the other way round.
      if (Math.min(gap((n) => n), gap((n) => pts.length - 2 - n)) > near) continue;
      left.delete(other);
      return true;
    }
    return false;
  });
}

/** The stretch between two shares (0 to 1) of a line. */
const between = (pts: readonly number[], [from, to]: Interval): number[] => {
  const [x0, y0, x1, y1] = pts as [number, number, number, number];
  const at = (share: number) => (share <= 0 ? [x0, y0] : share >= 1 ? [x1, y1] : [x0 + (x1 - x0) * share, y0 + (y1 - y0) * share]);
  return [...at(from), ...at(to)];
};

/** The same of a stroke: the stroke itself where that is all of it. */
const stretchOf = (stroke: StrokeEntity, [from, to]: Interval): StrokeEntity =>
  from <= 0 && to >= 1 ? stroke : { kind: stroke.kind, pts: between(stroke.pts, [from, to]), width: stroke.width, color: stroke.color };

/**
 * The stretch of a line, as shares of it, that is one of the rules a table is
 * made of: along one of them, as far as the table goes. The line may go on
 * beyond it, where another table stands under this one or its side is the
 * frame of the sheet. Null where there is none.
 */
function ruleWithin(table: Table, pts: readonly number[], params: TableParams): Interval | null {
  if (isRuleOf(table, pts, params)) return [0, 1];
  if (pts.length !== 4) return null;
  const axis = Math.abs(pts[2]! - pts[0]!) >= Math.abs(pts[3]! - pts[1]!) ? 0 : 1;
  const [start, end] = [pts[axis]!, pts[axis + 2]!];
  const { x, y, width, height } = table.box;
  const room = params.minCell / Math.abs(end - start);
  const [from, to] = (axis === 0 ? [x, x + width] : [y, y + height]).map((v) => (v - start) / (end - start)).sort((one, other) => one - other) as Interval;
  const stretch: Interval = [from <= room ? 0 : from, to >= 1 - room ? 1 : to];
  return stretch[1] - stretch[0] > room && isRuleOf(table, between(pts, stretch), params) ? stretch : null;
}

/** What of a level or upright line, as shares of it, lies along one of these. */
function alongside(lines: readonly (readonly number[])[], within: number): (pts: readonly number[]) => Interval[] {
  const index = new Grid<readonly number[]>(32);
  for (const pts of lines) if (pts.length === 4) index.insertSegment(pts[0]!, pts[1]!, pts[2]!, pts[3]!, within, pts);
  return (pts) => {
    const axis = Math.abs(pts[2]! - pts[0]!) >= Math.abs(pts[3]! - pts[1]!) ? 0 : 1;
    const [start, end] = [pts[axis]!, pts[axis + 2]!];
    /** How far across the axis a line is at `v` along it. */
    const off = (line: readonly number[], v: number) =>
      line[1 - axis]! + ((line[3 - axis]! - line[1 - axis]!) * (v - line[axis]!)) / (line[axis + 2]! - line[axis]!);
    const found: Interval[] = [];
    for (const other of index.querySegment(pts[0]!, pts[1]!, pts[2]!, pts[3]!, within)) {
      const from = Math.max(Math.min(start, end), Math.min(other[axis]!, other[axis + 2]!));
      const to = Math.min(Math.max(start, end), Math.max(other[axis]!, other[axis + 2]!));
      if (to <= from || [from, to].some((v) => Math.abs(off(pts, v) - off(other, v)) > within)) continue;
      const [one, two] = [from, to].map((v) => (v - start) / (end - start)) as Interval;
      found.push([Math.min(one, two), Math.max(one, two)]);
    }
    return mergeIntervals(found, 0);
  };
}

/** The lines of two sheets, by whether tables account for them (see linesOfTables). */
export interface LinesOfTables {
  /** Those that are compared by their place: whole, or a stretch of one. */
  left: Both<StrokeEntity[]>;
  /** Those that are not. */
  taken: Both<StrokeEntity[]>;
  /** The rules of a table of the old sheet, each with the one that is this rule in the table of the new. */
  rules: [StrokeEntity, StrokeEntity][];
}

/**
 * The lines of two sheets without what tables account for that are ruled
 * otherwise now: their rules, and what is drawn in a cell where it is the
 * same drawing in the cell of the other sheet (a table of symbols, a row put
 * in above them). By their place they would be put in and taken out.
 *
 * A line may be more than the rule of such a table: the frame of the sheet as
 * well, or a rule of the table below. One that the other sheet has in its
 * place, not as one of these rules, is left; so is the stretch of one along
 * which the other sheet has a rule of another table, one that is read as such
 * (`tables`; not a drawing that is ruled like one, whose lines are there by
 * chance). A line that goes on beyond the table is a rule of it as far
 * as the table goes if the rest is where it was; where all of it is, or the
 * rest is elsewhere too, it is one line, compared as such.
 */
export function linesOfTables(
  ruledAnew: readonly RuledAnew[],
  tables: Pick<SheetTables, 'pairs' | 'named'>,
  older: readonly StrokeEntity[],
  newer: readonly StrokeEntity[],
  registration: Registration,
  params: PipelineParams,
): LinesOfTables {
  const strokes = { old: older, new: newer };
  const left: Both<StrokeEntity[]> = { old: [], new: [] };
  const taken: Both<StrokeEntity[]> = { old: [], new: [] };
  if (ruledAnew.length === 0) return { left: { old: [...older], new: [...newer] }, taken, rules: [] };

  const sides = ['old', 'new'] as const;
  const all: Interval[] = [[0, 1]];
  const lengthOf = ({ pts }: StrokeEntity) => Math.hypot(pts[2]! - pts[0]!, pts[3]! - pts[1]!);
  /** What of each line is a rule of such a table. */
  const ruled = { old: new Map<StrokeEntity, Interval[]>(), new: new Map<StrokeEntity, Interval[]>() };
  /** The lines of the drawings that are in the same cell on either sheet. */
  const drawn = { old: new Set<StrokeEntity>(), new: new Set<StrokeEntity>() };
  const ofTables: { cells: RuledAnew['cells']; stretches: Both<Map<StrokeEntity, Interval>> }[] = [];
  for (const { old: was, new: now, cells } of ruledAnew) {
    const stretches = { old: new Map<StrokeEntity, Interval>(), new: new Map<StrokeEntity, Interval>() };
    /** The rules of a table go out at once; its other lines, by the cell they lie in. */
    const inCells = (table: Table, side: 'old' | 'new') => {
      const by = new Map<TableCell, StrokeEntity[]>();
      for (const stroke of strokes[side]) {
        const stretch = ruleWithin(table, stroke.pts, params.tables);
        if (stretch) {
          stretches[side].set(stroke, stretch);
          ruled[side].set(stroke, [...(ruled[side].get(stroke) ?? []), stretch]);
          continue;
        }
        const cell = liesIn(table.box, stroke.pts, params.tables.minCell) && table.cells.find((one) => liesIn(one.box, stroke.pts, params.strokes.visibleTolerance));
        if (!cell) continue;
        const list = by.get(cell);
        if (list) list.push(stroke);
        else by.set(cell, [stroke]);
      }
      return by;
    };
    const [a, b] = [inCells(was, 'old'), inCells(now, 'new')];
    ofTables.push({ cells, stretches });
    // The cell of a list in a table is a copy of the table's: by where it is.
    const at = (table: Table, cell: TableCell) => table.cells.find((one) => one === cell || (one.box.x === cell.box.x && one.box.y === cell.box.y));
    for (const [mine, theirs] of a.size === 0 || b.size === 0 ? [] : cells) {
      const [x, y] = [a.get(at(was, mine)!), b.get(at(now, theirs)!)];
      if (!x || !y || !sameDrawing(x, y, params.strokes.visibleTolerance)) continue;
      for (const stroke of x) drawn.old.add(stroke);
      for (const stroke of y) drawn.new.add(stroke);
    }
  }

  const { scaleX, scaleY, dx, dy } = registration;
  /** A line as it lies on the new sheet. */
  const onNew = {
    old: (pts: readonly number[]) => pts.map((v, n) => (n % 2 === 0 ? v * scaleX + dx : v * scaleY + dy)),
    new: (pts: readonly number[]) => [...pts],
  };
  const { positionTolerance: within, visibleTolerance: seen } = params.strokes;
  /** What of a line of each sheet lies along the other sheet's lines, of these stretches of them. */
  const along = (stretches: (side: 'old' | 'new', stroke: StrokeEntity) => readonly Interval[]) => {
    const those = (side: 'old' | 'new') =>
      alongside(
        strokes[side].filter((stroke) => !drawn[side].has(stroke)).flatMap((stroke) => stretches(side, stroke).map((stretch) => onNew[side](stretchOf(stroke, stretch).pts))),
        within,
      );
    const of = { old: those('new'), new: those('old') };
    return (side: 'old' | 'new', { pts }: StrokeEntity) => of[side](onNew[side](pts));
  };
  const shows = (stretches: readonly Interval[], stroke: StrokeEntity) => stretches.filter(([from, to]) => (to - from) * lengthOf(stroke) > seen);
  const besides = (side: 'old' | 'new', stroke: StrokeEntity) => {
    const own = ruled[side].get(stroke);
    return own ? subtractIntervals(all, mergeIntervals(own, params.tables.minCell / lengthOf(stroke))) : all;
  };

  // The lines that go on beyond such tables.
  const still = along((side, stroke) => (besides(side, stroke).length > 0 ? all : []));
  const whole = sides.map((side) =>
    [...ruled[side].keys()].filter((stroke) => {
      const rest = besides(side, stroke);
      if (rest.length === 0) return false;
      const there = still(side, stroke);
      return !!stroke.dashes || shows(subtractIntervals(rest, there), stroke).length > 0 || shows(subtractIntervals(all, there), stroke).length === 0;
    }),
  );
  sides.forEach((side, n) => whole[n]!.forEach((stroke) => ruled[side].delete(stroke)));

  const other = along(besides);
  const standing = (side: 'old' | 'new') =>
    [...tables.pairs.flatMap((pair) => pair[side].parts), ...tables.named[side].map(({ table }) => table)].filter((table) => !ruledAnew.some((pair) => pair[side] === table));
  const others = { old: standing('old'), new: standing('new') };
  const elsewhere = along((side, stroke) => (others[side].some((table) => ruleWithin(table, stroke.pts, params.tables)) ? besides(side, stroke) : []));
  for (const side of sides) {
    for (const stroke of strokes[side]) {
      if (drawn[side].has(stroke)) {
        taken[side].push(stroke);
        continue;
      }
      if (!ruled[side].has(stroke)) {
        left[side].push(stroke);
        continue;
      }
      const own = subtractIntervals(all, besides(side, stroke));
      /** What is left of it without what is there; a dot of a rule is no less one. */
      const without = (there: readonly Interval[]) => (there.length === 0 ? own : shows(subtractIntervals(own, there), stroke));
      let out = without(shows(other(side, stroke), stroke));
      if (out.length > 0) out = without(shows(elsewhere(side, stroke), stroke));
      // A dashed one is left as a whole or not at all.
      if (stroke.dashes && out.length > 0) out = all;
      taken[side].push(...out.map((stretch) => stretchOf(stroke, stretch)));
      left[side].push(...subtractIntervals(all, out).map((stretch) => stretchOf(stroke, stretch)));
    }
  }
  const rules = ofTables.flatMap(({ cells, stretches }) => {
    const own = (side: 'old' | 'new') => new Set([...stretches[side]].filter(([stroke]) => ruled[side].has(stroke)).map(([stroke, stretch]) => stretchOf(stroke, stretch)));
    return rulePairs(cells, { old: own('old'), new: own('new') }, params.tables);
  });
  return { left, taken, rules };
}

/** Which rule of a table is which in the table it became: the one on the same side of the same cells. */
function rulePairs(
  cells: readonly (readonly [TableCell, TableCell])[],
  rules: Both<ReadonlySet<StrokeEntity>>,
  params: TableParams,
): [StrokeEntity, StrokeEntity][] {
  /** The rule along each side of a cell: over it, under it, left and right of it. */
  const sides = (all: ReadonlySet<StrokeEntity>) => {
    const index = new Grid<StrokeEntity>(16);
    for (const rule of all) index.insertSegment(rule.pts[0]!, rule.pts[1]!, rule.pts[2]!, rule.pts[3]!, 0, rule);
    const at = (x: number, y: number, across: 0 | 1) => {
      let found: StrokeEntity | null = null;
      let least = params.minCell;
      const room = params.minCell;
      for (const rule of index.query({ x: x - room, y: y - room, width: 2 * room, height: 2 * room })) {
        const { pts } = rule;
        if (Math.abs(pts[across]! - pts[across + 2]!) > params.straight) continue;
        const off = Math.abs(pts[across]! - (across === 1 ? y : x));
        const [on, from, to] = across === 1 ? [x, pts[0]!, pts[2]!] : [y, pts[1]!, pts[3]!];
        if (off >= least || on < Math.min(from, to) || on > Math.max(from, to)) continue;
        [found, least] = [rule, off];
      }
      return found;
    };
    return ({ box }: TableCell) => {
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      return [at(x, box.y, 1), at(x, box.y + box.height, 1), at(box.x, y, 0), at(box.x + box.width, y, 0)];
    };
  };
  const [was, now] = [sides(rules.old), sides(rules.new)];
  /** What each rule may be; null where that is more than one. */
  const found = { old: new Map<StrokeEntity, StrokeEntity | null>(), new: new Map<StrokeEntity, StrokeEntity | null>() };
  const note = (map: Map<StrokeEntity, StrokeEntity | null>, one: StrokeEntity, other: StrokeEntity) => {
    const known = map.get(one);
    map.set(one, known === undefined || known === other ? other : null);
  };
  for (const [left, right] of cells) {
    const others = now(right);
    was(left).forEach((rule, n) => {
      const other = others[n];
      if (!rule || !other) return;
      note(found.old, rule, other);
      note(found.new, other, rule);
    });
  }
  return [...found.old].filter((pair): pair is [StrokeEntity, StrokeEntity] => pair[1] !== null && found.new.get(pair[1]) === pair[0]);
}

/**
 * The changes of lines without what is told by the rows, columns and tables
 * put in or taken out that they are in (see SheetOutcome.put): a line that
 * moved into one of them is gone where it was.
 */
export function untold(changes: readonly StrokeChange[], put: Both<readonly Rect[]>, params: PipelineParams): StrokeChange[] {
  if (put.old.length === 0 && put.new.length === 0) return [...changes];
  const inside = (boxes: readonly Rect[], pts: readonly number[]) => boxes.some((box) => liesIn(box, pts, params.tables.straight));
  return changes.flatMap((change) => {
    const was = change.was && !inside(put.old, change.was) ? change.was : null;
    const now = change.now && !inside(put.new, change.now) ? change.now : null;
    // One drawn otherwise where it is has changed, unless both what it was in is taken out and what it is in put in.
    if ((was && now) || (change.kind === 'changed' && (was || now))) return [change];
    if (was) return [{ ...change, kind: 'removed' as const, was, now: null }];
    return now ? [{ ...change, kind: 'added' as const, was: null, now }] : [];
  });
}
