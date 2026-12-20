import type { Rect } from '../geometry';
import type { TableParams } from '../params';
import type { ChangePart, PageSpan, TableWhere } from '../report';
import { cellAt, joinText, type Table, type TableCell } from './grid';
import { groupColumns, namesOf, wordedColumns, type TableNames } from './names';

// Two files' tables, cell by cell. A table is the one in the other file that
// has (mostly) the same names of rows and columns, or the same cells; their
// rows are paired by name, then their columns by name, and what differs is
// said of the cell, the row or the column it is in. A table that goes on at
// the top of the next page is one table with what came before.

/** A table of a file, all of it: its parts page after page, as one. */
export interface Whole {
  /** As found on each page. */
  parts: Table[];
  /** The parts as one table: their rows one after the other, without a header the later parts repeat. */
  table: Table;
  names: TableNames;
}

/** What changed in a table: a cell, or a cell of its header; a whole row or column put in or taken out. */
export interface TableChange {
  part: 'cell' | 'head' | 'row' | 'column';
  kind: 'added' | 'removed' | 'changed';
  /** The title of the table: the new file's, or the old one's where the new has none. */
  caption: string | null;
  /** The names of the row (the new file's, but for a row taken out); none for a column or a cell of the header. */
  row: string[];
  /** As few of them as tell it from the other rows of its table (see shortestEnd). */
  rowShort: string[];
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
  /** A row put in or taken out: its cells that have text, each with the names of its column. */
  cells?: { value: string; column: string[]; short: string[] }[];
}

/** Between the cells of a row or a column put in or taken out. */
export const CELL_SEPARATOR = ' | ';

/** What two texts of cells are compared by: how they are spaced is not a change. */
const keyOf = (text: string) => text.replace(/\s/gu, '');

/** A title that says the table before goes on: 「续表」, 「(続き)」, 「(continued)」. */
const CONTINUED = /^[(（]?\s*(?:续表|續表|続き|つづき|continued)/iu;

/** Cells that have text, each with the names of its column. */
const namedCells = (cells: readonly TableCell[], names: TableNames) =>
  cells
    .filter((cell) => cell.text !== '')
    .map((cell) => ({ value: cell.text, column: names.columns[cell.column] ?? [], short: names.short[cell.column] ?? [] }));

/** The distinct cells of a row, left to right. */
function rowCells(table: Table, row: number): TableCell[] {
  const cells: TableCell[] = [];
  for (let column = 0; column < table.columns; column++) {
    const cell = cellAt(table, row, column);
    if (cells.at(-1) !== cell) cells.push(cell);
  }
  return cells;
}

/** The distinct cells of a column below the header, top to bottom. */
function columnCells(table: Table, column: number): TableCell[] {
  const cells: TableCell[] = [];
  for (let row = table.head; row < table.rows; row++) {
    const cell = cellAt(table, row, column);
    if (cells.at(-1) !== cell) cells.push(cell);
  }
  return cells;
}

const rowText = (table: Table, row: number) =>
  rowCells(table, row)
    .map((cell) => keyOf(cell.text))
    .join('\u0000');

/**
 * The second part goes on with the first: on the next page, the first table
 * there after the last on the page before, with the same columns, and no
 * title but one that says it goes on.
 */
function goesOn(before: Table, part: Table, tables: readonly Table[], tolerance: number): boolean {
  if (part.page !== before.page + 1) return false;
  if (tables.filter((table) => table.page === before.page).at(-1) !== before) return false;
  if (tables.find((table) => table.page === part.page) !== part) return false;
  if (part.caption !== null && !CONTINUED.test(part.caption)) return false;
  return (
    part.columns === before.columns &&
    part.edges.length === before.edges.length &&
    part.edges.every((x, n) => Math.abs(x - before.edges[n]!) <= tolerance)
  );
}

/** A table and the part that goes on with it as one: a header the part repeats is left out. */
function joined(table: Table, part: Table): Table {
  // The rows of the header again at the top of the part, whatever the part
  // on its own takes for its header (rows of a group with its name cut off
  // above look like more of it).
  let skip = 0;
  if (table.head > 0 && part.rows > table.head) {
    const same = Array.from({ length: table.head }, (_, row) => rowText(part, row) === rowText(table, row));
    if (same.every(Boolean)) skip = table.head;
  }
  const cells = [...table.cells];
  const index = new Map<number, number>();
  part.cells.forEach((cell, n) => {
    const end = cell.row + cell.rows;
    if (end <= skip) return;
    const row = Math.max(cell.row, skip);
    index.set(n, cells.length);
    cells.push({ ...cell, row: row - skip + table.rows, rows: end - row });
  });
  const grid = [...table.grid];
  for (let row = skip; row < part.rows; row++) {
    for (let column = 0; column < part.columns; column++) grid.push(index.get(part.grid[row * part.columns + column]!)!);
  }
  const whole = { ...table, rows: table.rows + part.rows - skip, cells, grid };
  mendGroups(whole, table.rows, groupColumns(table));
  return whole;
}

/** The height of a line of a cell's text, and the room above and below its text. */
function inkOf(cell: TableCell): { line: number; above: number; below: number } | null {
  if (!cell.ink || cell.lines === 0) return null;
  return {
    line: (cell.ink.bottom - cell.ink.top) / cell.lines,
    above: cell.ink.top - cell.box.y,
    below: cell.box.y + cell.box.height - cell.ink.bottom,
  };
}

/**
 * The cell of a group cut by the page break before `row`: the cell over the
 * first rows after the break, under a cell that ends the page before in the
 * same columns, is the rest of it where it is empty (all of the name went
 * before the break), or where its text stands at its top while the other
 * groups of the column have theirs in their middle (the name cut in two:
 * 「规划区划」 before the break, 「数据」 after). Both then have the whole name.
 */
function mendGroups(table: Table, row: number, columns: readonly number[]): void {
  for (const column of columns) {
    const before = table.grid[(row - 1) * table.columns + column]!;
    const after = table.grid[row * table.columns + column]!;
    const [a, b] = [table.cells[before]!, table.cells[after]!];
    if (a === b || a.text === '' || b.row !== row || a.column !== b.column || a.columns !== b.columns) continue;
    let text: string | null = null;
    if (b.text === '') {
      text = a.text;
    } else {
      const ink = inkOf(b);
      const atTop = ink !== null && b.rows > 1 && ink.above <= ink.line && ink.below >= 2 * ink.above + ink.line;
      const groups = table.cells.filter(
        (cell) => cell !== b && cell.column === column && cell.columns === b.columns && cell.rows > 1 && cell.row >= table.head && inkOf(cell),
      );
      const inMiddle = (cell: TableCell) => {
        const { line, above, below } = inkOf(cell)!;
        return above > line && Math.abs(above - below) <= line;
      };
      if (atTop && groups.length > 0 && groups.every(inMiddle)) text = joinText(a.text, b.text);
    }
    if (text === null) continue;
    table.cells[before] = { ...a, text };
    table.cells[after] = { ...b, text };
  }
}

/** The tables of a file (in order, page after page, from the top) as wholes: a table that goes on at the top of the next page is one. */
export function wholeTables(tables: readonly Table[], params: TableParams): Whole[] {
  const wholes: Omit<Whole, 'names'>[] = [];
  for (const table of tables) {
    const last = wholes.at(-1);
    if (last && goesOn(last.parts.at(-1)!, table, tables, params.minCell)) {
      last.parts.push(table);
      last.table = joined(last.table, table);
    } else if (!table.single) {
      wholes.push({ parts: [table], table });
    }
  }
  return wholes.map((whole) => ({ ...whole, names: namesOf(whole.table) }));
}

/** How many of the keys of one list the other has too, each once. */
function shared(a: readonly string[], b: readonly string[]): number {
  const count = new Map<string, number>();
  for (const key of a) count.set(key, (count.get(key) ?? 0) + 1);
  let both = 0;
  for (const key of b) {
    const left = count.get(key) ?? 0;
    if (left > 0) {
      both++;
      count.set(key, left - 1);
    }
  }
  return both;
}

/** The share of their names (of rows and columns) that two tables have both, and the share of their cells. */
function alikeBy(a: Whole, b: Whole): { names: number; cells: number } {
  const names = (whole: Whole) => [
    ...new Set([...whole.names.rows, ...whole.names.columns].map((names) => keyOf(names.join(''))).filter((key) => key !== '')),
  ];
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
 * Pairs in order: the pairs `same` says are one and the same, as many as
 * there can be in order; between them, where both sides have as many, one
 * by one as they stand (a row whose name changed, in its place); else those
 * `alike` says are at least `least` alike, the most alike in order.
 */
function align(
  m: number,
  n: number,
  same: (i: number, j: number) => boolean,
  alike: (i: number, j: number) => number,
  least: number,
): [number, number][] {
  // The longest run of the same in order.
  const lcs = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      lcs[i]![j] = same(i, j) ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const anchors: [number, number][] = [];
  for (let i = 0, j = 0; i < m && j < n; ) {
    if (same(i, j) && lcs[i]![j] === lcs[i + 1]![j + 1]! + 1) anchors.push([i++, j++]);
    else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) i++;
    else j++;
  }
  const pairs: [number, number][] = [];
  const between = (i0: number, i1: number, j0: number, j1: number) => {
    const [a, b] = [i1 - i0, j1 - j0];
    if (a === 0 || b === 0) return;
    if (a === b) {
      for (let k = 0; k < a; k++) pairs.push([i0 + k, j0 + k]);
      return;
    }
    const score = Array.from({ length: a + 1 }, () => new Float64Array(b + 1));
    for (let i = a - 1; i >= 0; i--) {
      for (let j = b - 1; j >= 0; j--) {
        const value = alike(i0 + i, j0 + j);
        const take = value >= least ? value + score[i + 1]![j + 1]! : -Infinity;
        score[i]![j] = Math.max(take, score[i + 1]![j]!, score[i]![j + 1]!);
      }
    }
    for (let i = 0, j = 0; i < a && j < b; ) {
      const value = alike(i0 + i, j0 + j);
      if (value >= least && score[i]![j] === value + score[i + 1]![j + 1]!) pairs.push([i0 + i++, j0 + j++]);
      else if (score[i + 1]![j]! >= score[i]![j + 1]!) i++;
      else j++;
    }
  };
  let [i, j] = [0, 0];
  for (const [ai, aj] of anchors) {
    between(i, ai, j, aj);
    pairs.push([ai, aj]);
    [i, j] = [ai + 1, aj + 1];
  }
  between(i, m, j, n);
  return pairs;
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

/** Where cells are: a box round those on each page. */
function spansOf(cells: readonly TableCell[]): PageSpan[] {
  const pages = [...new Set(cells.map((cell) => cell.page))];
  return pages.map((page) => ({ page, box: around(cells.filter((cell) => cell.page === page).map((cell) => cell.box)) }));
}

const valueOf = (cells: readonly TableCell[]) => {
  const texts = cells.map((cell) => cell.text).filter((text) => text !== '');
  return texts.length === 0 ? null : texts.join(CELL_SEPARATOR);
};

/** What changed from one table to the other, from the top: the header, then row by row. */
export function compareTables(a: Whole, b: Whole, params: TableParams): TableChange[] {
  const [ta, tb] = [a.table, b.table];
  const caption = tb.caption ?? ta.caption;

  // Rows of the body by their names; rows without one, or between, by their cells.
  const bodyA = ta.rows - ta.head;
  const bodyB = tb.rows - tb.head;
  const rowKey = (whole: Whole, row: number) => keyOf(whole.names.rows[row]!.join('\u0000'));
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
  const columnKey = (whole: Whole, column: number) => keyOf(whole.names.columns[column]!.join(''));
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
  const compareCells = (ra: number, rb: number, part: 'cell' | 'head') => {
    for (const [ca, cb] of columns) {
      // The number of a row paired by its name is not a change of it: rows put in or taken out before it renumber it.
      if (part === 'cell' && a.names.numbering.includes(ca) && b.names.numbering.includes(cb)) continue;
      const [cellA, cellB] = [cellAt(ta, ra, ca), cellAt(tb, rb, cb)];
      const key = `${indexA.get(cellA)}:${indexB.get(cellB)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const again = (seenA.has(cellA) && cellB.text === '') || (seenB.has(cellB) && cellA.text === '');
      seenA.add(cellA);
      seenB.add(cellB);
      if (again || keyOf(cellA.text) === keyOf(cellB.text)) continue;
      const kind = cellA.text === '' ? 'added' : cellB.text === '' ? 'removed' : 'changed';
      add(part === 'head' ? -1 : rb, cb, {
        part,
        kind,
        at: part === 'head' ? -1 : rb,
        row: part === 'head' ? [] : (b.names.rows[rb]!.length > 0 ? b.names.rows[rb]! : a.names.rows[ra]!),
        rowShort: part === 'head' ? [] : (b.names.rows[rb]!.length > 0 ? b.names.rowShort[rb]! : a.names.rowShort[ra]!),
        number: part === 'head' ? null : (b.names.numbers[rb] ?? a.names.numbers[ra] ?? null),
        column: b.names.columns[cb]!.length > 0 ? b.names.columns[cb]! : a.names.columns[ca]!,
        short: b.names.columns[cb]!.length > 0 ? b.names.short[cb]! : a.names.short[ca]!,
        oldValue: cellA.text === '' ? null : cellA.text,
        newValue: cellB.text === '' ? null : cellB.text,
        oldSpans: spansOf([cellA]),
        newSpans: spansOf([cellB]),
      });
    }
  };
  for (let row = 0; row < Math.min(ta.head, tb.head); row++) compareCells(row, row, 'head');
  for (const [ra, rb] of rows) compareCells(ra, rb, 'cell');

  // Rows one file has: where they would stand in the other, under the row
  // paired before them (or at the top of the body).
  const rowEdge = (table: Table, row: number, after: boolean): PageSpan => {
    const cells = rowCells(table, row);
    const box = around(cells.map((cell) => cell.box));
    const y = after ? box.y + box.height : box.y;
    return { page: cells[0]!.page, box: { x: table.box.x, y, width: table.box.width, height: 0 } };
  };
  const placeIn = (table: Table, before: number | null): PageSpan =>
    before !== null
      ? rowEdge(table, before, true)
      : table.rows > table.head
        ? rowEdge(table, table.head, false)
        : { page: table.page, box: { x: table.box.x, y: table.box.y + table.box.height, width: table.box.width, height: 0 } };
  const pairedA = new Map(rows.map(([ra, rb]) => [ra, rb]));
  const pairedB = new Map(rows.map(([ra, rb]) => [rb, ra]));
  // A row that has nothing of its own: only cells over it and a row paired
  // (a rule drawn under some of the cells of that row only), and empty ones.
  const nothingOwn = (table: Table, row: number, paired: Map<number, number>) =>
    rowCells(table, row).every(
      (cell) => cell.text === '' || Array.from({ length: cell.rows }, (_, n) => cell.row + n).some((r) => paired.has(r)),
    );
  let lastB: number | null = null;
  for (let ra = ta.head; ra < ta.rows; ra++) {
    if (pairedA.has(ra)) {
      lastB = pairedA.get(ra)!;
      continue;
    }
    if (nothingOwn(ta, ra, pairedA)) continue;
    const cells = rowCells(ta, ra);
    add(lastB ?? tb.head - 1, Infinity, {
      cells: namedCells(cells, a.names),
      part: 'row',
      kind: 'removed',
      at: ra,
      row: a.names.rows[ra]!,
      rowShort: a.names.rowShort[ra]!,
      number: a.names.numbers[ra] ?? null,
      column: [],
      short: [],
      oldValue: valueOf(cells),
      newValue: null,
      oldSpans: spansOf(cells),
      newSpans: [placeIn(tb, lastB)],
    });
  }
  let lastA: number | null = null;
  for (let rb = tb.head; rb < tb.rows; rb++) {
    if (pairedB.has(rb)) {
      lastA = pairedB.get(rb)!;
      continue;
    }
    if (nothingOwn(tb, rb, pairedB)) continue;
    const cells = rowCells(tb, rb);
    add(rb, -1, {
      cells: namedCells(cells, b.names),
      part: 'row',
      kind: 'added',
      at: rb,
      row: b.names.rows[rb]!,
      rowShort: b.names.rowShort[rb]!,
      number: b.names.numbers[rb] ?? null,
      column: [],
      short: [],
      oldValue: null,
      newValue: valueOf(cells),
      oldSpans: [placeIn(ta, lastA)],
      newSpans: spansOf(cells),
    });
  }

  // Columns one file has: where they would stand in the other, right of the column paired before them.
  const columnEdge = (table: Table, column: number | null): PageSpan => {
    const x = column === null ? table.box.x : table.edges[column + 1]!;
    return { page: table.page, box: { x, y: table.box.y, width: 0, height: table.box.height } };
  };
  const columnsA = new Map(columns.map(([ca, cb]) => [ca, cb]));
  const columnsB = new Map(columns.map(([ca, cb]) => [cb, ca]));
  let leftB: number | null = null;
  for (let ca = 0; ca < ta.columns; ca++) {
    if (columnsA.has(ca)) {
      leftB = columnsA.get(ca)!;
      continue;
    }
    const cells = columnCells(ta, ca);
    add(-1, (leftB ?? -1) + 0.5, {
      part: 'column',
      kind: 'removed',
      at: -1,
      row: [],
      rowShort: [],
      number: null,
      column: a.names.columns[ca]!,
      short: a.names.short[ca]!,
      oldValue: valueOf(cells),
      newValue: null,
      oldSpans: spansOf(cells),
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
    add(-1, cb, {
      part: 'column',
      kind: 'added',
      at: -1,
      row: [],
      rowShort: [],
      number: null,
      column: b.names.columns[cb]!,
      short: b.names.short[cb]!,
      oldValue: null,
      newValue: valueOf(cells),
      oldSpans: [columnEdge(ta, leftA)],
      newSpans: spansOf(cells),
    });
  }

  return found.sort((x, y) => x.row - y.row || x.column - y.column).map(({ change }) => change);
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
    const last = groups.at(-1)?.[0];
    const together =
      last !== undefined &&
      (change.part === 'cell' || change.part === 'head') &&
      change.part === last.part &&
      change.at === last.at;
    if (together) groups.at(-1)!.push(change);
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
              // A row put in or taken out: its cells, each with its column.
              parts: first.cells.map(({ value, column, short }) => ({
                oldValue: first.kind === 'removed' ? value : null,
                newValue: first.kind === 'added' ? value : null,
                column,
                short,
              })),
            }
          : {}),
      table: {
        caption: first.caption,
        part: first.part,
        row: first.row,
        ...(first.rowShort.length > 0 && first.rowShort.length < first.row.length ? { rowShort: first.rowShort } : {}),
        column: several ? [] : first.column,
        ...(several || first.short.length === 0 ? {} : { short: first.short }),
        ...(first.number !== null ? { number: first.number } : {}),
      },
    };
  });
}
