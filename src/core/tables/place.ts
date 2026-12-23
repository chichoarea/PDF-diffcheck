import type { Rect } from '../geometry';
import type { TableWhere } from '../report';
import { cellAt, isCross, isFigure, nameColumn, titleOf, type Table } from './grid';
import { columnOver, commonNames, namesOf, rowOver, worded, wordedColumns } from './names';
import { listsOf, type Named } from './whole';

// Page by page, text that changed in a table is named by the row and the
// column it is in (「71 B 1」 × 「コンクリート量 V」), as in flowing text. In a
// table only one of the sheets has, or that is compared by its place, it is
// still compared as text, where it lies on the sheet: only its name is new.
// Rules in a drawing make grids too, with figures of the drawing in them: a
// table names what is in it only where it reads as one (see tellsNames).

export interface NamedTable extends Named {
  /** The lists set side by side in it, each with the names of its own rows (see listsOf). */
  lists: Named[];
}

/**
 * Whether a table says by itself what is in it, one on a drawing: two rows of
 * it at least, and
 * - a header, words over most of its columns, each column's its own, and
 *   text in half its cells, or a name over every column (a table of symbols
 *   has little text in it);
 * - or sizes along its top and down its side (see isCross);
 * - or no header, but a word for each row in its first column, figures
 *   beside it (「質量」 with 10, 15, 20 …).
 * A grid of a drawing has figures over its columns (「275」 over 「30」), the
 * same words over all of them, or little text in it and no name for that.
 * A table of lists side by side says so as they do, each on its own: halves
 * of one have the same names.
 */
export const tellsNames = (whole: Named): boolean => tells(whole) || listsOf(whole).every(tells);

function tells({ table, names }: Named): boolean {
  if (table.single || table.columns < 2 || table.rows - table.head < 2) return false;
  const texts = table.cells.filter((cell) => cell.text !== '');
  const full = texts.length * 2 >= table.cells.length;
  if (table.head > 0) {
    if (isCross(table)) return true;
    const own = wordedColumns(names);
    return own >= 2 && own * 2 >= table.columns && (full || names.columns.every((path) => path.length > 0));
  }
  const first = nameColumn(table);
  if (!full || table.columns - first < 3) return false;
  let named = 0;
  for (let row = 0; row < table.rows; row++) {
    const cell = cellAt(table, row, first);
    if (cell.rows === 1 && cell.columns === 1 && worded(cell.text)) named++;
  }
  const beside = texts.filter((cell) => cell.column > first);
  return named * 2 >= table.rows && beside.filter((cell) => isFigure(cell.text)).length * 2 >= beside.length;
}

/** The tables of a page that name what is in them. */
export function namedTables(tables: readonly Table[]): NamedTable[] {
  return tables
    .map((table) => ({ table, names: namesOf(table) }))
    .filter(tellsNames)
    .map((named) => ({ ...named, lists: listsOf(named) }));
}

const holds = (box: Rect, x: number, y: number) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/**
 * Where in one of those tables a text is: the names of its row and of its
 * column (of a cell over several of them, see rowOver and columnOver), or
 * those of its column in the header. Null where it is in no table, or not
 * inside one cell: text over two of them is named by neither.
 */
export function placeOf(tables: readonly NamedTable[], box: Rect): TableWhere | null {
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const slack = Math.max(2, box.height / 4);
  for (const named of tables) {
    if (!holds(named.table.box, x, y)) continue;
    // In the list it is in; what is over them all, or over the second of two of the same columns, in the table.
    const found = [...named.lists, named].flatMap(({ table, names }) => {
      const cell = table.cells.find((one) => holds(one.box, x, y));
      return cell ? [{ table, names, cell }] : [];
    })[0];
    if (!found) return null;
    const { table, names, cell } = found;
    const fits =
      box.x >= cell.box.x - slack &&
      box.y >= cell.box.y - slack &&
      box.x + box.width <= cell.box.x + cell.box.width + slack &&
      box.y + box.height <= cell.box.y + cell.box.height + slack;
    if (!fits) return null;
    if (cell.row < table.head) {
      const over = commonNames(Array.from({ length: cell.columns }, (_, n) => names.columns[cell.column + n]));
      return over.length > 0 ? { caption: titleOf(table), part: 'head', row: [], column: over } : null;
    }
    const { names: row, short: rowShort, beside } = rowOver(names, cell.row, cell.rows);
    const { names: column, short } = columnOver(names, cell.column, cell.columns);
    const number = cell.rows === 1 ? (names.numbers[cell.row] ?? null) : null;
    if (row.length === 0 && column.length === 0 && number === null) return null;
    return {
      caption: titleOf(table),
      part: 'cell',
      row,
      ...(rowShort.length > 0 && rowShort.length < row.length ? { rowShort } : {}),
      ...(beside > 0 ? { beside } : {}),
      column,
      ...(short.length > 0 ? { short } : {}),
      ...(number !== null ? { number } : {}),
    };
  }
  return null;
}
