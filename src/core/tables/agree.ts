import type { TableParams } from '../params';
import { align, differing, keyOf, leastBetween, shared } from './align';
import { cellAt, reread, type Parted, type Table, type TableCell } from './grid';
import { rowText, wholeOf, type Whole } from './whole';

// Where no rule parts the rows of a table, its lines of text say what they
// are; but a cell may only have wrapped, and wrapped otherwise in the other
// file. Of the ways to read the two tables, the one that fits both is taken:
// what the lines part in one stays parted unless less of the text differs
// where it is whole.

/** The text of a cell, and the column it begins in. */
interface Said {
  text: string;
  column: number;
}

/** A ruled row of a table: its own cells as its rules have them, and as its lines part it. */
interface Ruled {
  /** The part of the table it is in, and which of that part's ruled rows it is. */
  part: number;
  row: number;
  /** All of its text, cells over other rows too. */
  text: string;
  cells: Said[];
  /** The cells over it and other ruled rows. */
  over: Said[];
  /** The rows of its lines, where they part it, each with its cells; and the cells beside all of them (a name set down the page). */
  lines: string[][] | null;
  beside: Said[];
}

interface Read {
  /** The parts as their rules alone have them. */
  plain: Table[];
  rows: Ruled[];
}

const saidIn = (cells: readonly TableCell[]): Said[] =>
  cells.map((cell) => ({ text: keyOf(cell.text), column: cell.column })).filter(({ text }) => text !== '');
const textsOf = (cells: readonly TableCell[]) => saidIn(cells).map(({ text }) => text);
/** What cells say, from the left. */
const across = (...cells: (readonly Said[])[]) =>
  cells
    .flat()
    .sort((a, b) => a.column - b.column)
    .map(({ text }) => text);

function ruledOf(whole: Whole, params: TableParams): Read {
  const plain = whole.parts.map((part) => (part.parted ? reread(part, { cells: [], rows: [] }, params) : part));
  const rows = plain.flatMap((table, part) => {
    const read = whole.parts[part]!;
    return Array.from({ length: table.rows }, (_, row): Ruled => {
      const cells = saidIn(table.cells.filter((cell) => cell.row === row && cell.rows === 1));
      const over = saidIn(table.cells.filter((cell) => cell.rows > 1 && cell.row <= row && row < cell.row + cell.rows));
      const first = read.bounds.indexOf(table.bounds[row]!);
      const count = read.bounds.indexOf(table.bounds[row + 1]!) - first;
      const own = (n: number) => textsOf(read.cells.filter((cell) => cell.row === first + n && cell.rows === 1));
      return {
        part,
        row,
        text: rowText(table, row),
        cells,
        over,
        lines: count > 1 ? Array.from({ length: count }, (_, n) => own(n)) : null,
        beside: count > 1 ? saidIn(read.cells.filter((cell) => cell.row === first && cell.rows === count)) : [],
      };
    });
  });
  return { plain, rows };
}

const sizeOf = (texts: readonly string[]) => texts.reduce((sum, text) => sum + text.length, 0);

/** How much of the text of two rows differs, their cells paired as they are most alike. */
const cellsDiffer = (a: readonly string[], b: readonly string[]) => leastBetween(a, b, differing, (text) => text.length);

/** The texts of a row without those that stand beside all the lines of the other. */
function without(cells: readonly Said[], beside: readonly Said[]): string[] {
  const left = across(beside);
  return across(cells).filter((text) => {
    const at = left.indexOf(text);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

/**
 * Whether less differs between two ruled rows with no line of theirs a row
 * of its own. What a row shares with the next counts for each: one cell of
 * lines for two rows in the one file, a cell of its own for each in the other.
 */
function betterWhole(a: Ruled, b: Ruled): boolean {
  const whole = cellsDiffer(across(a.cells, a.over), across(b.cells, b.over));
  // Beside the lines of the one stands what is a cell like the others of the row that has none.
  const among = (cells: readonly Said[], others: readonly Said[]) => cells.filter(({ text }) => others.some((other) => other.text === text));
  const besideA = a.lines ? a.beside : among(a.cells, b.beside);
  const besideB = b.lines ? b.beside : among(b.cells, a.beside);
  const lines = leastBetween(a.lines ?? [without(a.cells, b.beside)], b.lines ?? [without(b.cells, a.beside)], cellsDiffer, sizeOf);
  return whole < cellsDiffer(across(besideA, a.over), across(besideB, b.over)) + lines;
}

/** The share of their characters two texts have both. */
function alike(a: string, b: string): number {
  const most = Math.max(a.length, b.length);
  return most === 0 ? 0 : shared([...a], [...b]) / most;
}

/**
 * The cells over several ruled rows that the lines part in one file and not
 * in the other, though it has the cell too, or in both at other words: which
 * of them are better left whole (their index in Parted.cells, part by part).
 */
function cellsBetterWhole(a: Whole, readA: Read, b: Whole, readB: Read, pairs: ReadonlyMap<number, number>, params: TableParams): Set<number>[] {
  const starts = readA.plain.map((_, part) => readA.rows.findIndex((row) => row.part === part));
  return a.parts.map((part, p) => {
    const better = new Set<number>();
    for (const n of part.parted?.cells ?? []) {
      const cell = readA.plain[p]!.cells[n]!;
      const text = keyOf(cell.text);
      // The cell of the other file over the rows paired with those of this one.
      let other: { part: number; cell: TableCell; alike: number } | null = null;
      for (let row = cell.row; row < cell.row + cell.rows; row++) {
        const at = pairs.get(starts[p]! + row);
        if (at === undefined) continue;
        const { part: q, row: r } = readB.rows[at]!;
        const table = readB.plain[q]!;
        for (let column = 0; column < table.columns; column++) {
          const one = cellAt(table, r, column);
          if (one.rows < 2 || one.text === '') continue;
          const value = alike(text, keyOf(one.text));
          if (value >= params.pairShare && value > (other?.alike ?? 0)) other = { part: q, cell: one, alike: value };
        }
      }
      if (!other) continue;
      const q = other.part;
      const index = readB.plain[q]!.cells.indexOf(other.cell);
      const partedToo = b.parts[q]!.parted?.cells.includes(index) ?? false;
      const sameText = text === keyOf(other.cell.text);
      const samePieces = () => piecesOf(part, readA.plain[p]!, n) === piecesOf(b.parts[q]!, readB.plain[q]!, index);
      if (!partedToo || (sameText && !samePieces())) better.add(n);
    }
    return better;
  });
}

/** What a cell over several ruled rows was parted into, top to bottom. */
function piecesOf(part: Table, plain: Table, n: number): string {
  const cell = plain.cells[n]!;
  const [top, bottom] = [plain.bounds[cell.row]!, plain.bounds[cell.row + cell.rows]!];
  return part.cells
    .filter((one) => one.column === cell.column && one.columns === cell.columns && one.box.y >= top && one.box.y < bottom)
    .sort((x, y) => x.row - y.row)
    .map((one) => keyOf(one.text))
    .join('\u0000');
}

/**
 * Two tables read so that they fit each other best; null where that is as
 * they were read by themselves.
 */
export function agreed(a: Whole, b: Whole, params: TableParams): [Whole, Whole] | null {
  if (![...a.parts, ...b.parts].some((part) => part.parted)) return null;
  const [readA, readB] = [ruledOf(a, params), ruledOf(b, params)];
  const pairs = align(
    readA.rows.length,
    readB.rows.length,
    (i, j) => readA.rows[i]!.text === readB.rows[j]!.text,
    (i, j) => alike(readA.rows[i]!.text, readB.rows[j]!.text),
    params.pairShare,
  );
  const wholeA = a.parts.map(() => new Set<number>());
  const wholeB = b.parts.map(() => new Set<number>());
  for (const [i, j] of pairs) {
    const [x, y] = [readA.rows[i]!, readB.rows[j]!];
    if ((!x.lines && !y.lines) || !betterWhole(x, y)) continue;
    wholeA[x.part]!.add(x.row);
    wholeB[y.part]!.add(y.row);
  }
  const cellsA = cellsBetterWhole(a, readA, b, readB, new Map(pairs), params);
  const cellsB = cellsBetterWhole(b, readB, a, readA, new Map(pairs.map(([i, j]) => [j, i])), params);
  const again = (whole: Whole, rows: readonly Set<number>[], cells: readonly Set<number>[]): Whole | null => {
    let changed = false;
    const parts = whole.parts.map((part, p) => {
      if (!part.parted) return part;
      const only: Parted = {
        rows: part.parted.rows.filter((row) => !rows[p]!.has(row)),
        cells: part.parted.cells.filter((n) => !cells[p]!.has(n)),
      };
      if (only.rows.length === part.parted.rows.length && only.cells.length === part.parted.cells.length) return part;
      changed = true;
      return reread(part, only, params);
    });
    return changed ? wholeOf(parts) : null;
  };
  const [x, y] = [again(a, wholeA, cellsA), again(b, wholeB, cellsB)];
  return x || y ? [x ?? a, y ?? b] : null;
}
