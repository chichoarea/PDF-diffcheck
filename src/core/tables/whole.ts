import type { TableParams } from '../params';
import { keyOf } from './align';
import { cellAt, joinText, nameColumn, type Table, type TableCell } from './grid';
import { groupColumns, namesOf, type TableNames } from './names';

// A table of a file as a whole: one that goes on at the top of the next page
// is one table with what came before; and the lists that are set side by side
// in one table, each with the names of its own rows.

/** A table with what its rows and columns are called. */
export interface Named {
  table: Table;
  names: TableNames;
}

/** A table of a file, all of it: its parts page after page, as one. */
export interface Whole extends Named {
  /** As found on each page. */
  parts: Table[];
  /** The parts as one table: their rows one after the other, without a header the later parts repeat. */
  table: Table;
}

/** A title that says the table before goes on: 「续表」, 「(続き)」, 「(continued)」. */
const CONTINUED = /^[(（]?\s*(?:续表|續表|続き|つづき|continued)/iu;

/** The distinct cells of a row, left to right. */
export function rowCells(table: Table, row: number): TableCell[] {
  const cells: TableCell[] = [];
  for (let column = 0; column < table.columns; column++) {
    const cell = cellAt(table, row, column);
    if (cells.at(-1) !== cell) cells.push(cell);
  }
  return cells;
}

/** The text of a row, cell by cell, to compare it by. */
export const rowText = (table: Table, row: number) =>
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

/** The parts of a table, page after page, as one. */
export function wholeOf(parts: readonly Table[]): Whole {
  const [first, ...rest] = parts as [Table, ...Table[]];
  const table = rest.reduce(joined, first);
  return { parts: [...parts], table, names: namesOf(table) };
}

/** The tables of a file (in order, page after page, from the top) as wholes: a table that goes on at the top of the next page is one. */
export function wholeTables(tables: readonly Table[], params: TableParams): Whole[] {
  const wholes: Table[][] = [];
  for (const table of tables) {
    const last = wholes.at(-1);
    if (last && goesOn(last.at(-1)!, table, tables, params.minCell)) last.push(table);
    else if (!table.single) wholes.push([table]);
  }
  return wholes.map(wholeOf);
}

/** The same table with this many rows of it as its header. */
export function headed<T extends Named>(whole: T, head: number): T {
  if (head === whole.table.head) return whole;
  const table = { ...whole.table, head };
  return { ...whole, table, names: namesOf(table) };
}

/**
 * The lists in a table: a long one set side by side in halves, or two of
 * different things on the same lines, each with a column for the names of its
 * own rows. The column of the names again further right, under the same header,
 * begins another; each has a column beside it at least, and no cell is over
 * two of them, but for one over them all (a title, a note), which is the
 * first's. Lists of the same columns are one: the rows of the first, then
 * those of the next, page after page, as they are read; a row that went over
 * from one half to the other stays in its place. The table itself where it
 * is one list.
 */
export function listsOf(whole: Named): Named[] {
  const { table, names } = whole;
  const first = nameColumn(table);
  const over = names.columns.map((path) => keyOf(path.join('\u0000')));
  if (table.head === 0 || over[first] === '') return [whole];
  const starts = [0];
  for (let column = first + 1; column < table.columns; column++) if (over[column] === over[first]) starts.push(column);
  const ends = [...starts.slice(1), table.columns];
  if (starts.length < 2 || starts.some((start, n) => ends[n]! - Math.max(start, first) < 2)) return [whole];
  const crosses = (cell: TableCell) =>
    cell.columns < table.columns && starts.some((start) => cell.column < start && cell.column + cell.columns > start);
  if (table.cells.some(crosses)) return [whole];

  const lists = starts.map((start, n) => listOf(table, start, ends[n]!));
  const columns = starts.map((start, n) => over.slice(start, ends[n]!).join('\u0001'));
  if (columns.every((one) => one === columns[0])) {
    const one = stacked(lists);
    return [{ table: one, names: namesOf(one) }];
  }
  return lists.map((list, n) => ({
    table: list,
    // The columns as the whole table tells them apart: 「a材」 of the one from that of the other.
    names: { ...namesOf(list), columns: names.columns.slice(starts[n]!, ends[n]!), short: names.short.slice(starts[n]!, ends[n]!) },
  }));
}

/**
 * The columns from `start` to `end` of a table as a table: the rows in which
 * text of theirs begins (the others are rows of the lists beside it).
 */
function listOf(table: Table, start: number, end: number): Table {
  const mine = table.cells.flatMap((cell) =>
    cell.column >= start && cell.column + cell.columns <= end
      ? [{ ...cell, column: cell.column - start }]
      : start === 0 && cell.columns === table.columns
        ? [{ ...cell, columns: end }]
        : [],
  );
  const kept = Array.from({ length: table.rows }, (_, row) => row).filter((row) => mine.some((cell) => cell.row === row && cell.text !== ''));
  const columns = end - start;
  const cells: TableCell[] = [];
  const grid = new Array<number>(kept.length * columns).fill(-1);
  for (const cell of mine) {
    const rows = kept.flatMap((row, n) => (row >= cell.row && row < cell.row + cell.rows ? [n] : []));
    if (rows.length === 0) continue;
    for (const row of rows) for (let c = 0; c < cell.columns; c++) grid[row * columns + cell.column + c] = cells.length;
    cells.push({ ...cell, row: rows[0]!, rows: rows.length });
  }
  const { drawn: _, parted: __, ...rest } = table;
  const [x, right] = [table.edges[start]!, table.edges[end]!];
  return {
    ...rest,
    box: { ...table.box, x, width: right - x },
    rows: kept.length,
    columns,
    cells,
    grid,
    edges: table.edges.slice(start, end + 1),
    bounds: [...kept.filter((row) => row < table.bounds.length - 1).map((row) => table.bounds[row]!), table.bounds.at(-1)!],
    head: kept.filter((row) => row < table.head).length,
  };
}

/** Lists of the same columns as one: under the header of the first, the rows of each, page after page. */
function stacked(lists: readonly Table[]): Table {
  const [first] = lists as [Table, ...Table[]];
  const pageOf = (table: Table, row: number) => cellAt(table, row, 0).page;
  const order = lists
    .flatMap((table, list) => Array.from({ length: table.rows - table.head }, (_, n) => ({ list, row: table.head + n, page: pageOf(table, table.head + n) })))
    .sort((a, b) => a.page - b.page || a.list - b.list || a.row - b.row);
  const cells = first.cells.filter((cell) => cell.row < first.head);
  const grid = first.grid.slice(0, first.head * first.columns);
  const index = new Map<TableCell, number>(first.cells.map((cell, n) => [cell, n]));
  const kept = new Map<number, number>(cells.map((cell, n) => [index.get(cell)!, n]));
  const out = { ...first, rows: first.head + order.length, cells, grid: grid.map((n) => kept.get(n)!) };
  const placed = new Map<TableCell, number>();
  order.forEach(({ list, row }, n) => {
    const table = lists[list]!;
    for (let column = 0; column < table.columns; column++) {
      const cell = cellAt(table, row, column);
      let at = placed.get(cell);
      if (at === undefined) {
        placed.set(cell, (at = cells.length));
        // As far in as it is in its own half.
        const indent = cell.indent === null ? null : cell.indent - table.edges[cell.column]! + first.edges[cell.column]!;
        cells.push({ ...cell, indent, row: first.head + n, rows: cell.row + cell.rows - row });
      }
      out.grid.push(at);
    }
  });
  return out;
}
