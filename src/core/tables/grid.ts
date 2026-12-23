import { unionRect, type Rect, type Size } from '../geometry';
import type { TableParams } from '../params';
import { underlines } from '../underline';
import type { VisibleStroke } from '../visibility';
import { isCjk, lieOf, type Lie } from '../flow/runs';
import { isLead } from '../notes/lines';
import { isUnitNote, unitNoteIn } from './unit';

// Tables drawn with rules, found from the lines of a page and the text in
// them. Rules that cross make a grid; the places of the grid that no rule
// parts are one cell; the text in a cell is its value. Where a table rules
// its columns but not its rows (figures line under line), the rows are the
// lines of text that run across the cells. Nothing is guessed where there
// are no rules: a table set out with spaces alone stays text.

/** What a table reads of a page's text: a run, as the flowing text has it. */
export interface TextRun {
  /** NFKC, whitespace collapsed; empty for a run of nothing but spaces. */
  text: string;
  bbox: Rect;
  /** Baseline direction in degrees. */
  angle: number;
  size: number;
}

export interface TableCell {
  /** 0-based page in its file. */
  page: number;
  /** The first row and column it covers, and how many of each. */
  row: number;
  rows: number;
  column: number;
  columns: number;
  /** Where it is on its page, from rule to rule. */
  box: Rect;
  /** Its text, line after line; empty for an empty cell. */
  text: string;
  /** Where its text begins from the left (points), for how far it is indented; null for an empty cell. */
  indent: number | null;
  /** How many lines of text it has. */
  lines: number;
  /** Where its text is, from the top of its first line to the bottom of its last (points); null for an empty cell. */
  ink: { top: number; bottom: number } | null;
  /** A rule runs along its top (or it is at the top of its table); not where the lines of text parted it from the cell above. */
  ruled: boolean;
  /** The runs of its page that are in it, line after line: indices into those given. */
  runs: number[];
}

export interface Table {
  /** 0-based page in its file: where it begins. */
  page: number;
  /** Where it is on that page. */
  box: Rect;
  /** On a sheet of a drawing: its title is ruled as a row over all of its columns, at the top of `box`. It is none of its rows. */
  titled?: true;
  rows: number;
  columns: number;
  cells: TableCell[];
  /** rows × columns, row after row: for each place, the cell that covers it (an index into `cells`). */
  grid: number[];
  /** Where its columns begin, left to right, and where the last one ends (points). */
  edges: number[];
  /** Where its rows begin, top to bottom, and where the last one ends (points; on its first page). */
  bounds: number[];
  /** How many rows from the top are its header: the names of its columns. */
  head: number;
  /** The line right above it, as its title; null where there is none close by. */
  caption: string | null;
  /** Where the title and the note of the unit above it are, one box round both; null where there is neither. */
  captionBox: Rect | null;
  /**
   * The unit of its figures, where its title does not say it: a note alone
   * above it (「(単位:百万円)」, no title), or one in the cell of its header
   * over its names (「(単位：億円)」). Null where there is none.
   */
  unit: string | null;
  /** The runs of the page that are in it: indices into those given. */
  runs: number[];
  /**
   * One row at the top of a page: no table on its own (a box round a line),
   * but it may be the last row of the table on the page before, which is
   * taken as more of it there and dropped otherwise (see wholeTables).
   */
  single?: true;
  /**
   * What it was read from, to be read again with less of it parted by its
   * lines (see reread). None for two tables side by side taken as one.
   */
  drawn?: Drawn;
  /** Where its lines of text part it, not its rules; not there where they do nowhere. */
  parted?: Parted;
}

/**
 * What the lines of its text part in a table, where no rule does: cells over
 * several of its ruled rows (their index in Drawn.regions), a line of theirs
 * in each; and ruled rows with a row on each line (their index from the top).
 */
export interface Parted {
  cells: readonly number[];
  rows: readonly number[];
}

/** What the rules of a table make, and the text in it: what its rows and its cells are read from. */
export interface Drawn {
  /** Where its rules stand, left to right and top to bottom. */
  xs: readonly number[];
  ys: readonly number[];
  /** The places that no rule parts, each a rectangle. */
  regions: readonly Region[];
  /** The runs of the page that are in it. */
  runs: readonly number[];
}

/** The cell at a place of a table. */
export const cellAt = (table: Pick<Table, 'cells' | 'grid' | 'columns'>, row: number, column: number): TableCell =>
  table.cells[table.grid[row * table.columns + column]!]!;

/** A rule along one line: `at` across it, from `from` to `to` along it. */
interface Rule {
  at: number;
  from: number;
  to: number;
}

/**
 * Rules on one line as few and as long as they go: pieces that meet, or
 * nearly do, are one; and so are rules side by side this close (a double
 * rule), or no further apart than `beside`.
 */
function joinRules(rules: readonly Rule[], join: number, beside = join): Rule[] {
  const sorted = [...rules].sort((a, b) => a.at - b.at || a.from - b.from);
  const out: Rule[] = [];
  let first = 0;
  while (first < sorted.length) {
    let end = first;
    while (end < sorted.length && sorted[end]!.at - sorted[first]!.at <= beside) end++;
    const line = sorted.slice(first, end).sort((a, b) => a.from - b.from);
    let current: { from: number; to: number; sum: number; weight: number } | null = null;
    const close = () => {
      if (current) out.push({ at: current.sum / current.weight, from: current.from, to: current.to });
    };
    for (const rule of line) {
      const weight = Math.max(rule.to - rule.from, 1e-6);
      if (current && rule.from <= current.to + join) {
        current.to = Math.max(current.to, rule.to);
        current.sum += rule.at * weight;
        current.weight += weight;
      } else {
        close();
        current = { from: rule.from, to: rule.to, sum: rule.at * weight, weight };
      }
    }
    close();
    first = end;
  }
  return out;
}

/**
 * Rules drawn in pieces from cell to cell, each piece stopping short of the
 * rule it meets: those either side of a rule that runs through the gap, on
 * one line and no further apart than a rule can be from the next, are one.
 */
function bridged(rules: readonly Rule[], through: readonly Rule[], params: TableParams): Rule[] {
  // By where they start, not by the line they are on: that is a little off from piece to piece.
  const out = [...rules].sort((a, b) => a.from - b.from).map((rule) => ({ ...rule }));
  const gone = new Set<Rule>();
  for (const [n, rule] of out.entries()) {
    if (gone.has(rule)) continue;
    for (let m = n + 1; m < out.length && out[m]!.from - rule.to <= params.minCell; m++) {
      const next = out[m]!;
      if (gone.has(next) || next.from <= rule.to || Math.abs(next.at - rule.at) > params.straight) continue;
      const runs = through.some(
        ({ at, from, to }) =>
          at >= rule.to - params.join && at <= next.from + params.join && from <= rule.at + params.join && to >= rule.at - params.join,
      );
      if (!runs) continue;
      rule.to = next.to;
      gone.add(next);
    }
  }
  return out.filter((rule) => !gone.has(rule)).sort((a, b) => a.at - b.at || a.from - b.from);
}

/** Level and plumb lines of a page as rules; null where there are too many for a page of text. */
function rulesOf(
  strokes: readonly VisibleStroke[],
  runs: readonly TextRun[],
  params: TableParams,
): { level: Rule[]; plumb: Rule[] } | null {
  const level: Rule[] = [];
  const plumb: Rule[] = [];
  for (const stroke of strokes) {
    if (stroke.kind !== 'line') continue;
    const [x0, y0, x1, y1] = stroke.pts as [number, number, number, number];
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    if (dy <= params.straight && dx >= params.minRule) {
      level.push({ at: (y0 + y1) / 2, from: Math.min(x0, x1), to: Math.max(x0, x1) });
    } else if (dx <= params.straight && dy >= params.minRule) {
      plumb.push({ at: (x0 + x1) / 2, from: Math.min(y0, y1), to: Math.max(y0, y1) });
    }
  }
  if (level.length + plumb.length > params.maxRules) return null;
  const down = joinRules(plumb, params.join);
  // The pieces of a rule drawn cell by cell are one line: under a title, or
  // under the words of the last row, that of one cell alone would pass for
  // the line under those words.
  const whole = bridged(joinRules(level, params.join, params.straight), down, params);
  const texts = runs.filter((run) => run.text !== '');
  const across = joinRules(
    whole.filter((rule) => !underlines(rule, texts, plumb, params)),
    params.join,
  );
  return { level: bridged(across, down, params), plumb: bridged(down, across, params) };
}

/** The rules that cross one another, in groups: level ones by their index, plumb ones after them. */
function crossingGroups(level: readonly Rule[], plumb: readonly Rule[], join: number): number[][] {
  const parent = Array.from({ length: level.length + plumb.length }, (_, n) => n);
  const find = (n: number): number => {
    while (parent[n] !== n) {
      parent[n] = parent[parent[n]!]!;
      n = parent[n]!;
    }
    return n;
  };
  const byAt = plumb.map((rule, n) => ({ rule, n })).sort((a, b) => a.rule.at - b.rule.at);
  for (let l = 0; l < level.length; l++) {
    const rule = level[l]!;
    // The first plumb rule at or right of where this one starts.
    let low = 0;
    let high = byAt.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (byAt[mid]!.rule.at < rule.from - join) low = mid + 1;
      else high = mid;
    }
    for (let p = low; p < byAt.length && byAt[p]!.rule.at <= rule.to + join; p++) {
      const other = byAt[p]!;
      if (rule.at >= other.rule.from - join && rule.at <= other.rule.to + join) {
        parent[find(l)] = find(level.length + other.n);
      }
    }
  }
  const groups = new Map<number, number[]>();
  for (let n = 0; n < parent.length; n++) {
    const root = find(n);
    let group = groups.get(root);
    if (!group) groups.set(root, (group = []));
    group.push(n);
  }
  return [...groups.values()];
}

/** Where rules stand, closer ones taken as one: sorted. */
function positions(ats: readonly number[], minCell: number): number[] {
  const sorted = [...ats].sort((a, b) => a - b);
  const out: number[] = [];
  let sum = 0;
  let count = 0;
  let last = -Infinity;
  for (const at of sorted) {
    if (count > 0 && at - last > minCell) {
      out.push(sum / count);
      sum = 0;
      count = 0;
    }
    sum += at;
    count++;
    last = at;
  }
  if (count > 0) out.push(sum / count);
  return out;
}

/**
 * The rules of a table with those it is drawn without: standard drawings
 * leave out the ones down its left and right side, some also the one under
 * its last row or over its first. The rules across it then go on past the
 * outermost rule that crosses them, the first of them and the last to one
 * end, with text between: a rule along those ends closes the table there. A
 * rule that goes on by itself (a line across the page over the table), or
 * with nothing beside it, only hangs over. Where the table is open at the
 * bottom (the top) too, its last (first) rule across is not there to go on:
 * two others do.
 */
function closed(level: readonly Rule[], plumb: readonly Rule[], runs: readonly TextRun[], params: TableParams): [Rule[], Rule[]] {
  const span = (rules: readonly Rule[]) => [Math.min(...rules.map((rule) => rule.at)), Math.max(...rules.map((rule) => rule.at))] as const;
  /** Where the rules go on to, before the first of those across them (`way` -1) or past the last (1); null where they do not. */
  const endOf = (rules: readonly Rule[], across: readonly Rule[], way: 1 | -1, upright: boolean, open = { first: false, last: false }): number | null => {
    const [first, last] = span(rules);
    const outer = span(across)[way < 0 ? 0 : 1];
    const end = (rule: Rule) => (way < 0 ? rule.from : rule.to);
    const past = rules.filter(
      (rule) => (end(rule) - outer) * way > params.minCell && (way < 0 ? rule.to >= outer - params.join : rule.from <= outer + params.join),
    );
    for (const at of positions(past.map(end), params.minCell)) {
      const there = past.filter((rule) => Math.abs(end(rule) - at) <= params.minCell);
      const reaches = (side: number) => there.some((rule) => Math.abs(rule.at - side) <= params.minCell);
      const apart = Math.max(...there.map((rule) => rule.at)) - Math.min(...there.map((rule) => rule.at));
      if (apart <= params.minCell || (!reaches(first) && !open.first) || (!reaches(last) && !open.last)) continue;
      const beside = runs.some(({ text, bbox }) => {
        const [x, y] = [bbox.x + bbox.width / 2, bbox.y + bbox.height / 2];
        const [along, over] = upright ? [y, x] : [x, y];
        return text !== '' && (along - outer) * way > 0 && (at - along) * way > 0 && over > first && over < last;
      });
      if (beside) return at;
    }
    return null;
  };
  if (level.length === 0 || plumb.length === 0) return [[...level], [...plumb]];
  const [top, bottom] = [endOf(plumb, level, -1, true), endOf(plumb, level, 1, true)];
  const open = { first: top !== null, last: bottom !== null };
  const [left, right] = [endOf(level, plumb, -1, false, open), endOf(level, plumb, 1, false, open)];
  const [x0, x1] = span(plumb);
  const [y0, y1] = span(level);
  const down = { from: top ?? y0, to: bottom ?? y1 };
  const along = { from: left ?? x0, to: right ?? x1 };
  const at = (ends: (number | null)[]) => ends.filter((end) => end !== null);
  return [
    [...level, ...at([top, bottom]).map((end) => ({ at: end, ...along }))],
    [...plumb, ...at([left, right]).map((end) => ({ at: end, ...down }))],
  ];
}

/** The index of the stretch between two positions that `at` falls in (clamped to the first and last). */
function stretchOf(edges: readonly number[], at: number): number {
  let low = 0;
  let high = edges.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (edges[mid]! <= at) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** How much of [from, to] the rules cover, as a share of it. */
function covered(rules: readonly Rule[], from: number, to: number): number {
  const parts = rules
    .map((rule) => [Math.max(rule.from, from), Math.min(rule.to, to)] as const)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let length = 0;
  let reach = from;
  for (const [a, b] of parts) {
    if (b <= reach) continue;
    length += b - Math.max(a, reach);
    reach = b;
  }
  return to > from ? length / (to - from) : 0;
}

/**
 * Text set with spaces between the characters reads as it would without:
 * Japanese and Chinese (「日 本」, 「摘　要」), and three letters or figures or
 * more one by one, two letters or two figures of them side by side (「D 1 9」
 * is D19; 「71 A 1」 stays as it is, and so does 「2 x 6」).
 */
const unspaced = (text: string) =>
  text
    .replace(/(?<=[　-ヿ㐀-鿿豈-﫿]) +(?=[　-ヿ㐀-鿿豈-﫿])/gu, '')
    .replace(/(?<![\p{L}\p{N}])[\p{L}\p{N}](?: [\p{L}\p{N}](?![\p{L}\p{N}])){2,}/gu, (spaced) =>
      /\p{L} \p{L}|\p{N} \p{N}/u.test(spaced) ? spaced.replace(/ /gu, '') : spaced,
    );

/** A sign that goes right before a figure: △ and ▲ for less, plus, minus. */
const SIGN = /[△▲▼+＋±−-]$/u;

/**
 * Two pieces of text one after the other: a space between them, unless both
 * sides are Japanese or Chinese, the first ends in a sign and the second is a
 * figure (「△」 「981」), or `glued`.
 */
export const joinText = (before: string, after: string, glued = false) =>
  before === ''
    ? after
    : after === ''
      ? before
      : glued || (isCjk(before.at(-1)) && isCjk(after[0])) || (SIGN.test(before) && /^\d/u.test(after))
        ? before + after
        : `${before} ${after}`;

interface Placed {
  run: number;
  text: string;
  /** How it is turned (see lieOf). */
  lie: Lie;
  middle: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  size: number;
}

const placedOf = (run: TextRun, n: number): Placed => {
  const { x, y, width, height } = run.bbox;
  return { run: n, text: run.text, lie: lieOf(run), middle: y + height / 2, top: y, bottom: y + height, left: x, right: x + width, size: run.size };
};

/** Runs in lines down the page: their middles no further apart than the tolerance. */
function linesOf(placed: readonly Placed[], tolerance: number): Placed[][] {
  const sorted = [...placed].sort((a, b) => a.middle - b.middle || a.left - b.left);
  const lines: Placed[][] = [];
  for (const run of sorted) {
    const line = lines.at(-1);
    if (line && run.middle - line[0]!.middle <= tolerance * Math.max(line[0]!.size, run.size)) line.push(run);
    else lines.push([run]);
  }
  for (const line of lines) line.sort((a, b) => a.left - b.left);
  return lines;
}

/**
 * Text turned a quarter, all of it one way: it reads down the page (vertical
 * writing too), a line following the one on its right, or up it, a line
 * following the one on its left.
 */
const isTurned = (placed: readonly Placed[]): boolean => {
  const turns = new Set(placed.map((one) => one.lie.turn));
  return turns.size === 1 && (turns.has(1) || turns.has(3));
};

/** The lines of the text of a cell, in the order they are read. */
function linesIn(placed: readonly Placed[], tolerance: number): Placed[][] {
  if (!isTurned(placed)) return linesOf(placed, tolerance);
  const along = placed.map((one) => {
    const { start, end, across, thick } = one.lie;
    return { ...one, left: start, right: end, top: across - thick, bottom: across, middle: across - thick / 2 };
  });
  return linesOf(along, tolerance);
}

/** The text of runs in lines; runs on a line with no more room between them than `spaceGap` of their size are one word (m and a raised 2). */
function textOf(lines: readonly Placed[][], spaceGap: number): string {
  let text = '';
  for (const line of lines) {
    let row = '';
    line.forEach((placed, n) => {
      const before = line[n - 1];
      const glued = before !== undefined && placed.left - before.right <= spaceGap * Math.max(placed.size, before.size);
      row = joinText(row, placed.text, glued);
    });
    text = joinText(text, row);
  }
  return unspaced(text);
}

/** A cell as the rules have it, before its rows are known: its first and last ruled row and column, and its text. */
interface Region {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
  runs: Placed[];
  /** A rule runs along its top: not a part of a cell over several rows below its first. */
  ruled: boolean;
}

/** A text of figures: an amount, a share, a change (△, ▲). Not a year. */
const FIGURE = /^[<〈(（]?[-+−△▲▼±]?[¥$€£]?\d[\d,，]*(?:\.\d+)?[%％]?[>〉)）]?$/u;
const YEAR = /^(?:19|20)\d\d$/u;
/** A dash for nothing there; Japanese accounts have a line of the box-drawing characters for it (U+2500). */
const DASH = /^[-‐‑–—―−－ー─━…]+$/u;
const bare = (text: string) => text.replace(/\s/gu, '');
export const isFigure = (text: string): boolean => FIGURE.test(bare(text)) && !YEAR.test(bare(text));

/**
 * The column that names the rows: the first a cell with text begins in,
 * below the first row (a column left empty all the way down names nothing,
 * though the header over it may run across it).
 */
export function nameColumn(table: Pick<Table, 'cells' | 'columns'>): number {
  const named = table.cells.filter((cell) => cell.row > 0 && cell.text !== '').map((cell) => cell.column);
  return Math.min(table.columns - 1, ...named);
}

/** Text that says something: not empty, not a dash. */
export const said = (text: string) => text !== '' && !DASH.test(bare(text));

/** The number a text is, where it is nothing else (「1,200」, 「2.5」). */
const numberOf = (text: string) => (/^\d[\d,]*(?:\.\d+)?$/u.test(bare(text)) ? Number(bare(text).replace(/,/gu, '')) : NaN);

/**
 * A table of one size against another (how far apart two valves stand, by
 * the size of each): sizes that grow along its top and down its side, three
 * at least each way, no figure in the corner between them. The sizes along
 * the top are its header.
 */
export function isCross(table: Pick<Table, 'cells' | 'grid' | 'rows' | 'columns'>): boolean {
  if (table.rows < 4 || table.columns < 4 || isFigure(cellAt(table, 0, 0).text)) return false;
  const grows = (cells: readonly TableCell[]) =>
    cells.every((cell, n) => cell.rows === 1 && cell.columns === 1 && (n === 0 ? numberOf(cell.text) >= 0 : numberOf(cell.text) > numberOf(cells[n - 1]!.text)));
  return (
    grows(Array.from({ length: table.columns - 1 }, (_, column) => cellAt(table, 0, column + 1))) &&
    grows(Array.from({ length: table.rows - 1 }, (_, row) => cellAt(table, row + 1, 0)))
  );
}

/**
 * How many rows from the top are the header: the first row and the rows its
 * cells reach down to, and on down to the first row of figures (in which at
 * least half the cells right of the names that say something hold figures).
 * A row that names itself before that is one of the table's rows (a row to
 * be filled in), unless it has words over the columns of figures and no
 * figure of its own (a second row of the header, its first cell naming the
 * column of names: 「事業」 beside 「2013年度実績」). In a list of parts most of a
 * row is words, and how many there are of a part, or its number, tells that
 * it is one of them. A table that begins with figures has no header, but for
 * the sizes over a table of one against another (see isCross).
 */
function headOf(table: Pick<Table, 'cells' | 'grid' | 'rows' | 'columns'>): number {
  if (isCross(table)) return 1;
  const names = nameColumn(table);
  let figures = table.rows;
  for (let row = 0; row < table.rows && figures === table.rows; row++) {
    const seen = new Set<TableCell>();
    let filled = 0;
    let count = 0;
    for (let column = names + 1; column < table.columns; column++) {
      const cell = cellAt(table, row, column);
      if (seen.has(cell) || cell.column <= names || !said(cell.text)) continue;
      seen.add(cell);
      filled++;
      if (isFigure(cell.text)) count++;
    }
    if (count > 0 && count * 2 >= filled) figures = row;
  }
  if (figures === 0) return 0;
  const overFigures: number[] = [];
  for (let column = names + 1; figures < table.rows && column < table.columns; column++) {
    if (isFigure(cellAt(table, figures, column).text)) overFigures.push(column);
  }
  let head = 1;
  for (let column = 0; column < table.columns; column++) head = Math.max(head, cellAt(table, 0, column).rows);
  // As far down as the cell over the names goes, whatever numbers the
  // columns beside it have (「(1)」, 「(2)」 under 「適用例」).
  const corner = cellAt(table, 0, names);
  head = Math.min(Math.max(Math.min(head, figures), corner.text === '' ? 0 : corner.rows), table.rows - 1);
  /** One thing said for all the columns right of the names (「(1)に同じ」): the name of none of them. */
  const forAll = (cell: TableCell) => cell.columns > 1 && cell.column <= names + 1 && cell.column + cell.columns >= table.columns;
  while (head < Math.min(figures, table.rows - 1)) {
    const name = cellAt(table, head, names);
    if (name.row === head && name.text !== '') {
      const words = overFigures.some((column) => {
        const cell = cellAt(table, head, column);
        return said(cell.text) && !isFigure(cell.text) && !forAll(cell);
      });
      const figure = table.cells.some((cell) => cell.row === head && isFigure(cell.text));
      if (!words || figure) break;
    }
    head++;
  }
  return head;
}

/** The names of its rows are not in it: its first column holds figures. Those in the table on its left, then. */
function nameless(table: Table): boolean {
  let filled = 0;
  let figures = 0;
  for (const cell of table.cells) {
    if (cell.column !== 0 || cell.row < table.head || !said(cell.text)) continue;
    filled++;
    if (isFigure(cell.text)) figures++;
  }
  return filled > 0 && figures * 2 >= filled;
}

/** The index of the position nearest to `at`. */
function nearest(edges: readonly number[], at: number): number {
  let best = 0;
  for (let n = 1; n < edges.length; n++) if (Math.abs(edges[n]! - at) < Math.abs(edges[best]! - at)) best = n;
  return best;
}

/**
 * Two tables side by side as one: the one on the right goes on with the rows
 * of the one on the left (the same items, another period), its columns after
 * those. Null where they are not that: apart, not over the same rows, or the
 * one on the right names its rows itself.
 */
function besideOf(left: Table, right: Table, params: TableParams): Table | null {
  const gap = right.box.x - (left.box.x + left.box.width);
  if (gap < 0 || gap > params.besideGap) return null;
  const top = Math.max(left.box.y, right.box.y);
  const bottom = Math.min(left.box.y + left.box.height, right.box.y + right.box.height);
  if (bottom - top < params.besideShare * Math.max(left.box.height, right.box.height)) return null;
  if (!nameless(right)) return null;

  const bounds = positions([...left.bounds, ...right.bounds], params.minCell);
  const edges = [...left.edges.slice(0, -1), ...right.edges];
  const rows = bounds.length - 1;
  const columns = left.columns + right.columns;
  const cells: TableCell[] = [];
  const grid = new Array<number>(rows * columns).fill(-1);
  const place = (cell: TableCell) => {
    for (let row = cell.row; row < cell.row + cell.rows; row++) {
      for (let column = cell.column; column < cell.column + cell.columns; column++) grid[row * columns + column] = cells.length;
    }
    cells.push(cell);
  };
  for (const [table, offset] of [
    [left, 0],
    [right, left.columns],
  ] as const) {
    for (const cell of table.cells) {
      const row = nearest(bounds, table.bounds[cell.row]!);
      const end = Math.max(row + 1, nearest(bounds, table.bounds[cell.row + cell.rows]!));
      place({ ...cell, row, rows: end - row, column: cell.column + offset });
    }
  }
  // Rows only one of them has: empty in the other.
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (grid[row * columns + column] !== -1) continue;
      place({
        page: left.page,
        row,
        rows: 1,
        column,
        columns: 1,
        box: { x: edges[column]!, y: bounds[row]!, width: edges[column + 1]! - edges[column]!, height: bounds[row + 1]! - bounds[row]! },
        text: '',
        indent: null,
        lines: 0,
        ink: null,
        ruled: false,
        runs: [],
      });
    }
  }
  const x = Math.min(left.box.x, right.box.x);
  const y = Math.min(left.box.y, right.box.y);
  const table: Table = {
    page: left.page,
    box: {
      x,
      y,
      width: Math.max(left.box.x + left.box.width, right.box.x + right.box.width) - x,
      height: Math.max(left.box.y + left.box.height, right.box.y + right.box.height) - y,
    },
    rows,
    columns,
    cells,
    grid,
    edges,
    bounds,
    head: 0,
    caption: left.caption,
    captionBox: left.captionBox,
    unit: null,
    runs: [...left.runs, ...right.runs].sort((a, b) => a - b),
  };
  table.head = headOf(table);
  return table;
}

/**
 * A title has a word in it: letters of a language, two or three on end, or
 * the number of a table (「表1」). 「6t」, 「G.L」 and 「A×B」 right above a
 * table are of the drawing there.
 */
const hasWord = (text: string): boolean =>
  /\p{L}{3}/u.test(text) ||
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{2}|[表図图][\dA-Z]/u.test(text.replace(/\s+/gu, ''));

/**
 * The text right above a table: the line no further off than `captionGap`
 * times its size, overlapping the table across, that reads as the page does,
 * with the number before it, wherever that stands. A note of the unit next to
 * the table is taken with the line above it; alone, it is no title, but the
 * unit of the table.
 */
function captionOf(
  box: Rect,
  runs: readonly TextRun[],
  free: readonly number[],
  params: TableParams,
): Pick<Table, 'caption' | 'captionBox' | 'unit'> {
  const placed: Placed[] = [];
  for (const n of free) {
    const run = runs[n]!;
    if (run.text === '') continue;
    const one = placedOf(run, n);
    if (one.lie.turn !== 0 || one.right < box.x || one.left > box.x + box.width) continue;
    if (one.bottom > box.y + params.join || one.bottom < box.y - 4 * params.captionGap * run.size) continue;
    placed.push(one);
  }
  const lines = linesOf(placed, params.lineTolerance).reverse();
  /** The number of a title that stands out to the left of the table: 「(h)」. */
  const numberOf = (line: readonly Placed[]): Placed | undefined => {
    const [first] = line;
    for (const n of free) {
      const run = runs[n]!;
      if (run.bbox.x + run.bbox.width >= box.x || !isLead(run.text) || isUnitNote(run.text)) continue;
      const one = placedOf(run, n);
      const gap = first!.left - one.right;
      const size = Math.max(first!.size, one.size);
      if (one.lie.turn === 0 && gap >= -0.5 * size && gap <= params.numberGap * size && Math.abs(one.middle - first!.middle) <= params.lineTolerance * size) return one;
    }
    return undefined;
  };
  const parts: string[] = [];
  const over: Placed[] = [];
  let edge = box.y;
  for (const line of lines) {
    const bottom = Math.max(...line.map((run) => run.bottom));
    const size = Math.max(...line.map((run) => run.size));
    if (edge - bottom > params.captionGap * size) break;
    const number = numberOf(line);
    if (number) line.unshift(number);
    const text = textOf([line], params.spaceGap);
    parts.unshift(text);
    over.push(...line);
    edge = Math.min(...line.map((run) => run.top));
    if (!isUnitNote(text)) break;
  }
  const caption = parts.join(' ').trim();
  const none = { caption: null, captionBox: null, unit: null };
  if (caption === '') return none;
  const captionBox = over.map(({ run }) => runs[run]!.bbox).reduce(unionRect);
  if (parts.length === 1 && isUnitNote(caption)) return { caption: null, captionBox, unit: caption };
  // Figures over a table (a rate and its change, beside the table): no title.
  const letters = caption.replace(/[\s.,，+\-−△▲%％()（）]/gu, '');
  const figures = (letters.match(/\d/gu)?.length ?? 0) * 2 > letters.length;
  return figures || !hasWord(caption) ? none : { caption, captionBox, unit: null };
}

/** The note of the unit in the cell of the header over the names (in its first column), where there is one. */
function unitInHead(table: Table): string | null {
  for (let row = 0; row < table.head; row++) {
    const note = unitNoteIn(cellAt(table, row, 0).text);
    if (note !== null) return note;
  }
  return null;
}

/** What a table is called where a change in it is named: its title, then the unit of its figures; null for neither. */
export const titleOf = (table: Pick<Table, 'caption' | 'unit'>): string | null =>
  [table.caption, table.unit].filter((text) => text !== null).join(' ') || null;

/**
 * What the rules of a group make, with the text in it: the places no rule
 * parts, each a rectangle. Null where they make no grid of two rows and two
 * columns at least (`single`: of one row).
 */
function drawnOf(
  drawnLevel: readonly Rule[],
  drawnPlumb: readonly Rule[],
  runs: readonly TextRun[],
  params: TableParams,
  single: boolean,
): Drawn | null {
  const [level, plumb] = closed(drawnLevel, drawnPlumb, runs, params);
  let xs = positions(
    plumb.map((rule) => rule.at),
    params.minCell,
  );
  let ys = positions(
    level.map((rule) => rule.at),
    params.minCell,
  );
  // A rule that parts no two places is none: a line under figures, reaching
  // the border, that marks them changed.
  const parting = (at: number[], rules: readonly Rule[], across: readonly number[]) => {
    const on: Rule[][] = at.map(() => []);
    for (const rule of rules) on[nearest(at, rule.at)]!.push(rule);
    return at.filter((_, n) => {
      if (n === 0 || n === at.length - 1) return true;
      for (let k = 0; k + 1 < across.length; k++) if (covered(on[n]!, across[k]!, across[k + 1]!) >= params.cover) return true;
      return false;
    });
  };
  ys = parting(ys, level, xs);
  xs = parting(xs, plumb, ys);
  if (xs.length < 3 || ys.length < (single ? 2 : 3)) return null;

  // Rules closer than a character of the table's text, none between them,
  // are one: a rule drawn a little off below the header, a wide double rule.
  const inside = runs
    .map(placedOf)
    .filter(({ left, right, middle }) => (left + right) / 2 >= xs[0]! && (left + right) / 2 <= xs.at(-1)! && middle >= ys[0]! && middle <= ys.at(-1)!);
  const texts = inside.filter((run) => run.text !== '');
  const sizes = texts.map((run) => run.size).sort((a, b) => a - b);
  const size = sizes[sizes.length >> 1] ?? 0;
  const apart = (at: readonly number[], middles: readonly number[]) => {
    const groups: number[][] = [];
    for (const one of at) {
      const last = groups.at(-1);
      if (last && one - last[0]! < size && !middles.some((middle) => middle > last[0]! && middle < one)) last.push(one);
      else groups.push([one]);
    }
    return groups.map((group, n) =>
      n === 0 ? group[0]! : n === groups.length - 1 ? group.at(-1)! : group.reduce((sum, one) => sum + one, 0) / group.length,
    );
  };
  xs = apart(
    xs,
    texts.map((run) => (run.left + run.right) / 2),
  );
  ys = apart(
    ys,
    texts.map((run) => run.middle),
  );
  if (xs.length < 3 || ys.length < (single ? 2 : 3)) return null;

  const R = ys.length - 1;
  const C = xs.length - 1;
  const plumbAt: Rule[][] = xs.map(() => []);
  for (const rule of plumb) plumbAt[nearest(xs, rule.at)]!.push(rule);
  const levelAt: Rule[][] = ys.map(() => []);
  for (const rule of level) levelAt[nearest(ys, rule.at)]!.push(rule);

  // Places no rule parts are one cell.
  const parent = Array.from({ length: R * C }, (_, n) => n);
  const find = (n: number): number => {
    while (parent[n] !== n) {
      parent[n] = parent[parent[n]!]!;
      n = parent[n]!;
    }
    return n;
  };
  const unite = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  for (let r = 0; r < R; r++) {
    for (let c = 1; c < C; c++) {
      if (covered(plumbAt[c]!, ys[r]!, ys[r + 1]!) < params.cover) unite(r * C + c - 1, r * C + c);
    }
  }
  for (let r = 1; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (covered(levelAt[r]!, xs[c]!, xs[c + 1]!) < params.cover) unite((r - 1) * C + c, r * C + c);
    }
  }
  // A cell is a rectangle: places that make another shape together (a
  // total over two columns, and the column of its indent left open below
  // it) are rectangles one under the other, each as wide as its places go.
  const regionOf: Region[] = new Array<Region>(R * C);
  const open = new Map<number, Region[]>();
  for (let r = 0; r < R; r++) {
    const rows = new Map<number, Region[]>();
    for (let c = 0; c < C; c++) {
      const root = find(r * C + c);
      const before = c > 0 && find(r * C + c - 1) === root ? regionOf[r * C + c - 1]! : null;
      if (before) {
        before.c1 = c;
        regionOf[r * C + c] = before;
        continue;
      }
      const region: Region = { r0: r, r1: r, c0: c, c1: c, runs: [], ruled: true };
      regionOf[r * C + c] = region;
      let list = rows.get(root);
      if (!list) rows.set(root, (list = []));
      list.push(region);
    }
    for (const [root, list] of rows) {
      const above = open.get(root) ?? [];
      list.forEach((region, n) => {
        const same = above.find((other) => other.r1 === r - 1 && other.c0 === region.c0 && other.c1 === region.c1);
        if (!same) return;
        same.r1 = r;
        for (let c = region.c0; c <= region.c1; c++) regionOf[r * C + c] = same;
        list[n] = same;
      });
      open.set(root, list);
    }
  }

  // The text in each.
  for (const run of texts) regionOf[stretchOf(ys, run.middle) * C + stretchOf(xs, (run.left + run.right) / 2)]!.runs.push(run);
  return { xs, ys, regions: [...new Set(regionOf)], runs: inside.map((run) => run.run) };
}

/**
 * The rows and the cells of a table: as its rules have them, and parted by
 * its lines of text where a rule was left out: of the cells over several
 * ruled rows and of the ruled rows only those in `only`, where it is given.
 */
function readOf(
  drawn: Drawn,
  page: number,
  params: TableParams,
  only?: Parted,
): Pick<Table, 'rows' | 'columns' | 'cells' | 'grid' | 'bounds' | 'parted'> {
  const { xs, ys, regions } = drawn;
  const R = ys.length - 1;
  const C = xs.length - 1;
  const { lineTolerance, spaceGap } = params;
  const regionOf: Region[] = new Array<Region>(R * C);
  const fill = (region: Region) => {
    for (let r = region.r0; r <= region.r1; r++) for (let c = region.c0; c <= region.c1; c++) regionOf[r * C + c] = region;
  };
  regions.forEach(fill);
  const middle = (line: readonly Placed[]) => line.reduce((sum, run) => sum + run.middle, 0) / line.length;

  // A name set down the page, a character a line (「電／気／式」) or in one
  // piece, or turned to read up it: one name, whatever stands beside its
  // characters.
  const down = new Set(
    regions.filter((region) => {
      if (isTurned(region.runs)) return true;
      const lines = linesOf(region.runs, lineTolerance);
      return lines.length > 1 && lines.every((line) => line.length === 1 && [...line[0]!.text].length === 1 && isCjk(line[0]!.text));
    }),
  );

  // A cell over several rows that says one thing for all of them: the name
  // of a group, its rows having names of their own right of it (「鋼製イン／
  // サート金物」 beside 「埋込深さ」 and 「引抜荷重」), or a note at their end. Not
  // so where it holds figures, or the first cells right of it with a row
  // each hold the figures of the rows.
  const valued = (line: readonly Placed[]) => {
    const text = textOf([line as Placed[]], spaceGap);
    return !said(text) || isFigure(text) || (text.match(/\d/gu)?.length ?? 0) >= Math.max(1, text.match(/\p{L}/gu)?.length ?? 0);
  };
  const forAll = (region: Region): boolean => {
    if (linesOf(region.runs, lineTolerance).every(valued)) return false;
    for (let c = region.c1 + 1; c < C; c++) {
      let words = 0;
      let figures = 0;
      for (let r = region.r0; r <= region.r1; r++) {
        const other = regionOf[r * C + c]!;
        if (other.r0 !== r || other.r1 !== r || other.runs.length === 0) continue;
        if (linesOf(other.runs, lineTolerance).every(valued)) figures++;
        else words++;
      }
      if (words + figures > 0) return words >= figures;
    }
    return true;
  };

  /** A cell over several rows as one in each, with these runs. */
  const partedCells: number[] = [];
  const part = (region: Region, n: number, each: readonly Placed[][]) => {
    partedCells.push(n);
    each.forEach((runs, k) => {
      const r = region.r0 + k;
      fill({ r0: r, r1: r, c0: region.c0, c1: region.c1, runs, ruled: k === 0 && region.ruled });
    });
  };
  const several = regions
    .map((region, n) => ({ region, n }))
    .filter(({ region, n }) => region.r1 > region.r0 && !down.has(region) && (!only || only.cells.includes(n)));

  // A cell over several rows whose lines stand one in each of them (the rule
  // between them drawn only across some of the columns): a cell in each.
  for (const { region, n } of several) {
    const lines = linesOf(region.runs, lineTolerance);
    if (lines.length !== region.r1 - region.r0 + 1) continue;
    if (!lines.every((line, k) => stretchOf(ys, middle(line)) === region.r0 + k) || forAll(region)) continue;
    part(region, n, lines);
  }

  // A cell over several rows beside rows ruled off in other columns only
  // (accounts rule over a total in the columns of figures, not across the
  // names): a cell in each row, with its lines there, where it has lines in
  // each, none across a rule, and all but one of them, or half of them at
  // least (headings stand among the names), level with text in other cells of
  // that row. Not so a group (its name in its middle), a note over several
  // rows, or a name set down the page.
  for (const { region, n } of several) {
    if (partedCells.includes(n)) continue;
    const lines = linesOf(region.runs, lineTolerance);
    if (lines.length < 2) continue;
    const rules = ys.slice(region.r0 + 1, region.r1 + 1);
    const across = (line: Placed[]) => {
      const top = Math.min(...line.map((run) => run.top));
      const bottom = Math.max(...line.map((run) => run.bottom));
      return rules.some((y) => top < y && bottom > y);
    };
    if (lines.some(across) || forAll(region)) continue;
    const each: Placed[][] = [];
    for (let r = region.r0; r <= region.r1; r++) {
      const mine = lines.filter((line) => stretchOf(ys, middle(line)) === r);
      const beside: Placed[] = [];
      for (let c = 0; c < C; c++) {
        const other = regionOf[r * C + c]!;
        if (c >= region.c0 && c <= region.c1) continue;
        if (other.r0 === r && other.r1 === r) beside.push(...other.runs);
      }
      const level = mine.filter((line) =>
        beside.some((run) => Math.abs(run.middle - middle(line)) <= lineTolerance * Math.max(run.size, line[0]!.size)),
      );
      if (level.length === 0 || mine.length - level.length > Math.max(1, level.length)) break;
      each.push(mine.flat());
    }
    if (each.length === region.r1 - region.r0 + 1) part(region, n, each);
  }

  // Rows without rules between them: the lines that run across the cells.
  // A row is parted where each of its lines has text in two cells at least,
  // and either in more than half of its cells that have any, the first line
  // in the first of them (a name in the middle beside two lines of the
  // others names one row), or a cell of figures has a figure on more than
  // one of them (the share under a profit, in some columns only). A line
  // with text in one cell only, which had text in the line before, is that
  // cell's text going on to a second line, and so are words in cells they
  // filled on the line before (a heading of three lines in a narrow column);
  // and lines that stand side by side, one reaching down into the other (a
  // name on two lines, its figures on one between them), are one: names in
  // two cells that go on to a second line beside figures are not lines that
  // run across. A name alone on its line goes on with the next line where
  // that line has more of the same cell at its left, or the name filled its
  // cell (「当社株主に帰属する」, then 「当期純利益」 and its figures); where the
  // next line stands further in, it is a heading over the rows below it
  // (「【事業会社】」), a row of its own; a second such line right under it, closer
  // than the lines of the rows are, is more of that heading. The characters
  // of a name set down the page are no lines: it stands beside all of the
  // rows.
  const splits: number[][] = ys.slice(0, R).map(() => []);
  for (let r = 0; r < R; r++) {
    if (only && !only.rows.includes(r)) continue;
    const own = [...new Set(regionOf.slice(r * C, (r + 1) * C))].filter((region) => region.r0 === r && region.r1 === r && !down.has(region));
    const placed = own.flatMap((region) => region.runs.map((run) => ({ run, region })));
    if (placed.length === 0) continue;
    const lines = linesOf(
      placed.map(({ run }) => run),
      lineTolerance,
    );
    const owner = new Map(placed.map(({ run, region }) => [run, region]));
    /** A row: its lines' cells; of its first line, where its text begins in each cell and the cells it fills. */
    interface LineRow {
      top: number;
      bottom: number;
      cells: Set<Region>;
      left: Map<Region, number>;
      full: Set<Region>;
      size: number;
    }
    const rows: LineRow[] = [];
    let before: { bottom: number; size: number; full: Set<Region> } | null = null;
    const inCell = (line: Placed[], cell: Region) => line.filter((run) => owner.get(run) === cell);
    const leftOf = (line: Placed[], cell: Region) => Math.min(...inCell(line, cell).map((run) => run.left));
    const middles = lines.map(middle);
    const pitches = middles
      .slice(1)
      .map((at, n) => at - middles[n]!)
      .sort((a, b) => a - b);
    const close = params.closeLine * (pitches[pitches.length >> 1] ?? 0);
    /** The cell a line has all of its text in; null where that is in several. */
    const aloneIn = (line: Placed[]): Region | null => (line.every((run) => owner.get(run) === owner.get(line[0]!)) ? owner.get(line[0]!)! : null);
    /** Whether the line after this one is close under it, both alone in one cell, at one indent. */
    const goesOnClose = (n: number): boolean => {
      const [line, next] = [lines[n]!, lines[n + 1]];
      const cell = next && aloneIn(line);
      if (!cell || aloneIn(next) !== cell || middles[n + 1]! - middles[n]! >= close) return false;
      return Math.abs(leftOf(next, cell) - leftOf(line, cell)) <= lineTolerance * line[0]!.size;
    };
    lines.forEach((line, n) => {
      const cells = new Set(line.map((run) => owner.get(run)!));
      const top = Math.min(...line.map((run) => run.top));
      const bottom = Math.max(...line.map((run) => run.bottom));
      const size = Math.min(...line.map((run) => run.size));
      const left = new Map([...cells].map((cell) => [cell, leftOf(line, cell)]));
      // A heading: alone in its cell, over a line that stands further in there.
      let end = n;
      while (goesOnClose(end)) end++;
      const next = lines[end + 1];
      const only = aloneIn(line);
      const heading = only !== null && next !== undefined && next.some((run) => owner.get(run) === only) && leftOf(next, only) > left.get(only)! + size;
      const second = heading && n > 0 && goesOnClose(n - 1);
      // The cells this line fills: no more room left in them than `wrapRoom`.
      const full = new Set(
        [...cells].filter((cell) => {
          const mine = inCell(line, cell);
          const width = Math.max(...mine.map((run) => run.right)) - Math.min(...mine.map((run) => run.left));
          return width >= xs[cell.c1 + 1]! - xs[cell.c0]! - params.wrapRoom * Math.max(...mine.map((run) => run.size));
        }),
      );
      const last = rows.at(-1);
      const beside = before !== null && before.bottom - top > params.overlap * Math.min(before.size, size);
      const goesOn =
        (last !== undefined && cells.size === 1 && last.cells.has([...cells][0]!)) ||
        (before !== null &&
          [...cells].every((cell) => before!.full.has(cell) && !isFigure(textOf([inCell(line, cell)], spaceGap))));
      const alone = last !== undefined && last.cells.size === 1 ? [...last.cells][0]! : null;
      const named = alone !== null && cells.has(alone) && (last!.full.has(alone) || left.get(alone)! <= last!.left.get(alone)! + size);
      if (last && (second || (!heading && (beside || goesOn || named)))) {
        last.bottom = Math.max(last.bottom, bottom);
        for (const cell of cells) last.cells.add(cell);
      } else {
        rows.push({ top, bottom, cells, left, full, size });
      }
      before = { bottom, size, full };
    });
    const heading = (n: number) => {
      const [row, next] = [rows[n]!, rows[n + 1]];
      if (row.cells.size !== 1 || next === undefined) return false;
      const cell = [...row.cells][0]!;
      return next.left.has(cell) && next.left.get(cell)! > row.left.get(cell)! + row.size;
    };
    const filled = [...new Set(placed.map(({ region }) => region))].sort((a, b) => a.c0 - b.c0);
    const across = rows.filter((_, n) => !heading(n));
    if (across.length < 2 || across.some((row) => row.cells.size < 2)) continue;
    const figures = own.some(
      (region) => rows.filter((row) => row.cells.has(region)).length > 1 && region.runs.every((run) => isFigure(run.text)),
    );
    const words = across.every((row) => row.cells.size * 2 > filled.length) && rows[0]!.cells.has(filled[0]!);
    if (!words && !figures) continue;
    for (let n = 1; n < rows.length; n++) splits[r]!.push((rows[n - 1]!.bottom + rows[n]!.top) / 2);
  }

  // Rows, with those of the lines; and the cells in them.
  const firstRow: number[] = [];
  const bounds: number[] = [];
  for (let r = 0; r < R; r++) {
    firstRow.push(bounds.length);
    bounds.push(ys[r]!, ...splits[r]!);
  }
  bounds.push(ys[R]!);
  const rows = bounds.length - 1;
  const cells: TableCell[] = [];
  const grid = new Array<number>(rows * C).fill(-1);
  const addCell = (row0: number, row1: number, region: Region, placed: readonly Placed[], ruled: boolean) => {
    const lines = linesIn(placed, lineTolerance);
    const cell: TableCell = {
      page,
      row: row0,
      rows: row1 - row0 + 1,
      column: region.c0,
      columns: region.c1 - region.c0 + 1,
      box: { x: xs[region.c0]!, y: bounds[row0]!, width: xs[region.c1 + 1]! - xs[region.c0]!, height: bounds[row1 + 1]! - bounds[row0]! },
      text: textOf(lines, spaceGap),
      indent: placed.length === 0 ? null : Math.min(...placed.map((run) => run.left)),
      lines: lines.length,
      ink:
        placed.length === 0
          ? null
          : { top: Math.min(...placed.map((run) => run.top)), bottom: Math.max(...placed.map((run) => run.bottom)) },
      ruled,
      runs: lines.flatMap((line) => line.map((run) => run.run)),
    };
    for (let row = row0; row <= row1; row++) {
      for (let column = region.c0; column <= region.c1; column++) grid[row * C + column] = cells.length;
    }
    cells.push(cell);
  };
  for (const region of new Set(regionOf)) {
    const parts = region.r0 === region.r1 && !down.has(region) ? splits[region.r0]! : [];
    if (parts.length === 0) {
      addCell(firstRow[region.r0]!, firstRow[region.r1]! + splits[region.r1]!.length, region, region.runs, region.ruled);
      continue;
    }
    const at = (run: Placed) => parts.filter((split) => run.middle > split).length;
    for (let part = 0; part <= parts.length; part++) {
      const row = firstRow[region.r0]! + part;
      addCell(
        row,
        row,
        region,
        region.runs.filter((run) => at(run) === part),
        part === 0 && region.ruled,
      );
    }
  }
  const partedRows = splits.flatMap((at, r) => (at.length > 0 ? [r] : []));
  return {
    rows,
    columns: C,
    cells,
    grid,
    bounds,
    ...(partedCells.length + partedRows.length > 0 ? { parted: { cells: partedCells, rows: partedRows } } : {}),
  };
}

/**
 * A table whose first row is its title: one place over all of its columns
 * with a name in it, two rows at least below it. Null where it is not that,
 * or not the only such row over others: each is a heading then.
 */
function titleRow(drawn: Drawn, runs: readonly TextRun[], params: TableParams): (Pick<Table, 'caption' | 'captionBox'> & { drawn: Drawn }) | null {
  const { xs, ys, regions } = drawn;
  const [R, C] = [ys.length - 1, xs.length - 1];
  const wide = regions.filter((region) => region.c0 === 0 && region.c1 === C - 1 && region.runs.length > 0 && region.r1 < R - 1);
  const [title] = wide;
  if (R <= params.minRows || !title || wide.length > 1 || title.r1 > 0) return null;
  const lines = linesIn(title.runs, params.lineTolerance);
  if (lines.length > 1 || title.runs.some((run) => run.lie.turn !== 0)) return null;
  // Words far apart are not one: 「荷重表」 and, at the other end, 「単位 kN」.
  const pieces: Placed[][] = [];
  for (const run of lines[0]!) {
    const before = pieces.at(-1)?.at(-1);
    if (before && (run.left - before.right <= Math.max(run.size, before.size) || run.text.length === 1 || before.text.length === 1)) pieces.at(-1)!.push(run);
    else pieces.push([run]);
  }
  const caption = pieces.map((piece) => textOf([piece], params.spaceGap)).join(' ');
  if (!hasWord(caption)) return null;
  const own = new Set(title.runs.map((run) => run.run));
  const up = (region: Region): Region => ({ ...region, r0: region.r0 - 1, r1: region.r1 - 1 });
  return {
    caption,
    captionBox: [...own].map((run) => runs[run]!.bbox).reduce(unionRect),
    drawn: { xs, ys: ys.slice(1), regions: regions.filter((region) => region !== title).map(up), runs: drawn.runs.filter((run) => !own.has(run)) },
  };
}

/**
 * The table a group of crossing rules makes with the text in it; null where
 * they make none: fewer than two rows or columns of cells, a frame round a
 * page or a column of text.
 */
function tableOf(
  level: readonly Rule[],
  plumb: readonly Rule[],
  runs: readonly TextRun[],
  page: number,
  pageSize: Size,
  params: TableParams,
  single = false,
): Table | null {
  const drawn = drawnOf(level, plumb, runs, params, single);
  if (!drawn) return null;
  const { xs, ys } = drawn;
  const box = { x: xs[0]!, y: ys[0]!, width: xs.at(-1)! - xs[0]!, height: ys.at(-1)! - ys[0]! };
  const read = readOf(drawn, page, params);
  const { cells } = read;
  const area = box.width * box.height;
  const filled = cells.filter((cell) => cell.text !== '').length;
  if (read.rows < (single ? 1 : params.minRows) || read.columns < params.minColumns || filled < 2) return null;
  if (cells.some((cell) => cell.lines > params.maxCellLines && cell.box.width * cell.box.height > params.columnShare * area)) return null;
  if (cells.length <= params.frameCells && area > (pageSize.width * pageSize.height) / 2) return null;

  const table: Table = { ...read, page, box, edges: [...xs], head: 0, caption: null, captionBox: null, unit: null, runs: [...drawn.runs], drawn };
  table.head = headOf(table);
  return table;
}

/** The same table with its first row as its title; as it is where that is none (see titleRow). */
function titledOf(table: Table, runs: readonly TextRun[], params: TableParams): Table {
  const title = table.drawn && titleRow(table.drawn, runs, params);
  if (!title) return table;
  const { parted: _, ...rest } = table;
  const { caption, captionBox, drawn } = title;
  const again: Table = { ...rest, ...readOf(drawn, table.page, params), titled: true, caption, captionBox, runs: [...drawn.runs], drawn };
  if (again.cells.filter((cell) => cell.text !== '').length < 2) return table;
  again.head = headOf(again);
  return again;
}

/**
 * The same table with no more of it parted by its lines of text than `only`
 * says: the lines alone do not always tell whether they are rows; how the
 * other file's table reads does (see agreed).
 */
export function reread(table: Table, only: Parted, params: TableParams): Table {
  if (!table.drawn) return table;
  const { parted: _, ...rest } = table;
  const again: Table = { ...rest, ...readOf(table.drawn, table.page, params, only) };
  again.head = headOf(again);
  again.unit ??= unitInHead(again);
  return again;
}

/**
 * The frame of a sheet among the rules of a group: the outermost on each of
 * its four sides that goes along most of that side of the sheet, and the next
 * ones in as long as nothing is written between (a double line, the border of
 * a table right inside it). A shorter one further out is that of a table which
 * goes a little past the frame. Null where a side has none, or goes on past
 * the others: those are the rules of a table drawn without its border.
 */
function frameOf(level: readonly Rule[], plumb: readonly Rule[], runs: readonly TextRun[], pageSize: Size, params: TableParams): { level: Set<Rule>; plumb: Set<Rule> } | null {
  const middles = runs.filter((run) => run.text !== '').map(({ bbox }) => ({ x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 }));
  const sides = (rules: readonly Rule[], side: number, upright: boolean): Rule[] | null => {
    const long = (rule: Rule) => rule.to - rule.from >= params.frameShare * side;
    const sorted = [...rules].sort((a, b) => a.at - b.at);
    const from = (inwards: readonly Rule[]) => {
      const out: Rule[] = [];
      for (const rule of inwards) {
        const last = out.at(-1);
        if (last) {
          const [low, high] = [Math.min(last.at, rule.at), Math.max(last.at, rule.at)];
          const between = middles.some(({ x, y }) => {
            const [across, along] = upright ? [x, y] : [y, x];
            return across > low && across < high && along > last.from && along < last.to;
          });
          if (between) break;
        }
        // A short rule in between (a mark on the frame, an edge of a table) ends nothing, and is none of it.
        if (long(rule)) out.push(rule);
      }
      return out;
    };
    const [first, last] = [from(sorted), from(sorted.toReversed())];
    return last.length === 0 || first.includes(last[0]!) ? null : [...first, ...last];
  };
  const across = sides(level, pageSize.width, false);
  const down = across && sides(plumb, pageSize.height, true);
  if (!across || !down) return null;
  const closed = (rules: readonly Rule[], ends: readonly Rule[]) => {
    const at = ends.map((rule) => rule.at);
    return rules.every(({ from, to }) => from >= Math.min(...at) - params.minCell && to <= Math.max(...at) + params.minCell);
  };
  return closed(across, down) && closed(down, across) ? { level: new Set(across), plumb: new Set(down) } : null;
}

/**
 * Where among the rules of a group one table ends and the next stands right
 * on it: at a rule across that none down goes through but at a side, with
 * other columns below it than above. A row over the full width between the two
 * is the title of the lower one, unless it is as wide as the upper one only.
 * One of them at least goes on with its columns over `listRows` rows: those
 * of a form are divided each in its own way, and are one all the same. Null
 * where there is no such place.
 */
function jointOf(level: readonly Rule[], plumb: readonly Rule[], params: TableParams): number | null {
  if (level.length === 0 || plumb.length === 0) return null;
  // The rules down go on to the frame, where the one across that closes them was taken off.
  const ys = positions([...level.map((rule) => rule.at), Math.min(...plumb.map((rule) => rule.from)), Math.max(...plumb.map((rule) => rule.to))], params.minCell);
  // Two rows at least above it, and two below.
  if (ys.length < 5) return null;
  const near = (a: number, b: number) => Math.abs(a - b) <= params.minCell;
  const levelAt: Rule[][] = ys.map(() => []);
  for (const rule of level) levelAt[nearest(ys, rule.at)]!.push(rule);
  /**
   * Whether `x` is a side of what is ruled above the top of row `n`, or of what
   * is below it: as far as the rules across go there. One that ends at an inner
   * column does not make a side of it.
   */
  const isSide = (x: number, n: number, part: 'above' | 'below') => {
    const across = (part === 'above' ? levelAt.slice(0, n) : levelAt.slice(n + 1)).flat();
    return near(x, Math.min(...across.map((rule) => rule.from))) || near(x, Math.max(...across.map((rule) => rule.to)));
  };
  /** The rules down each row. */
  const rows = ys.slice(1).map((bottom, n) => {
    const top = ys[n]!;
    return positions(
      plumb.filter((rule) => Math.min(rule.to, bottom) - Math.max(rule.from, top) >= params.cover * (bottom - top)).map((rule) => rule.at),
      params.minCell,
    );
  });
  /** Whether nothing goes through the rule over row `n` but at a side of what is above it or below. */
  const ends = (n: number) =>
    plumb
      .filter((rule) => rule.from < ys[n]! - params.minCell && rule.to > ys[n]! + params.minCell)
      .every((rule) => isSide(rule.at, n, 'above') || isSide(rule.at, n, 'below'));
  /** How many of the columns of one row are of another. */
  const shared = (a: readonly number[], b: readonly number[]) => a.filter((x) => b.some((other) => near(x, other))).length;
  const alike = (a: readonly number[], b: readonly number[]) => shared(a, b) >= params.columnsShare * Math.min(a.length, b.length);
  /** Over how many rows from `n` on, up or down, its columns go on. */
  const goesOn = (columns: readonly number[], n: number, way: 1 | -1) => {
    let count = 0;
    for (let row = n; row >= 0 && row < rows.length && shared(columns, rows[row]!) >= params.columnsShare * columns.length; row += way) count++;
    return count;
  };
  for (let below = 1; below < rows.length; below++) {
    const lower = rows[below]!.filter((x) => !isSide(x, below, 'below'));
    if (lower.length === 0 || !ends(below)) continue;
    let above = below - 1;
    /** The columns of a row over the rule: of the table that ends there, or none, in a row over the full width of one of the two. */
    const upper = (n: number) => rows[n]!.filter((x) => !isSide(x, n + 1, 'above'));
    while (above >= 0 && rows[above]!.every((x) => isSide(x, above + 1, 'above') || isSide(x, above, 'below')) && ends(above + 1)) above--;
    if (above < 0 || !ends(above + 1) || upper(above).length === 0) continue;
    if (alike(upper(above), lower)) continue;
    if (Math.max(goesOn(upper(above), above, -1), goesOn(lower, below, 1)) < params.listRows) continue;
    // The rows between them, over the full width: with the one they are as wide as.
    const wide = (a: readonly number[], b: readonly number[]) => a.length > 1 && b.length > 1 && near(a[0]!, b[0]!) && near(a.at(-1)!, b.at(-1)!);
    let first = above + 1;
    while (first < below && wide(rows[first]!, rows[above]!) && !wide(rows[first]!, rows[below]!)) first++;
    if (first >= 2 && rows.length - first >= 2) return ys[first]!;
  }
  return null;
}

/**
 * The tables of a sheet that a group of rules is, where it is more than one,
 * or none of a table alone: without the rules of the frame of the sheet the
 * others fall into groups, and each is closed with the pieces of the frame
 * that run along it. A frame inside the frame (letters and numbers between the
 * two) is taken off in the same way, and so is the rule between a table and
 * the one it stands on (see jointOf). Null where there is neither, or where
 * the frame is the border of the one table in it: one as large as its sheet.
 */
function apartOf(
  level: readonly Rule[],
  plumb: readonly Rule[],
  runs: readonly TextRun[],
  page: number,
  pageSize: Size,
  params: TableParams,
): Table[] | null {
  /** The rules taken off, whose pieces close the groups. */
  const off: { level: Rule[]; plumb: Rule[] } = { level: [], plumb: [] };
  const apart = (levelOnes: readonly Rule[], plumbOnes: readonly Rule[]): [Rule[], Rule[]][] => {
    const groupsOf = (restLevel: readonly Rule[], restPlumb: readonly Rule[]) =>
      crossingGroups(restLevel, restPlumb, params.join).flatMap((group) =>
        apart(
          group.filter((n) => n < restLevel.length).map((n) => restLevel[n]!),
          group.filter((n) => n >= restLevel.length).map((n) => restPlumb[n - restLevel.length]!),
        ),
      );
    const frame = frameOf(levelOnes, plumbOnes, runs, pageSize, params);
    if (frame) {
      off.level.push(...frame.level);
      off.plumb.push(...frame.plumb);
      return groupsOf(
        levelOnes.filter((rule) => !frame.level.has(rule)),
        plumbOnes.filter((rule) => !frame.plumb.has(rule)),
      );
    }
    const joint = jointOf(levelOnes, plumbOnes, params);
    if (joint === null) return [[[...levelOnes], [...plumbOnes]]];
    const on = (rule: Rule) => Math.abs(rule.at - joint) <= params.minCell;
    off.level.push(...levelOnes.filter(on));
    return groupsOf(
      levelOnes.filter((rule) => !on(rule)),
      plumbOnes.flatMap((rule) =>
        rule.from < joint - params.minCell && rule.to > joint + params.minCell
          ? [
              { ...rule, to: joint },
              { ...rule, from: joint },
            ]
          : [rule],
      ),
    );
  };
  const parts = apart(level, plumb).map(([levelOnes, plumbOnes]) => {
    const xs = [...levelOnes.flatMap((rule) => [rule.from, rule.to]), ...plumbOnes.map((rule) => rule.at)];
    const ys = [...plumbOnes.flatMap((rule) => [rule.from, rule.to]), ...levelOnes.map((rule) => rule.at)];
    return { level: levelOnes, plumb: plumbOnes, x: [Math.min(...xs), Math.max(...xs)] as [number, number], y: [Math.min(...ys), Math.max(...ys)] as [number, number] };
  });
  if (off.level.length === 0) return null;
  // In a strip between two of the rules taken off, the rules of a title block
  // are one again, and it is as long as those two: what no rule of its own
  // closes is a cell of it.
  const groups: typeof parts = [];
  for (const part of parts) {
    const { x, y } = part;
    const sides = y.map((at) => off.level.find((rule) => Math.abs(rule.at - at) <= params.join && rule.from <= x[0] + params.join && rule.to >= x[1] - params.join));
    if (sides.every((rule) => rule !== undefined) && y[1] - y[0] <= params.stripShare * pageSize.height) {
      part.x = [Math.max(...sides.map((rule) => rule.from)), Math.min(...sides.map((rule) => rule.to))];
      const strip = groups.find((one) => one.x.every((at, n) => at === part.x[n]) && one.y.every((at, n) => Math.abs(at - y[n]!) <= params.join));
      if (strip) {
        strip.level.push(...part.level);
        strip.plumb.push(...part.plumb);
        continue;
      }
    }
    groups.push(part);
  }
  // A line of text between a table and a rule taken off over it, closed at
  // both ends, is its title in a row of its own.
  for (const { x, y } of groups) {
    const over = off.level.filter((rule) => rule.at < y[0] - params.minCell && rule.from <= x[0] + params.join && rule.to >= x[1] - params.join);
    const top = Math.max(...over.map((rule) => rule.at));
    if (!x.every((side) => off.plumb.some((rule) => Math.abs(rule.at - side) <= params.join && rule.from <= top + params.join && rule.to >= y[0] - params.join))) continue;
    const between = runs.map(placedOf).filter((run) => run.text !== '' && run.middle > top && run.middle < y[0] && run.right > x[0] && run.left < x[1]);
    if (between.length === 0 || linesOf(between, params.lineTolerance).length > 1) continue;
    if (y[0] - top <= params.captionGap * Math.max(...between.map((run) => run.size))) y[0] = top;
  }

  /** The piece of a rule along the side of a box: `across` from one side of the box to the other, `along` its length. None of one that goes through it. */
  const piece = (rule: Rule, [first, last]: [number, number], along: [number, number]): Rule[] =>
    ((rule.at >= first - params.join && rule.at <= first + params.minCell) || (rule.at >= last - params.minCell && rule.at <= last + params.join)) &&
    rule.from < along[1] &&
    rule.to > along[0]
      ? [{ at: rule.at, from: Math.max(rule.from, along[0]), to: Math.min(rule.to, along[1]) }]
      : [];
  const tables = groups.flatMap(({ level: levelOnes, plumb: plumbOnes, x, y }) => {
    const table = tableOf(
      [...levelOnes, ...off.level.flatMap((rule) => piece(rule, y, x))],
      [...plumbOnes, ...off.plumb.flatMap((rule) => piece(rule, x, y))],
      runs,
      page,
      pageSize,
      params,
    );
    return table ? [table] : [];
  });
  if (tables.length > 1) return tables;

  // A place as large as a drawing is one: the frame is none of a table's.
  const drawn = drawnOf(level, plumb, runs, params, false);
  const sheet = pageSize.width * pageSize.height;
  const place = ({ xs, ys }: Drawn, { c0, c1, r0, r1 }: Region) => (xs[c1 + 1]! - xs[c0]!) * (ys[r1 + 1]! - ys[r0]!);
  if (drawn?.regions.some((region) => place(drawn, region) >= params.drawingShare * sheet)) return tables;
  const whole = tableOf(level, plumb, runs, page, pageSize, params);
  if (!whole) return tables;
  const near = (a: Rect, b: Rect) =>
    Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.x + a.width - b.x - b.width), Math.abs(a.y + a.height - b.y - b.height)) <= params.minCell;
  return tables.length === 0 || near(tables[0]!.box, whole.box) ? null : tables;
}

/**
 * The tables of a page drawn with rules, from the top of the page down. A
 * grid that holds another one is a frame round it, not a table; on a sheet
 * of a drawing (`sheet`) neither is the frame of the sheet: there the tables
 * ruled against it are found on their own. `runs` are the page's text runs;
 * each table says which of them are in it.
 */
export function findTables(
  strokes: readonly VisibleStroke[],
  runs: readonly TextRun[],
  page: number,
  pageSize: Size,
  params: TableParams,
  sheet = false,
): Table[] {
  const rules = rulesOf(strokes, runs, params);
  if (!rules) return [];
  const { level, plumb } = rules;
  const found: Table[] = [];
  const left: [Rule[], Rule[]][] = [];
  for (const group of crossingGroups(level, plumb, params.join)) {
    const levelOnes = group.filter((n) => n < level.length).map((n) => level[n]!);
    const plumbOnes = group.filter((n) => n >= level.length).map((n) => plumb[n - level.length]!);
    const inner = sheet ? apartOf(levelOnes, plumbOnes, runs, page, pageSize, params) : null;
    if (inner) {
      found.push(...inner);
      continue;
    }
    const table = tableOf(levelOnes, plumbOnes, runs, page, pageSize, params);
    if (table) found.push(table);
    else left.push([levelOnes, plumbOnes]);
  }
  const inside = (inner: Rect, outer: Rect) =>
    inner !== outer &&
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height;
  const kept = found.filter((table) => !found.some((other) => inside(other.box, table.box))).sort((a, b) => a.box.x - b.box.x);
  // Side by side over the same rows, the one on the right without names: one table.
  for (let n = 0; n < kept.length; n++) {
    for (let m = n + 1; m < kept.length; m++) {
      const both = besideOf(kept[n]!, kept[m]!, params);
      if (!both) continue;
      kept[n] = both;
      kept.splice(m, 1);
      m = n;
    }
  }
  const tables = kept.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  // One row above every table of the page, the first: maybe the last row of
  // a table that began on the page before.
  const top = tables[0]?.box.y ?? Infinity;
  let single: Table | null = null;
  for (const [levelOnes, plumbOnes] of left) {
    const row = tableOf(levelOnes, plumbOnes, runs, page, pageSize, params, true);
    if (row && row.box.y + row.box.height <= top + params.join && (!single || row.box.y < single.box.y)) single = row;
  }
  if (single) tables.unshift({ ...single, single: true });
  const taken = new Set(tables.flatMap((table) => table.runs));
  const free = runs.map((_, n) => n).filter((n) => !taken.has(n));
  return tables.map((table) => {
    if (table.single) return table;
    const { caption, captionBox, unit } = captionOf(table.box, runs, free, params);
    // Without a title over it, its first row may be that, on a sheet; in
    // flowing text that may be the rest of a table of the page before.
    const own = sheet && caption === null ? titledOf(table, runs, params) : table;
    const named = own.titled ? { captionBox: captionBox && own.captionBox ? unionRect(captionBox, own.captionBox) : own.captionBox } : { caption, captionBox };
    return { ...own, ...named, unit: unit ?? unitInHead(own) };
  });
}
