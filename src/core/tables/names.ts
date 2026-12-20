import { cellAt, isFigure, nameColumn, type Table, type TableCell } from './grid';

/** Text that says something: not empty, not a dash. */
const said = (text: string) => text !== '' && !/^[-‐‑–—―−－ー…]+$/u.test(text.replace(/\s/gu, ''));

/** The cells of a column of its own below the header, top to bottom. */
const ownCells = (table: Table, column: number) =>
  table.cells.filter((cell) => cell.column === column && cell.columns === 1 && cell.row >= table.head).sort((a, b) => a.row - b.row);

/**
 * A column that numbers the rows: whole numbers going up down it, mostly one
 * at a time (a number can be left out), or from 1 again in a new group;
 * three at least.
 */
function numbering(table: Table, column: number): boolean {
  const numbers = ownCells(table, column)
    .filter((cell) => cell.text !== '')
    .map((cell) => (/^\d{1,4}$/u.test(cell.text) ? Number(cell.text) : NaN));
  if (numbers.length < 3 || numbers.some((n) => Number.isNaN(n))) return false;
  let skips = 0;
  for (let at = 1; at < numbers.length; at++) {
    const step = numbers[at]! - numbers[at - 1]!;
    if (step <= 0 && numbers[at] !== 1) return false;
    if (step > 1) skips++;
  }
  return skips <= Math.max(1, 0.2 * (numbers.length - 1));
}

/** The first column right of the names whose own cells below the header mostly hold figures (not their numbers); the number of columns where none does. */
function figureColumn(table: Table, names: number): number {
  for (let column = names + 1; column < table.columns; column++) {
    if (numbering(table, column)) continue;
    let filled = 0;
    let figures = 0;
    for (const cell of table.cells) {
      if (cell.column !== column || cell.row < table.head || !said(cell.text)) continue;
      filled++;
      if (isFigure(cell.text)) figures++;
    }
    if (filled > 0 && figures * 2 >= filled) return column;
  }
  return table.columns;
}

// What the rows and the columns of a table are called: what the list says a
// change is in (「71 A 1」 × 「コンクリート量 V」), and what a row and a column
// of one file are paired with in the other by.

export interface TableNames {
  /**
   * For each row, its names from the outside in: the groups it is in (a cell
   * over several rows beside it), then its own. None for a row of the header.
   */
  rows: string[][];
  /**
   * For each row, as few of its last names as no other row ends with
   * (「流動資産」, 「【事業会社】 資産合計」 beside 「資産の部 資産合計」): what a
   * line of the list writes (see shortestEnd).
   */
  rowShort: string[][];
  /** For each column, the cells of the header above it, from the top. */
  columns: string[][];
  /** For each column, as many of those as tell it from the other columns (see shortest). */
  short: string[][];
  /**
   * For each row, its number where a column numbers the rows (「序号」, 「No.」:
   * 1, 2, 3 down the table); null where none does. Not one of its names: a row
   * put in numbers every row after it anew.
   */
  numbers: (string | null)[];
  /** The columns that number the rows. */
  numbering: number[];
}

/** Where the names of the rows are: the columns from `first` to `values`, of which those `counted` number the rows; `own` is that of their own names. */
function nameColumns(table: Table): { first: number; values: number; counted: Set<number>; own: number } {
  const first = nameColumn(table);
  const values = figureColumn(table, first);
  const counted = new Set<number>();
  for (let column = first; column < values; column++) if (numbering(table, column)) counted.add(column);
  // The column of the rows' own names: the first in which half the rows at
  // least have a cell of their own with text. Cells left of it are groups
  // the rows are in (「一辺 1.5m」「平型」 beside 「コンクリート」); cells right of
  // it before the figures say more of the row (its unit), not its name.
  const body = table.rows - table.head;
  for (let column = first; column < Math.min(values, table.columns); column++) {
    if (counted.has(column)) continue;
    let count = 0;
    for (let row = table.head; row < table.rows; row++) {
      const cell = cellAt(table, row, column);
      if (cell.text !== '' && cell.row === row && cell.rows === 1) count++;
    }
    if (count * 2 >= body) return { first, values, counted, own: column };
  }
  return { first, values, counted, own: first };
}

/** The columns of the groups the rows are in: left of their own names, but for those that number them. */
export function groupColumns(table: Table): number[] {
  const { first, counted, own } = nameColumns(table);
  const columns: number[] = [];
  for (let column = first; column < own; column++) if (!counted.has(column)) columns.push(column);
  return columns;
}

/** A part of the row above it, a name in brackets: 「(うち二輪車)」, 「<利益率>」 (not 「(10,343)」). */
const PART = /^[(（<＜〈《].*\p{L}.*[)）>＞〉》]$/u;

export function namesOf(table: Table): TableNames {
  const { first, values, counted, own: ownColumn } = nameColumns(table);
  const own: (TableCell | null)[] = [];
  const rows: string[][] = [];
  const numbers: (string | null)[] = [];
  /** The column where each row's names begin; null where it has none. */
  const starts: (number | null)[] = [];
  for (let row = 0; row < table.rows; row++) {
    const names: string[] = [];
    let number: string | null = null;
    let cell: TableCell | null = null;
    let start: number | null = null;
    if (row >= table.head) {
      for (let column = first; column < Math.max(values, ownColumn + 1) && column < table.columns; ) {
        const next = cellAt(table, row, column);
        // Figures are the row's values, not more of its name.
        if (names.length > 0 && isFigure(next.text) && !counted.has(next.column)) break;
        column = next.column + next.columns;
        // The number of the row, its name after it.
        if (counted.has(next.column) && next.columns === 1) {
          if (next.text !== '') number = next.text;
          continue;
        }
        // Empty: where the names are indented, or a group the row is in has no name.
        if (next.text === '') continue;
        cell = next;
        start ??= cell.column;
        names.push(cell.text);
        // Its own name: in the column of names, or right of it where that is empty.
        if (column > ownColumn) break;
      }
    }
    rows.push(names);
    numbers.push(number);
    own.push(names.length > 0 ? cell : null);
    starts.push(start);
  }

  // A row set in under a heading: its names begin a column or more in, the
  // cells before them empty, under a row whose name reaches over them
  // (「営業利益増減要因」 over 「販売費及び一般管理費」). It is in that heading's
  // group. The nearest row above whose names begin further out is the one,
  // but for a part of the row above it (「(うち二輪車)」); where its name does
  // not reach over (names side by side: one standard's, then another's), the
  // row is in no heading.
  const part = (row: number) => rows[row]!.length > 0 && PART.test(rows[row]!.at(-1)!);
  for (let row = table.head; row < table.rows; row++) {
    const start = starts[row];
    if (start == null || part(row)) continue;
    for (let above = row - 1; above >= table.head; above--) {
      const outer = starts[above];
      if (outer == null || outer >= start || part(above)) continue;
      const over = cellAt(table, above, start);
      if (over.text !== '' && over.column < start && over.row <= above) rows[row] = [...rows[above]!, ...rows[row]!];
      break;
    }
  }
  // A part of the row above it: of that row, the nearest one above that is
  // not a part itself, its names as far out or further (「<利益率>」 of each
  // profit, 「(うち二輪車)」 of each line).
  for (let row = table.head; row < table.rows; row++) {
    const start = starts[row];
    if (start == null || !part(row)) continue;
    for (let above = row - 1; above >= table.head; above--) {
      const outer = starts[above];
      if (outer == null || outer > start || part(above)) continue;
      rows[row] = [...rows[above]!, ...rows[row]!];
      break;
    }
  }

  // A name more than one row has: with the name of the row above it that is
  // less indented in the same column (「日本」 under each line of business) —
  // where that row is a heading (its name and nothing else: 「【金融子会社】」),
  // only over the rows down to a rule across the column; and then, where
  // that leaves names still the same, with the name of the nearest row above
  // whose name is its own (「<利益率>」 under each profit). The groups a row
  // and the one it is named by are both in, it is in once.
  const key = (names: readonly string[]) => names.join('\u0000');
  const counts = (all: readonly (readonly string[])[]) => {
    const count = new Map<string, number>();
    for (const names of all) if (names.length > 0) count.set(key(names), (count.get(key(names)) ?? 0) + 1);
    return count;
  };
  const by = (parent: readonly string[], names: readonly string[]) => {
    let shared = 0;
    while (shared < names.length - 1 && parent[shared] === names[shared]) shared++;
    return [...parent, ...names.slice(shared)];
  };
  const bare = (row: number) => {
    const cell = own[row]!;
    for (let column = cell.column + cell.columns; column < table.columns; column++) if (cellAt(table, row, column).text !== '') return false;
    return true;
  };
  const ruledBetween = (above: number, row: number, column: number) => {
    for (let r = above + 1; r <= row; r++) {
      const cell = cellAt(table, r, column);
      if (cell.row === r && cell.ruled) return true;
    }
    return false;
  };
  const before = counts(rows);
  const named = rows.map((names) => [...names]);
  for (let row = table.head; row < table.rows; row++) {
    const indent = own[row]?.indent;
    if (indent == null || before.get(key(rows[row]!)) === 1 || rows[row]!.length === 0) continue;
    const column = own[row]!.column;
    for (let above = row - 1; above >= table.head; above--) {
      const outer = own[above];
      if (!outer || outer.column !== column || outer.indent == null || key(rows[above]!) === key(rows[row]!)) continue;
      if (outer.indent >= indent - 2 || (bare(above) && ruledBetween(above, row, column))) continue;
      named[row] = by(rows[above]!, rows[row]!);
      break;
    }
  }
  const then = counts(named);
  const done = named.map((names) => [...names]);
  for (let row = table.head; row < table.rows; row++) {
    if (named[row]!.length === 0 || then.get(key(named[row]!)) === 1) continue;
    for (let above = row - 1; above >= table.head; above--) {
      if (named[above]!.length === 0 || then.get(key(named[above]!)) !== 1) continue;
      done[row] = by(named[above]!, named[row]!);
      break;
    }
  }

  const columns: string[][] = [];
  for (let column = 0; column < table.columns; column++) {
    const names: string[] = [];
    let last: TableCell | null = null;
    for (let row = 0; row < table.head; row++) {
      const cell = cellAt(table, row, column);
      if (cell === last) continue;
      last = cell;
      if (cell.text !== '' && names.at(-1) !== cell.text) names.push(cell.text);
    }
    columns.push(names);
  }
  return { rows: done, rowShort: shortestEnd(done), columns, short: shortest(columns), numbers, numbering: [...counted] };
}

/**
 * Names that are each a list (of the cells of the groups a row is in, then
 * its own) as few of their last ones as no other list ends with: 「平型
 * コンクリート」 beside 「凸型 コンクリート」, 「鉄筋」 alone. The groups the
 * rows of a table share say little where the list has room for a few words;
 * the name a row is known by is its own. Lists that are the same are kept
 * whole; an empty one stays empty.
 */
export function shortestEnd(paths: readonly (readonly string[])[]): string[][] {
  const key = (path: readonly string[], take: number) => path.slice(-take).join('\u0000');
  return paths.map((path, n) => {
    for (let take = 1; take < path.length; take++) {
      const end = key(path, take);
      if (!paths.some((other, m) => m !== n && other.length >= take && key(other, take) === end)) return path.slice(-take);
    }
    return [...path];
  });
}

/**
 * Names that are each a list (of the cells of a header, from the top) as
 * short as they can be and still tell them apart: the last of each
 * (「実績」), and before it, while others have the names kept so far, the
 * one that parts it from most of them, of those as good the one higher up
 * (「2013年度 実績」, 「第4四半期 2014年度 実績」, 「通期 実績」).
 */
export function shortest(paths: readonly (readonly string[])[]): string[][] {
  return paths.map((path, n) => {
    if (path.length === 0) return [];
    const kept = new Set<number>([path.length - 1]);
    let others = paths.filter((other, m) => m !== n && other.at(-1) === path.at(-1));
    while (others.length > 0) {
      let best = -1;
      let parted = 0;
      for (let at = 0; at < path.length - 1; at++) {
        if (kept.has(at)) continue;
        const count = others.filter((other) => other[at] !== path[at]).length;
        if (count > parted) [best, parted] = [at, count];
      }
      // Nothing more tells them apart: the same names.
      if (best < 0) break;
      kept.add(best);
      others = others.filter((other) => other[best] === path[best]);
    }
    return [...kept].sort((a, b) => a - b).map((at) => path[at]!);
  });
}

/** A name, not a figure: a letter, kana or kanji in it (φ250 is a figure). */
export const worded = (text: string) => /\p{L}/u.test(text.replace(/[φΦ]/gu, ''));

/**
 * How many columns have words over them, each its own: the names of a table,
 * not the figures of a drawing (「275」 over 「30」), nor one word over all.
 */
export function wordedColumns(names: TableNames): number {
  return new Set(names.columns.filter((path) => path.some(worded)).map((path) => path.join('\u0000'))).size;
}
