import { widthOf } from '../flow/runs';
import { cellAt, isFigure, nameColumn, said, type Table, type TableCell } from './grid';

/** The cells of a column of its own below the header, top to bottom. */
const ownCells = (table: Table, column: number) =>
  table.cells.filter((cell) => cell.column === column && cell.columns === 1 && cell.row >= table.head).sort((a, b) => a.row - b.row);

/**
 * A column that numbers the rows: whole numbers (or such in circles) going up
 * down it, mostly one at a time (a number can be left out), or from 1 again in
 * a new group; three at least. (Storeys from the top down, 2, 1, are not.)
 */
function numbering(table: Table, column: number): boolean {
  const numbers = ownCells(table, column)
    .filter((cell) => cell.text !== '')
    .map((cell) => {
      const text = cell.text.normalize('NFKC');
      return /^\d{1,4}$/u.test(text) ? Number(text) : NaN;
    });
  if (numbers.length < 3 || numbers.some((n) => Number.isNaN(n))) return false;
  let skips = 0;
  let rises = 0;
  for (let at = 1; at < numbers.length; at++) {
    const step = numbers[at]! - numbers[at - 1]!;
    if (step <= 0 && numbers[at] !== 1) return false;
    if (step > 0) rises++;
    if (step > 1) skips++;
  }
  return rises >= 2 && skips <= Math.max(1, 0.2 * (numbers.length - 1));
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
   * over several rows beside it), then its own; and where others have the same
   * ones, the cells beside it that tell it from them (「本管」 「200」). None for
   * a row of the header.
   */
  rows: string[][];
  /** For each row, how many of the last of those are cells beside it, no names of its own: they may change (see ownNames). */
  beside: number[];
  /**
   * Whether those are the figures the table is sorted by: posts by where they
   * stand, 「階2」 「X2.5」 「Y11」. A row is found by all of that.
   */
  sorted: boolean;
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
  /** The first column right of the names of the rows. */
  values: number;
}

/**
 * Where the names of the rows are: the columns from `first` to `values`, of
 * which those `counted` number the rows; `own` is that of their own names,
 * and `last` the last one the cell of the header over it goes on over.
 * `goesOn`: a name there is that of the rows under it as well, where these
 * have none.
 */
function nameColumns(table: Table): { first: number; values: number; counted: Set<number>; own: number; last: number; goesOn: boolean } {
  const first = nameColumn(table);
  const values = figureColumn(table, first);
  const counted = new Set<number>();
  for (let column = first; column < values; column++) if (numbering(table, column)) counted.add(column);
  // The column of the rows' own names: the first in which half the rows at
  // least have a cell of their own with text. Cells left of it are groups
  // the rows are in (「一辺 1.5m」「平型」 beside 「コンクリート」); cells right of
  // it before the figures say more of the row (its unit), not its name.
  const body = table.rows - table.head;
  const lastUnder = (column: number) => {
    if (table.head === 0) return column;
    const over = cellAt(table, table.head - 1, column);
    return over.column + over.columns - 1;
  };
  for (let column = first; column < Math.min(values, table.columns); column++) {
    if (counted.has(column)) continue;
    let count = 0;
    for (let row = table.head; row < table.rows; row++) {
      const cell = cellAt(table, row, column);
      if (cell.text !== '' && cell.row === row && cell.rows === 1) count++;
    }
    if (count * 2 >= body) return { first, values, counted, own: column, last: lastUnder(column), goesOn: false };
  }
  // Where none has: most names are in cells over several rows, or stand in the
  // first of them. The first column that has any of one row, if half the rows
  // are beside a name there.
  for (let column = first; column < Math.min(values, table.columns); column++) {
    if (counted.has(column)) continue;
    let count = 0;
    let single = false;
    for (let row = table.head; row < table.rows; row++) {
      const cell = cellAt(table, row, column);
      if (cell.text === '') continue;
      count++;
      if (cell.rows === 1 && cell.columns === 1) single = true;
    }
    if (!single) continue;
    if (count * 2 >= body) return { first, values, counted, own: column, last: lastUnder(column), goesOn: true };
    break;
  }
  return { first, values, counted, own: first, last: lastUnder(first), goesOn: false };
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
/** The same name as the row above it has. */
const DITTO = /^[〃″]$/u;

/** So many cells at most tell rows with the same name apart, each no wider than this (in units of its size): what is longer is no name. */
const BESIDE = 2;
const BESIDE_WIDTH = 12;
/** A figure is written right after it, as people do: a single letter (「X2.8」), kana or kanji (「階1」), an abbreviation (「No.3」). */
const CLOSE = /^\p{L}$|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー.．]$/u;
/** So many figures of a column that are not less than that of the row before, and none that is: they are sizes. One alone may be an amount, by chance. */
const RISES = 2;

const keyOf = (names: readonly string[]) => names.join('\u0000');

/**
 * Of groups of rows, those of each with the same names: the cells beside them
 * that tell each row of a group from the others; null for a group where none
 * do. Words, or sizes: figures that go up from row to row (「本管」 of 200, 250,
 * 300), as amounts do not. With a word among them (0.50, 0.50, 1.30, 「計」)
 * they are amounts more likely: two that are the same tell nothing then.
 */
function besideOf(table: Table, groups: readonly (readonly number[])[], ends: readonly number[], skip: ReadonlySet<number>): (string[][] | null)[] {
  const found = groups.map((rows) => rows.map((): string[] => []));
  const isApart = (names: readonly string[][]) => new Set(names.map(keyOf)).size;
  const valueOf = (text: string) => Number(text.normalize('NFKC').replace(/[^\d.]/gu, ''));
  for (let column = Math.min(...ends); column < table.columns; column++) {
    if (skip.has(column)) continue;
    const taken: { n: number; names: string[][] }[] = [];
    const sizes: typeof taken = [];
    let [rises, level, falls, mixed] = [0, 0, 0, false];
    groups.forEach((rows, n) => {
      if (column < ends[n]!) return;
      const so = found[n]!;
      if (isApart(so) === rows.length || so[0]!.length === BESIDE) return;
      const texts = rows.map((row) => cellAt(table, row, column).text);
      if (texts.some((text) => !said(text) || widthOf(text) > BESIDE_WIDTH)) return;
      const names = so.map((own, k) => [...own, texts[k]!]);
      if (isApart(names) === isApart(so)) return;
      if (!texts.some(isFigure)) {
        taken.push({ n, names });
        return;
      }
      const last = new Map<string, number>();
      for (const [k, text] of texts.entries()) {
        if (!isFigure(text)) {
          mixed = true;
          continue;
        }
        const [among, value] = [keyOf(so[k]!), valueOf(text)];
        const before = last.get(among);
        if (before !== undefined) {
          if (value > before) rises++;
          else if (value === before) level++;
          else falls++;
        }
        last.set(among, value);
      }
      sizes.push({ n, names });
    });
    const sized = falls === 0 && rises + (mixed ? 0 : level) >= RISES;
    for (const { n, names } of sized ? [...taken, ...sizes] : taken) found[n] = names;
  }
  // As many of them as it takes: each of them, or none.
  return found.map((all) => {
    if (isApart(all) < all.length) return null;
    return all.map((names) => {
      const least = names.findIndex((_, k) => all.every((other) => other === names || keyOf(other.slice(0, k + 1)) !== keyOf(names.slice(0, k + 1))));
      return names.slice(0, least + 1);
    });
  });
}

/** So many rows in order one after the other at least, before it is the order of the table. */
const SORTED = 5;

/**
 * The two columns a table is sorted by, whose rows have no other names than
 * the groups they are in: the first two right of the names with a figure for
 * each of those rows, where these go up through every group, the one within
 * the other. Where posts stand comes so; amounts do not.
 */
function sortedBy(table: Table, groups: readonly (readonly number[])[], from: number, skip: ReadonlySet<number>): [number, number] | null {
  const valueOf = ({ text, columns }: TableCell) =>
    columns === 1 && isFigure(text) ? Number(text.normalize('NFKC').replace(/[−△▲▼]/gu, '-').replace(/[^-\d.]/gu, '')) : NaN;
  const found: number[] = [];
  for (let column = from; column < table.columns && found.length < 2; column++) {
    if (!skip.has(column) && groups.every((rows) => rows.every((row) => !Number.isNaN(valueOf(cellAt(table, row, column)))))) found.push(column);
  }
  const [a, b] = found;
  if (a === undefined || b === undefined) return null;
  /** One row after another of a group; not the rows of one post, which is in cells over them. */
  const steps = groups.flatMap((rows) =>
    rows.slice(1).flatMap((row, k) => {
      const [was, is] = [rows[k]!, row].map((one) => [cellAt(table, one, a), cellAt(table, one, b)] as const) as [[TableCell, TableCell], [TableCell, TableCell]];
      return was[0] === is[0] && was[1] === is[1] ? [] : [[valueOf(is[0]) - valueOf(was[0]), valueOf(is[1]) - valueOf(was[1])] as const];
    }),
  );
  if (steps.length < SORTED) return null;
  const goesUp = (outer: 0 | 1, inner: 0 | 1) => steps.every((step) => step[outer] > 0 || (step[outer] === 0 && step[inner] > 0)) && steps.some((step) => step[outer] === 0);
  return goesUp(0, 1) || goesUp(1, 0) ? [a, b] : null;
}

export function namesOf(table: Table): TableNames {
  const { first, values, counted, own: ownColumn, last, goesOn } = nameColumns(table);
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
        // Empty: where the names are indented, or a group the row is in has no
        // name; or the name above goes on for it, in the same groups.
        if (next.text === '') {
          const above = goesOn && next.column === ownColumn && row > table.head ? rows[row - 1]!.slice(0, names.length + 1) : [];
          if (above.length <= names.length || !names.every((name, n) => name === above[n])) continue;
          cell = own[row - 1]!;
          names.push(above.at(-1)!);
          break;
        }
        cell = next;
        start ??= cell.column;
        const above = DITTO.test(cell.text) ? rows.at(-1)?.[names.length] : undefined;
        names.push(above ?? cell.text);
        // Its own name: in the column of names, or right of it where that is
        // empty, or holds a group of rows (「ALC」, then 「仕上げなし」 and
        // 「仕上げあり」) under a header that goes on over the next column too.
        if (column > ownColumn && (cell.rows === 1 || column > last)) break;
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
  // whose name is its own, if it is another one for each (「<利益率>」 under each
  // profit); else with what stands beside them (see besideOf). The groups a
  // row and the one it is named by are both in, it is in once.
  const counts = (all: readonly (readonly string[])[]) => {
    const count = new Map<string, number>();
    for (const names of all) if (names.length > 0) count.set(keyOf(names), (count.get(keyOf(names)) ?? 0) + 1);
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
  /** Each name with the cells it is in: one over several rows is one name. */
  const cells = new Map<string, Set<TableCell>>();
  rows.forEach((names, row) => {
    if (own[row]) cells.set(keyOf(names), (cells.get(keyOf(names)) ?? new Set()).add(own[row]!));
  });
  const named = rows.map((names) => [...names]);
  for (let row = table.head; row < table.rows; row++) {
    const indent = own[row]?.indent;
    if (indent == null || cells.get(keyOf(rows[row]!))!.size === 1 || rows[row]!.length === 0) continue;
    const column = own[row]!.column;
    for (let above = row - 1; above >= table.head; above--) {
      const outer = own[above];
      if (!outer || outer.column !== column || outer.indent == null || keyOf(rows[above]!) === keyOf(rows[row]!)) continue;
      if (outer.indent >= indent - 2 || (bare(above) && ruledBetween(above, row, column))) continue;
      named[row] = by(rows[above]!, rows[row]!);
      break;
    }
  }
  const then = counts(named);
  const done = named.map((names) => [...names]);
  const beside = named.map(() => 0);
  const alike = new Map<string, number[]>();
  named.forEach((names, row) => {
    if (names.length === 0 || then.get(keyOf(names)) === 1) return;
    alike.set(keyOf(names), [...(alike.get(keyOf(names)) ?? []), row]);
  });
  /** The nearest row above whose name is its own; -1 where there is none. */
  const ownerOf = (row: number) => {
    for (let above = row - 1; above >= table.head; above--) if (named[above]!.length > 0 && then.get(keyOf(named[above]!)) === 1) return above;
    return -1;
  };
  const groups = [...alike.values()].map((those) => ({ those, owners: those.map(ownerOf) }));
  const isOwned = ({ those, owners }: (typeof groups)[number]) => !owners.includes(-1) && new Set(owners).size === those.length;
  const others = groups.filter((group) => !isOwned(group)).map(({ those }) => those);
  const ends = others.map((those) => Math.max(...those.map((row) => own[row]!.column + own[row]!.columns)));
  const columns = headersOf(table);
  const short = shortest(columns);
  const found = new Map(besideOf(table, others, ends, counted).map((names, n) => [others[n]!, names]));
  const order = others.length > 0 ? sortedBy(table, others, Math.max(...ends), counted) : null;
  /** A figure under what its column is called: by itself it says little. */
  const under = (text: string, column: number) => {
    const head = short[column]!.join(' ');
    if (!isFigure(text) || !worded(head) || widthOf(head) > BESIDE_WIDTH) return text;
    return `${head}${/^\d/u.test(text) && CLOSE.test(head) ? '' : ' '}${text}`;
  };
  for (const { those, owners } of groups) {
    const beyond = found.get(those);
    if (order && beyond !== undefined) {
      for (const row of those) {
        const groupOf = (name: string) => {
          for (let column = first; column <= ownColumn; column++) if (cellAt(table, row, column).text === name) return under(name, column);
          return name;
        };
        done[row] = [...named[row]!.map(groupOf), ...order.map((column) => under(cellAt(table, row, column).text, column))];
        beside[row] = order.length;
      }
    } else if (beyond) {
      those.forEach((row, n) => {
        done[row] = [...named[row]!, ...beyond[n]!];
        beside[row] = beyond[n]!.length;
      });
    } else if (new Set(owners).size > 1) {
      those.forEach((row, n) => {
        if (owners[n]! >= 0) done[row] = by(named[owners[n]!]!, named[row]!);
      });
    }
  }

  const ownOf = (names: readonly string[], row: number) => names.slice(0, names.length - beside[row]!);
  // Of rows told apart by the cells beside them, one stands for all: they have one name.
  const seen = new Set<string>();
  const paths = done.map((names, row) => {
    const path = ownOf(names, row);
    const again = beside[row]! > 0 && seen.has(keyOf(path));
    seen.add(keyOf(path));
    return again ? [] : path;
  });
  const ending = new Map(shortestEnd(paths).map((short, row) => [keyOf(paths[row]!), short]));
  const rowShort = done.map((names, row) => [...(ending.get(keyOf(ownOf(names, row))) ?? []), ...names.slice(names.length - beside[row]!)]);
  return { rows: done, beside, sorted: order !== null, rowShort, columns, short, numbers, numbering: [...counted], values: ownColumn + 1 };
}

/** For each column, the texts of the header over it, from the top. */
function headersOf(table: Table): string[][] {
  return Array.from({ length: table.columns }, (_, column) => {
    const names: string[] = [];
    let last: TableCell | null = null;
    for (let row = 0; row < table.head; row++) {
      const cell = cellAt(table, row, column);
      if (cell === last) continue;
      last = cell;
      if (cell.text !== '' && names.at(-1) !== cell.text) names.push(cell.text);
    }
    return names;
  });
}

/** What a row is called, without the cells beside it but those the table is sorted by: what it is paired with a row of the other file by. */
export const ownNames = ({ rows, beside, sorted }: Pick<TableNames, 'rows' | 'beside' | 'sorted'>, row: number): string[] =>
  sorted ? rows[row]! : rows[row]!.slice(0, rows[row]!.length - beside[row]!);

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

/** The names that all of these have, from the first on: those of a cell over several rows or columns. */
export function commonNames(paths: readonly (readonly string[] | undefined)[]): string[] {
  const [first = [], ...rest] = paths.map((path) => path ?? []);
  let length = first.length;
  for (const path of rest) {
    let same = 0;
    while (same < length && same < path.length && path[same] === first[same]) same++;
    length = same;
  }
  return first.slice(0, length);
}

/** Between the first and the last of the rows or columns that a cell goes on over: 「C1 – C3」. */
const TO = ' – ';

/** What a cell is named by: the names of its rows or its columns, and as many of them as the list has to write. */
export interface NameOver {
  names: string[];
  short: string[];
  /** So many of the last of each are cells beside a row (see TableNames.beside). */
  beside: number;
}

function nameOver(
  all: readonly (readonly string[])[],
  short: readonly (readonly string[])[],
  at: number,
  count: number,
  from: number,
  beside: readonly number[] = [],
): NameOver {
  // One without a name goes on from the one before it.
  const over = Array.from({ length: count }, (_, n) => at + n).filter((n) => all[n] !== undefined && all[n]!.length > 0);
  if (over.length === 0) return { names: [], short: [], beside: 0 };
  const [first, last] = [over[0]!, over.at(-1)!];
  if (first === last) return { names: [...all[first]!], short: [...short[first]!], beside: beside[first] ?? 0 };
  const common = commonNames(over.map((n) => all[n]));
  /** Whether another one than those has these names, from the first on. */
  const elsewhere = (names: readonly string[]) =>
    all.some((path, n) => n >= from && (n < at || n >= at + count) && path.length > 0 && names.every((name, k) => path[k] === name));
  if (at + count <= from || !elsewhere(common)) {
    const those = commonNames(over.map((n) => short[n]));
    return { names: common, short: those.length > 0 ? those : common, beside: 0 };
  }
  const depth = Math.min(common.length, ...over.map((n) => all[n]!.length - 1));
  // An end by as few of its names as no other one has: a group it is over all of, by the name of that.
  const end = (path: readonly string[]) => {
    let to = depth + 1;
    while (to < path.length && elsewhere(path.slice(0, to))) to++;
    return path.slice(depth, to).join(' ');
  };
  const [one, other] = [end(all[first]!), end(all[last]!)];
  const range = one === other ? one : one + TO + other;
  const names = [...common.slice(0, depth), range];
  // From one size to another: of what, too.
  const own = Math.min(depth, ...over.map((n) => (beside[n] ? all[n]!.length - beside[n]! - 1 : depth)));
  return { names, short: names.slice(own), beside: 0 };
}

/**
 * What a cell over `count` columns from `column` on is named by: the names
 * they have in common, where it is over every column that has those (「増減」
 * over 「額」 and 「率」; none, over all of them beside the names of the rows);
 * else from the first of them to the last (「C種 – D種」). One of them alone
 * would say that the others stayed.
 */
export const columnOver = (names: TableNames, column: number, count: number): NameOver =>
  nameOver(names.columns, names.short, column, count, names.values);

/** …and a cell over `count` rows from `row` on, by the rows. */
export const rowOver = (names: TableNames, row: number, count: number): NameOver => nameOver(names.rows, names.rowShort, row, count, 0, names.beside);

/** …and a cell of one row, that has `text`, by that row; of the cells that tell it from others with its name, not by that very one: 「本管」, not 「本管 200」, of 200. */
export function rowBeside(names: TableNames, row: number, text: string): NameOver {
  const all = nameOver(names.rows, names.rowShort, row, 1, 0, names.beside);
  const without = (path: readonly string[]) => path.filter((name, n) => n < path.length - all.beside || name !== text);
  const left = without(all.names);
  return { names: left, short: without(all.short), beside: all.beside - (all.names.length - left.length) };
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
