import type { Rect } from '../geometry';
import type { TableParams } from '../params';
import type { ChangePart, PageSpan, TableWhere } from '../report';
import { agreed } from './agree';
import { align, anchors, differing, keyOf, shared } from './align';
import { cellAt, joinText, titleOf, type Table, type TableCell } from './grid';
import { columnOver, commonNames, ownNames, rowBeside, rowOver, wordedColumns, type TableNames } from './names';
import { headed, listsOf, rowCells, type Named, type Whole } from './whole';

// Two files' tables, cell by cell. A table is the one in the other file that
// has (mostly) the same names of rows and columns, or the same cells; their
// rows are paired by name, then their columns by name, and what differs is
// said of the cell, the row or the column it is in.

/** What changed in a table: a cell, or a cell of its header; a whole row or column put in or taken out. */
export interface TableChange {
  part: 'cell' | 'head' | 'row' | 'column';
  kind: 'added' | 'removed' | 'changed';
  /** The title of the table, with the unit of its figures (see titleOf): the new file's, or the old one's where the new has none. */
  caption: string | null;
  /** The names of the row (the new file's, but for a row taken out); none for a column or a cell of the header. */
  row: string[];
  /** As few of them as tell it from the other rows of its table (see shortestEnd). */
  rowShort: string[];
  /** So many of the last of both are cells beside it, no names of its own (see TableNames.beside). */
  beside: number;
  /** The number of the row, where a column numbers them. */
  number: string | null;
  /** The row of the new table it is in (of the old one, for a row taken out); -1 for the header and a column. */
  at: number;
  /** The names of the column (likewise); none for a row. */
  column: string[];
  /** As many of them as tell it from the other columns of its table. */
  short: string[];
  /** The text of the cell, or of the row's or the column's cells one after the other; null for none. */
  oldValue: string | null;
  newValue: string | null;
  /** Where it is in each file; where one has nothing of it, a box of no height (a row) or no width (a column) where it would stand. */
  oldSpans: PageSpan[];
  newSpans: PageSpan[];
  /**
   * A row put in or taken out: its cells that have text, each with the names
   * of its column; a column, each with the names of its row.
   */
  cells?: NamedCell[];
}

/** What two tables have the same and what they have not. */
export interface TableMatch {
  /** From the top: the header, then row by row. */
  changes: TableChange[];
  /** The cells that say the same in both, empty ones too: of the old table and of the new (a name in two cells of the one, in one of the other). */
  same: [TableCell[], TableCell[]][];
}

/** Between the cells of a row or a column put in or taken out. */
export const CELL_SEPARATOR = ' | ';

/** A cell of a row or a column put in or taken out, with the names of where it is in it. */
export type NamedCell = { value: string } & ({ column: string[]; short: string[] } | { row: string[] });

/** The cells of a row that have text, each with the names of its column, or its columns (see columnOver). */
const columnNamed = (cells: readonly TableCell[], names: TableNames): NamedCell[] =>
  cells
    .filter((cell) => cell.text !== '')
    .map((cell) => {
      const { names: column, short } = columnOver(names, cell.column, cell.columns);
      return { value: cell.text, column, short };
    });

/** The cells of a column that have text, each with the names of its row, or its rows (see rowOver); of a row with none, its number. */
const rowNamed = (cells: readonly TableCell[], names: TableNames): NamedCell[] =>
  cells
    .filter((cell) => cell.text !== '')
    .map((cell) => {
      const { names: row } = rowOver(names, cell.row, cell.rows);
      const number = cell.rows === 1 ? names.numbers[cell.row] : null;
      return { value: cell.text, row: row.length === 0 && number ? [number] : row };
    });

/** The distinct cells of a column below the header, top to bottom. */
function columnCells(table: Table, column: number): TableCell[] {
  const cells: TableCell[] = [];
  for (let row = table.head; row < table.rows; row++) {
    const cell = cellAt(table, row, column);
    if (cells.at(-1) !== cell) cells.push(cell);
  }
  return cells;
}

/** The share of their names (of rows and columns) that two tables have both, and the share of their cells. */
function alikeBy(a: Whole, b: Whole): { names: number; cells: number } {
  const names = ({ names }: Whole) => {
    const all = [...names.rows.map((_, row) => ownNames(names, row)), ...names.columns];
    return [...new Set(all.map((path) => keyOf(path.join(''))).filter((key) => key !== ''))];
  };
  const cells = (whole: Whole) => whole.table.cells.map((cell) => keyOf(cell.text)).filter((key) => key !== '');
  const [na, nb] = [names(a), names(b)];
  const both = shared(na, nb);
  const [ca, cb] = [cells(a), cells(b)];
  return {
    names: both === 0 ? 0 : both / (na.length + nb.length - both),
    cells: ca.length === 0 || cb.length === 0 ? 0 : shared(ca, cb) / Math.max(ca.length, cb.length),
  };
}

/** How alike two tables are: the share of their names, or of their cells, that they have both. */
export function alikeTables(a: Whole, b: Whole): number {
  const by = alikeBy(a, b);
  return Math.max(by.names, by.cells);
}

/**
 * Whether a table found reads as one, to be compared cell by cell: text in
 * half its cells at least, or words over most of its columns (a table of
 * marks: 「○」 here and there). The rules of a drawing make grids too, with a
 * few of its figures in them (「100」, 「h3」): their text is compared as
 * text, with the rest of the page.
 */
export function readsAsTable(whole: Whole): boolean {
  const { table, names } = whole;
  const filled = table.cells.filter((cell) => cell.text !== '').length;
  if (filled * 2 >= table.cells.length) return true;
  const own = wordedColumns(names);
  return own >= 2 && own * 2 >= table.columns;
}

/**
 * Which of the tables of the old file is which of the new one: as alike as
 * `pairShare` at least, the most alike first, wherever they stand (a table
 * moved to an appendix is the same table); of tables as alike (the same
 * table on several pages), those that stand as far into their files.
 */
export function pairTables(older: readonly Whole[], newer: readonly Whole[], params: TableParams): [number, number][] {
  const candidates: { i: number; j: number; alike: number; cells: number; shape: number }[] = [];
  older.forEach((a, i) =>
    newer.forEach((b, j) => {
      const by = alikeBy(a, b);
      const alike = Math.max(by.names, by.cells);
      if (alike < params.pairShare) return;
      const shape = a.table.rows === b.table.rows && a.table.columns === b.table.columns ? 0 : 1;
      candidates.push({ i, j, alike, cells: by.cells, shape });
    }),
  );
  // As alike: those with more cells the same (tables of the same names a page
  // each, one for each size of pipe, are told apart by their figures); then
  // those of the same shape (two tables of one page with the same figures in
  // them, one a column wider); then those in the same place among the tables
  // of their files.
  candidates.sort(
    (x, y) =>
      y.alike - x.alike ||
      y.cells - x.cells ||
      x.shape - y.shape ||
      Math.abs(x.i - x.j) - Math.abs(y.i - y.j) ||
      x.i - y.i,
  );
  const [usedA, usedB] = [new Set<number>(), new Set<number>()];
  const pairs: [number, number][] = [];
  for (const { i, j } of candidates) {
    if (usedA.has(i) || usedB.has(j)) continue;
    usedA.add(i);
    usedB.add(j);
    pairs.push([i, j]);
  }
  return pairs.sort((x, y) => x[1] - y[1]);
}

/** A box round boxes on one page. */
function around(boxes: readonly Rect[]): Rect {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

/** Where a cell is. */
const spanOf = (cell: TableCell): PageSpan => ({ page: cell.page, box: cell.box });

/**
 * Where a row is: across all of its cells, at the height it has of its own.
 * A cell that goes on over other rows (the name of a group) is not only its.
 */
function rowSpan(cells: readonly TableCell[]): PageSpan {
  const boxes = cells.map((cell) => cell.box);
  const y = Math.max(...boxes.map((box) => box.y));
  const bottom = Math.min(...boxes.map((box) => box.y + box.height));
  return { page: cells[0]!.page, box: { ...around(boxes), y, height: bottom - y } };
}

/**
 * Where a column is, likewise as wide as it is of its own: on each of its
 * pages, and in each of the lists set side by side there (it goes on at the
 * top of the next).
 */
function columnSpans(cells: readonly TableCell[]): PageSpan[] {
  const pieces: TableCell[][] = [];
  for (const cell of cells) {
    const last = pieces.at(-1)?.at(-1);
    if (last && last.page === cell.page && cell.box.y >= last.box.y) pieces.at(-1)!.push(cell);
    else pieces.push([cell]);
  }
  return pieces.map((piece) => {
    const boxes = piece.map((cell) => cell.box);
    const x = Math.max(...boxes.map((box) => box.x));
    const right = Math.min(...boxes.map((box) => box.x + box.width));
    return { page: piece[0]!.page, box: { ...around(boxes), x, width: right - x } };
  });
}

const valueOf = (cells: readonly TableCell[]) => {
  const texts = cells.map((cell) => cell.text).filter((text) => text !== '');
  return texts.length === 0 ? null : texts.join(CELL_SEPARATOR);
};

/** Cells of one row, or of the header, that changed are one thing to look at, however many they are. */
const together = (change: TableChange, last: TableChange | undefined) =>
  last !== undefined &&
  (change.part === 'cell' || change.part === 'head') &&
  change.part === last.part &&
  change.at === last.at;

/** How much a list of changes gives to read: the characters that differ, and one for each thing to look at. */
function costOf(changes: readonly TableChange[]): number {
  let cost = 0;
  changes.forEach((change, n) => {
    if (!together(change, changes[n - 1])) cost++;
    cost += differing(keyOf(change.oldValue ?? ''), keyOf(change.newValue ?? ''));
  });
  return cost;
}

/**
 * What changed from one table to the other as they are read, list by list.
 * Which rows are the header is told by what is in them, and may come out
 * otherwise in the other file (a row taken out, a cell parted): of the two
 * numbers, or each its own, those that leave the least to say.
 */
function matchOf(a: Whole, b: Whole, params: TableParams): TableMatch & { cost: number } {
  const [ha, hb] = [a.table.head, b.table.head];
  const rows = Math.min(a.table.rows, b.table.rows);
  const heads = [Math.max(ha, hb), Math.min(ha, hb)].filter((head) => head < rows).map((head) => [head, head] as const);
  let best: (TableMatch & { cost: number }) | null = null;
  for (const [i, j] of ha === hb ? [[ha, hb] as const] : [[ha, hb] as const, ...heads]) {
    const [x, y] = [headed(a, i), headed(b, j)];
    const [xs, ys] = [listsOf(x), listsOf(y)];
    const match: TableMatch = { changes: [], same: [] };
    if (xs.length === ys.length) {
      let above = 0;
      xs.forEach((list, n) => {
        const { changes, same } = between(list, ys[n]!, params);
        for (const change of changes) match.changes.push(change.at < 0 ? change : { ...change, at: change.at + above });
        match.same.push(...same);
        above += Math.max(list.table.rows, ys[n]!.table.rows);
      });
    } else {
      Object.assign(match, between(x, y, params));
    }
    const cost = costOf(match.changes);
    if (!best || cost < best.cost) best = { ...match, cost };
  }
  return best!;
}

/** What changed from one table to the other, and what stayed the same. */
export function matchTables(a: Whole, b: Whole, params: TableParams): TableMatch {
  const read = matchOf(a, b, params);
  const again = read.changes.length === 0 ? null : agreed(a, b, params);
  const other = again && matchOf(...again, params);
  const { changes, same } = other && other.cost <= read.cost ? other : read;
  return { changes, same };
}

/** What changed from one table to the other, from the top: the header, then row by row. */
export const compareTables = (a: Whole, b: Whole, params: TableParams): TableChange[] => matchTables(a, b, params).changes;

/** What one list and the other have the same, and what they have not. */
function between(a: Named, b: Named, params: TableParams): TableMatch {
  const [ta, tb] = [a.table, b.table];
  const caption = titleOf(tb) ?? titleOf(ta);

  // Rows of the body by their names; rows without one, or between, by their cells.
  const bodyA = ta.rows - ta.head;
  const bodyB = tb.rows - tb.head;
  const rowKey = (whole: Named, row: number) => keyOf(ownNames(whole.names, row).join('\u0000'));
  const rowCellKeys = (table: Table, row: number) =>
    rowCells(table, row)
      .map((cell) => keyOf(cell.text))
      .filter((key) => key !== '');
  const rowAlike = (i: number, j: number) => {
    const [ka, kb] = [rowCellKeys(ta, ta.head + i), rowCellKeys(tb, tb.head + j)];
    return ka.length === 0 || kb.length === 0 ? 0 : shared(ka, kb) / Math.max(ka.length, kb.length);
  };
  const rows = align(
    bodyA,
    bodyB,
    (i, j) => {
      const key = rowKey(a, ta.head + i);
      return key !== '' && key === rowKey(b, tb.head + j);
    },
    rowAlike,
    params.pairShare,
  ).map(([i, j]) => [ta.head + i, tb.head + j] as [number, number]);

  // Columns by their names; without one, or between, by their cells in the rows paired.
  const columnKey = (whole: Named, column: number) => keyOf(whole.names.columns[column]!.join(''));
  const columnAlike = (i: number, j: number) => {
    let filled = 0;
    let same = 0;
    for (const [ra, rb] of rows) {
      const [ka, kb] = [keyOf(cellAt(ta, ra, i).text), keyOf(cellAt(tb, rb, j).text)];
      if (ka === '' && kb === '') continue;
      filled++;
      if (ka === kb) same++;
    }
    return filled === 0 ? 0 : same / filled;
  };
  const columns = align(
    ta.columns,
    tb.columns,
    (i, j) => {
      const key = columnKey(a, i);
      return key !== '' && key === columnKey(b, j);
    },
    columnAlike,
    params.pairShare,
  );

  // Each change with where it stands in the new table, for their order: the
  // header and the columns first, left to right; then row by row.
  const found: { row: number; column: number; change: TableChange }[] = [];
  const same: TableMatch['same'] = [];
  const add = (row: number, column: number, change: Omit<TableChange, 'caption'>) =>
    found.push({ row, column, change: { caption, ...change } });
  // A cell over two rows or columns, where the other file has two, is
  // compared with each; but an empty one beside it is only what the cell
  // over both was parted into, not a cell emptied or filled in.
  const seen = new Set<string>();
  const seenA = new Set<TableCell>();
  const seenB = new Set<TableCell>();
  const indexA = new Map(ta.cells.map((cell, n) => [cell, n]));
  const indexB = new Map(tb.cells.map((cell, n) => [cell, n]));

  // The header: the names over each two columns, from the top. A name in
  // two cells of the one and in one of the other (「容量」 over 「(L)」) is the
  // same name.
  const headOver = (table: Table, column: number) => {
    const cells = new Set<TableCell>();
    for (let row = 0; row < table.head; row++) cells.add(cellAt(table, row, column));
    return [...cells];
  };
  const textOf = (cells: readonly TableCell[]) => cells.reduce((text, cell) => joinText(text, cell.text), '');
  /** Where some of the cells over a column are; where none of them is it: the empty one, or all of the header there. */
  const headSpan = (cells: readonly TableCell[], all: readonly TableCell[]): PageSpan => {
    const empty = all.filter((cell) => cell.text === '').slice(0, 1);
    const at = cells.length > 0 ? cells : empty.length > 0 ? empty : all;
    return { page: at[0]!.page, box: around(at.map((cell) => cell.box)) };
  };
  /** Two pieces of the two tables, each given once: whether they are new here. */
  const first = (left: readonly TableCell[], right: readonly TableCell[]) => {
    const key = `${left.map((cell) => indexA.get(cell)).join()}:${right.map((cell) => indexB.get(cell)).join()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  if (ta.head > 0 && tb.head > 0) {
    for (const [ca, cb] of columns) {
      const [allA, allB] = [headOver(ta, ca), headOver(tb, cb)];
      const [as, bs] = [allA.filter((cell) => cell.text !== ''), allB.filter((cell) => cell.text !== '')];
      const differ: [TableCell[], TableCell[]][] = [];
      let [i, j] = [0, 0];
      for (const [m, n] of [
        ...anchors(as.length, bs.length, (m, n) => keyOf(as[m]!.text) === keyOf(bs[n]!.text)),
        [as.length, bs.length] as const,
      ]) {
        const [left, right] = [as.slice(i, m), bs.slice(j, n)];
        [i, j] = [m + 1, n + 1];
        if (m < as.length && first([as[m]!], [bs[n]!])) same.push([[as[m]!], [bs[n]!]]);
        if (keyOf(textOf(left)) === keyOf(textOf(right))) {
          if (left.length > 0 && first(left, right)) same.push([left, right]);
          continue;
        }
        if (left.length === right.length) left.forEach((cell, k) => differ.push([[cell], [right[k]!]]));
        else differ.push([left, right]);
      }
      for (const [left, right] of differ) {
        const partOf = (cells: readonly TableCell[], before: ReadonlySet<TableCell>) => cells.length > 0 && cells.every((cell) => before.has(cell));
        const again = (right.length === 0 && partOf(left, seenA)) || (left.length === 0 && partOf(right, seenB));
        if (again || !first(left, right)) continue;
        const last = right.at(-1);
        const named = b.names.columns[cb]!.length > 0;
        const column =
          last && last.columns > 1
            ? commonNames(Array.from({ length: last.columns }, (_, n) => b.names.columns[last.column + n]))
            : named
              ? b.names.columns[cb]!
              : a.names.columns[ca]!;
        add(-1, cb, {
          part: 'head',
          kind: left.length === 0 ? 'added' : right.length === 0 ? 'removed' : 'changed',
          at: -1,
          row: [],
          rowShort: [],
          beside: 0,
          number: null,
          column,
          short: last && last.columns > 1 ? column : named ? b.names.short[cb]! : a.names.short[ca]!,
          oldValue: left.length === 0 ? null : textOf(left),
          newValue: right.length === 0 ? null : textOf(right),
          oldSpans: [headSpan(left, allA)],
          newSpans: [headSpan(right, allB)],
        });
      }
      for (const cell of allA) seenA.add(cell);
      for (const cell of allB) seenB.add(cell);
    }
  }

  for (const [ra, rb] of rows) {
    for (const [ca, cb] of columns) {
      // The number of a row paired by its name is not a change of it: rows put in or taken out before it renumber it.
      if (a.names.numbering.includes(ca) && b.names.numbering.includes(cb)) continue;
      const [cellA, cellB] = [cellAt(ta, ra, ca), cellAt(tb, rb, cb)];
      if (!first([cellA], [cellB])) continue;
      const again = (seenA.has(cellA) && cellB.text === '') || (seenB.has(cellB) && cellA.text === '');
      seenA.add(cellA);
      seenB.add(cellB);
      if (keyOf(cellA.text) === keyOf(cellB.text)) same.push([[cellA], [cellB]]);
      if (again || keyOf(cellA.text) === keyOf(cellB.text)) continue;
      // Over several rows or columns in both files, it is named by all of
      // them; where it is only one of them in either, by that one.
      const [down, across] = [cellA.rows > 1 && cellB.rows > 1, cellA.columns > 1 && cellB.columns > 1];
      const rowOf = ({ names }: Named, cell: TableCell, row: number) =>
        down ? rowOver(names, cell.row, cell.rows) : rowBeside(names, row, cell.text);
      const columnOf = ({ names }: Named, cell: TableCell, column: number) =>
        across ? columnOver(names, cell.column, cell.columns) : columnOver(names, column, 1);
      const row = b.names.rows[rb]!.length > 0 ? rowOf(b, cellB, rb) : rowOf(a, cellA, ra);
      const column = b.names.columns[cb]!.length > 0 ? columnOf(b, cellB, cb) : columnOf(a, cellA, ca);
      add(rb, cb, {
        part: 'cell',
        kind: cellA.text === '' ? 'added' : cellB.text === '' ? 'removed' : 'changed',
        at: rb,
        row: row.names,
        rowShort: row.short,
        beside: row.beside,
        number: down ? null : (b.names.numbers[rb] ?? a.names.numbers[ra] ?? null),
        column: column.names,
        short: column.short,
        oldValue: cellA.text === '' ? null : cellA.text,
        newValue: cellB.text === '' ? null : cellB.text,
        oldSpans: [spanOf(cellA)],
        newSpans: [spanOf(cellB)],
      });
    }
  }

  const pairedA = new Map(rows.map(([ra, rb]) => [ra, rb]));
  const pairedB = new Map(rows.map(([ra, rb]) => [rb, ra]));
  const columnsA = new Map(columns.map(([ca, cb]) => [ca, cb]));
  const columnsB = new Map(columns.map(([ca, cb]) => [cb, ca]));
  // What is of the row alone: not a cell over others that stay (the name of
  // a group it is put into).
  const ofRow = (table: Table, row: number, paired: ReadonlyMap<number, number>) =>
    rowCells(table, row).filter((cell) => !Array.from({ length: cell.rows }, (_, n) => cell.row + n).some((r) => paired.has(r)));
  // Rows one file has: where they would stand in the other, under the row
  // paired before them (or at the top of the body), as wide as they are.
  const placeIn = (table: Table, before: number | null, own: readonly TableCell[], paired: ReadonlyMap<number, number>): PageSpan => {
    const row = before ?? table.head;
    if (row >= table.rows) {
      return { page: table.page, box: { x: table.box.x, y: table.box.y + table.box.height, width: table.box.width, height: 0 } };
    }
    const { page, box } = rowSpan(rowCells(table, row));
    const over = own.flatMap((cell) => Array.from({ length: cell.columns }, (_, n) => paired.get(cell.column + n) ?? []).flat());
    const { x, width } = over.length > 0 ? around(over.map((column) => cellAt(table, row, column).box)) : box;
    return { page, box: { x, y: before === null ? box.y : box.y + box.height, width, height: 0 } };
  };
  let lastB: number | null = null;
  for (let ra = ta.head; ra < ta.rows; ra++) {
    if (pairedA.has(ra)) {
      lastB = pairedA.get(ra)!;
      continue;
    }
    const own = ofRow(ta, ra, pairedA);
    // Nothing of its own: a rule drawn under some of the cells of a row only.
    if (own.every((cell) => cell.text === '')) continue;
    const cells = rowCells(ta, ra);
    add(lastB ?? tb.head - 1, Infinity, {
      cells: columnNamed(cells, a.names),
      part: 'row',
      kind: 'removed',
      at: ra,
      row: a.names.rows[ra]!,
      rowShort: a.names.rowShort[ra]!,
      beside: a.names.beside[ra]!,
      number: a.names.numbers[ra] ?? null,
      column: [],
      short: [],
      oldValue: valueOf(cells),
      newValue: null,
      oldSpans: [rowSpan(own)],
      newSpans: [placeIn(tb, lastB, own, columnsA)],
    });
  }
  let lastA: number | null = null;
  for (let rb = tb.head; rb < tb.rows; rb++) {
    if (pairedB.has(rb)) {
      lastA = pairedB.get(rb)!;
      continue;
    }
    const own = ofRow(tb, rb, pairedB);
    if (own.every((cell) => cell.text === '')) continue;
    const cells = rowCells(tb, rb);
    add(rb, -1, {
      cells: columnNamed(cells, b.names),
      part: 'row',
      kind: 'added',
      at: rb,
      row: b.names.rows[rb]!,
      rowShort: b.names.rowShort[rb]!,
      beside: b.names.beside[rb]!,
      number: b.names.numbers[rb] ?? null,
      column: [],
      short: [],
      oldValue: null,
      newValue: valueOf(cells),
      oldSpans: [placeIn(ta, lastA, own, columnsB)],
      newSpans: [rowSpan(own)],
    });
  }

  // Columns one file has: where they would stand in the other, right of the column paired before them.
  const columnEdge = (table: Table, column: number | null): PageSpan => {
    const x = column === null ? table.box.x : table.edges[column + 1]!;
    return { page: table.page, box: { x, y: table.box.y, width: 0, height: table.box.height } };
  };
  // What is of the column alone: not a cell over others that stay (「(1)に
  // 同じ」 for all of the row), and one over two that both go, once.
  const stays = (cell: TableCell, paired: ReadonlyMap<number, number>) =>
    Array.from({ length: cell.columns }, (_, n) => cell.column + n).some((c) => paired.has(c));
  const ownOf = (cells: readonly TableCell[], column: number, paired: ReadonlyMap<number, number>) =>
    cells.filter((cell) => cell.column === column && !stays(cell, paired));
  /** Where it is: with the headings that come or go with it. */
  const spansOf = (table: Table, column: number, cells: readonly TableCell[], paired: ReadonlyMap<number, number>) =>
    columnSpans([...headOver(table, column).filter((cell) => !stays(cell, paired)), ...cells]);
  let leftB: number | null = null;
  for (let ca = 0; ca < ta.columns; ca++) {
    if (columnsA.has(ca)) {
      leftB = columnsA.get(ca)!;
      continue;
    }
    const cells = columnCells(ta, ca);
    const own = ownOf(cells, ca, columnsA);
    add(-1, (leftB ?? -1) + 0.5, {
      cells: rowNamed(own, a.names),
      part: 'column',
      kind: 'removed',
      at: -1,
      row: [],
      rowShort: [],
      beside: 0,
      number: null,
      column: a.names.columns[ca]!,
      short: a.names.short[ca]!,
      oldValue: valueOf(own),
      newValue: null,
      oldSpans: spansOf(ta, ca, cells, columnsA),
      newSpans: [columnEdge(tb, leftB)],
    });
  }
  let leftA: number | null = null;
  for (let cb = 0; cb < tb.columns; cb++) {
    if (columnsB.has(cb)) {
      leftA = columnsB.get(cb)!;
      continue;
    }
    const cells = columnCells(tb, cb);
    const own = ownOf(cells, cb, columnsB);
    add(-1, cb, {
      cells: rowNamed(own, b.names),
      part: 'column',
      kind: 'added',
      at: -1,
      row: [],
      rowShort: [],
      beside: 0,
      number: null,
      column: b.names.columns[cb]!,
      short: b.names.short[cb]!,
      oldValue: null,
      newValue: valueOf(own),
      oldSpans: [columnEdge(ta, leftA)],
      newSpans: spansOf(tb, cb, cells, columnsB),
    });
  }

  return { changes: found.sort((x, y) => x.row - y.row || x.column - y.column).map(({ change }) => change), same };
}

/** The changes of a table as the list has them: the cells of one row (or of the header) as one item, each a part. */
export interface TableItem {
  kind: 'added' | 'removed' | 'changed';
  /** One part: its values; several: those of the first, as for a sentence that changed in several places. */
  oldValue: string | null;
  newValue: string | null;
  /** How many cells changed. */
  count: number;
  oldSpans: PageSpan[];
  newSpans: PageSpan[];
  /** Each cell, where more than one changed: with its column. */
  parts?: ChangePart[];
  table: TableWhere;
}

/** The changes of a table, in order, as items: the cells of a row together, a row or a column put in or taken out on its own. */
export function tableItems(changes: readonly TableChange[]): TableItem[] {
  const groups: TableChange[][] = [];
  for (const change of changes) {
    if (together(change, groups.at(-1)?.[0])) groups.at(-1)!.push(change);
    else groups.push([change]);
  }
  return groups.map((group) => {
    const [first] = group as [TableChange, ...TableChange[]];
    const kinds = new Set(group.map((change) => change.kind));
    const several = group.length > 1;
    return {
      kind: kinds.size === 1 ? first.kind : 'changed',
      oldValue: first.oldValue,
      newValue: first.newValue,
      count: group.length,
      oldSpans: group.flatMap((change) => change.oldSpans),
      newSpans: group.flatMap((change) => change.newSpans),
      ...(several
        ? {
            parts: group.map((change) => ({
              oldValue: change.oldValue,
              newValue: change.newValue,
              column: change.column,
              short: change.short,
            })),
          }
        : first.cells && first.cells.length > 0
          ? {
              // A row or a column put in or taken out: its cells, each with its column or its row.
              parts: first.cells.map(({ value, ...where }) => ({
                oldValue: first.kind === 'removed' ? value : null,
                newValue: first.kind === 'added' ? value : null,
                ...where,
              })),
            }
          : {}),
      table: {
        caption: first.caption,
        part: first.part,
        row: first.row,
        ...(first.rowShort.length > 0 && first.rowShort.length < first.row.length ? { rowShort: first.rowShort } : {}),
        ...(first.beside > 0 ? { beside: first.beside } : {}),
        column: several ? [] : first.column,
        ...(several || first.short.length === 0 ? {} : { short: first.short }),
        ...(first.number !== null ? { number: first.number } : {}),
      },
    };
  });
}
