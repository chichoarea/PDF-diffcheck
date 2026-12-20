import type { Rect } from '../geometry';
import type { TableWhere } from '../report';
import type { Table } from './grid';
import { namesOf, wordedColumns, type TableNames } from './names';

// Page by page, text that changed in a table is named by the row and the
// column it is in (「71 B 1」 × 「コンクリート量 V」), as in flowing text. It is
// still compared as text, where it lies on the sheet: only its name is new.
// Rules in a drawing make grids too, with figures of the drawing in them: a
// table names what is in it only where it reads as one (see namedTables).

export interface NamedTable {
  table: Table;
  names: TableNames;
}

/**
 * The tables of a page that name what is in them: a header, words over most
 * of their columns, each column's its own, two rows under it at least, and
 * text in half their cells at least. A grid of a drawing has figures over
 * its columns (「275」 over 「30」), the same words over all of them, or
 * little text in it.
 */
export function namedTables(tables: readonly Table[]): NamedTable[] {
  const named: NamedTable[] = [];
  for (const table of tables) {
    if (table.single || table.head < 1 || table.rows - table.head < 2 || table.columns < 2) continue;
    const filled = table.cells.filter((cell) => cell.text !== '').length;
    if (filled * 2 < table.cells.length) continue;
    const names = namesOf(table);
    const own = wordedColumns(names);
    if (own < 2 || own * 2 < table.columns) continue;
    named.push({ table, names });
  }
  return named;
}

/** The names that all of these have, from the first on. */
function common(paths: readonly (readonly string[] | undefined)[]): string[] {
  const [first = [], ...rest] = paths.map((path) => path ?? []);
  let length = first.length;
  for (const path of rest) {
    let same = 0;
    while (same < length && same < path.length && path[same] === first[same]) same++;
    length = same;
  }
  return first.slice(0, length);
}

const holds = (box: Rect, x: number, y: number) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/**
 * Where in one of those tables a text is: the names of its row and of its
 * column (of a cell over several rows or columns, the names they have in
 * common), or those of its column in the header. Null where it is in no
 * table, or not inside one cell: text over two of them is named by neither.
 */
export function placeOf(tables: readonly NamedTable[], box: Rect): TableWhere | null {
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const slack = Math.max(2, box.height / 4);
  for (const { table, names } of tables) {
    if (!holds(table.box, x, y)) continue;
    const cell = table.cells.find((one) => holds(one.box, x, y));
    if (!cell) return null;
    const fits =
      box.x >= cell.box.x - slack &&
      box.y >= cell.box.y - slack &&
      box.x + box.width <= cell.box.x + cell.box.width + slack &&
      box.y + box.height <= cell.box.y + cell.box.height + slack;
    if (!fits) return null;
    const column = common(Array.from({ length: cell.columns }, (_, n) => names.columns[cell.column + n]));
    if (cell.row < table.head) return column.length > 0 ? { caption: table.caption, part: 'head', row: [], column } : null;
    const row = common(Array.from({ length: cell.rows }, (_, n) => names.rows[cell.row + n]));
    const rowShort = cell.rows === 1 ? (names.rowShort[cell.row] ?? []) : [];
    const number = cell.rows === 1 ? (names.numbers[cell.row] ?? null) : null;
    const short = cell.columns === 1 ? (names.short[cell.column] ?? []) : [];
    if (row.length === 0 && column.length === 0 && number === null) return null;
    return {
      caption: table.caption,
      part: 'cell',
      row,
      ...(rowShort.length > 0 && rowShort.length < row.length ? { rowShort } : {}),
      column,
      ...(short.length > 0 ? { short } : {}),
      ...(number !== null ? { number } : {}),
    };
  }
  return null;
}
