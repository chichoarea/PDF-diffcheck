import type { Rect, Size } from '../geometry';
import type { TableParams } from '../params';
import type { VisibleStroke } from '../visibility';
import { isCjk } from '../flow/runs';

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
}

export interface Table {
  /** 0-based page in its file: where it begins. */
  page: number;
  /** Where it is on that page. */
  box: Rect;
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
  /** The runs of the page that are in it: indices into those given. */
  runs: number[];
  /**
   * One row at the top of a page: no table on its own (a box round a line),
   * but it may be the last row of the table on the page before, which is
   * taken as more of it there and dropped otherwise (see wholeTables).
   */
  single?: true;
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
 * nearly do, are one; and so are rules side by side this close (a double rule).
 */
function joinRules(rules: readonly Rule[], join: number): Rule[] {
  const sorted = [...rules].sort((a, b) => a.at - b.at || a.from - b.from);
  const out: Rule[] = [];
  let first = 0;
  while (first < sorted.length) {
    let end = first;
    while (end < sorted.length && sorted[end]!.at - sorted[first]!.at <= join) end++;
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
  const ruled = level.filter((rule) => !underlines(rule, runs, plumb, params));
  return { level: joinRules(ruled, params.join), plumb: joinRules(plumb, params.join) };
}

/**
 * A level line right under text, about as wide as it and mostly under it,
 * that does not reach from one plumb rule to another: the text underlined (a
 * figure marked as changed, 「△」 and 「1,434」 together), not a rule of a table.
 */
function underlines(rule: Rule, runs: readonly TextRun[], plumb: readonly Rule[], params: TableParams): boolean {
  const meets = (x: number) =>
    plumb.some((other) => Math.abs(other.at - x) <= params.join && rule.at >= other.from - params.join && rule.at <= other.to + params.join);
  if (meets(rule.from) && meets(rule.to)) return false;
  const over = runs.filter(
    (run) =>
      run.text !== '' &&
      Math.abs(rule.at - (run.bbox.y + run.bbox.height)) <= params.underline * run.size &&
      run.bbox.x < rule.to &&
      run.bbox.x + run.bbox.width > rule.from,
  );
  if (over.length === 0) return false;
  const size = Math.max(...over.map((run) => run.size));
  const from = Math.min(...over.map((run) => run.bbox.x));
  const to = Math.max(...over.map((run) => run.bbox.x + run.bbox.width));
  if (rule.from < from - size || rule.to > to + size) return false;
  const under = over.reduce((sum, run) => sum + Math.min(rule.to, run.bbox.x + run.bbox.width) - Math.max(rule.from, run.bbox.x), 0);
  return under >= (rule.to - rule.from) / 2;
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
 * more one by one (「D 1 9」 is D19; 「71 A 1」 stays as it is).
 */
const unspaced = (text: string) =>
  text
    .replace(/(?<=[　-ヿ㐀-鿿豈-﫿]) +(?=[　-ヿ㐀-鿿豈-﫿])/gu, '')
    .replace(/(?<![\p{L}\p{N}])[\p{L}\p{N}](?: [\p{L}\p{N}](?![\p{L}\p{N}])){2,}/gu, (spaced) => spaced.replace(/ /gu, ''));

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
  middle: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  size: number;
}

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

/** The text of runs in lines; runs on a line with no more room between them than `spaceGap` of their size are one word (m and a raised 2). */
function textOf(lines: readonly Placed[][], runs: readonly TextRun[], spaceGap: number): string {
  let text = '';
  for (const line of lines) {
    let row = '';
    line.forEach((placed, n) => {
      const before = line[n - 1];
      const glued = before !== undefined && placed.left - before.right <= spaceGap * Math.max(placed.size, before.size);
      row = joinText(row, runs[placed.run]!.text, glued);
    });
    text = joinText(text, row);
  }
  return unspaced(text);
}

/** A cell as the grid has it, before its rows are known. */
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
/** A dash for nothing there. */
const DASH = /^[-‐‑–—―−－ー…]+$/u;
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
const said = (text: string) => text !== '' && !DASH.test(bare(text));

/**
 * How many rows from the top are the header: the first row and the rows its
 * cells reach down to, and on down to the first row of figures (in which at
 * least half the cells right of the names that say something hold figures).
 * A row that names itself before that is one of the table's rows (a row to
 * be filled in), unless it has words over the columns of figures (a second
 * row of the header, its first cell naming the column of names: 「事業」 beside
 * 「2013年度実績」). A table that begins with figures has none.
 */
function headOf(table: Pick<Table, 'cells' | 'grid' | 'rows' | 'columns'>): number {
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
  head = Math.min(head, figures, table.rows - 1);
  while (head < Math.min(figures, table.rows - 1)) {
    const name = cellAt(table, head, names);
    if (name.row === head && name.text !== '') {
      const words = overFigures.some((column) => {
        const text = cellAt(table, head, column).text;
        return said(text) && !isFigure(text);
      });
      if (!words) break;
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
    caption: null,
    runs: [...left.runs, ...right.runs].sort((a, b) => a - b),
  };
  table.head = headOf(table);
  return table;
}

/** A note of the unit a table is in: 「(単位:百万円)」, 「(Unit: €)」. */
const UNIT = /^[(（[［]?\s*(?:単位|单位|unit)/iu;

/**
 * The text right above a table: the line no further off than `captionGap`
 * times its size, overlapping the table across. A note of the unit next to
 * the table is taken with the line above it.
 */
function captionOf(box: Rect, runs: readonly TextRun[], free: readonly number[], params: TableParams): string | null {
  const placed: Placed[] = [];
  for (const n of free) {
    const run = runs[n]!;
    if (run.text === '') continue;
    const { x, y, width, height } = run.bbox;
    if (x + width < box.x || x > box.x + box.width) continue;
    const bottom = y + height;
    if (bottom > box.y + params.join || bottom < box.y - 4 * params.captionGap * run.size) continue;
    placed.push({ run: n, middle: y + height / 2, top: y, bottom, left: x, right: x + width, size: run.size });
  }
  const lines = linesOf(placed, params.lineTolerance).reverse();
  const parts: string[] = [];
  let edge = box.y;
  for (const line of lines) {
    const bottom = Math.max(...line.map((run) => run.bottom));
    const size = Math.max(...line.map((run) => run.size));
    if (edge - bottom > params.captionGap * size) break;
    const text = textOf([line], runs, params.spaceGap);
    parts.unshift(text);
    edge = Math.min(...line.map((run) => run.top));
    if (!UNIT.test(text)) break;
  }
  const caption = parts.join(' ').trim();
  if (caption === '' || (parts.length === 1 && UNIT.test(caption))) return null;
  // Figures over a table (a rate and its change, beside the table): no title.
  const letters = caption.replace(/[\s.,，+\-−△▲%％()（）]/gu, '');
  return (letters.match(/\d/gu)?.length ?? 0) * 2 > letters.length ? null : caption;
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
  const xs = positions(
    plumb.map((rule) => rule.at),
    params.minCell,
  );
  const ys = positions(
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
  ys.splice(0, ys.length, ...parting(ys, level, xs));
  xs.splice(0, xs.length, ...parting(xs, plumb, ys));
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
  const box = { x: xs[0]!, y: ys[0]!, width: xs[C]! - xs[0]!, height: ys[R]! - ys[0]! };
  const taken: number[] = [];
  runs.forEach((run, n) => {
    const { x, y, width, height } = run.bbox;
    const cx = x + width / 2;
    const cy = y + height / 2;
    if (cx < box.x || cx > box.x + box.width || cy < box.y || cy > box.y + box.height) return;
    taken.push(n);
    if (run.text === '') return;
    const region = regionOf[stretchOf(ys, cy) * C + stretchOf(xs, cx)]!;
    region.runs.push({ run: n, middle: cy, top: y, bottom: y + height, left: x, right: x + width, size: run.size });
  });

  // A cell over several rows whose lines stand one in each of them (the rule
  // between them drawn only across some of the columns): a cell in each.
  for (const region of new Set(regionOf)) {
    if (region.r1 === region.r0) continue;
    const lines = linesOf(region.runs, params.lineTolerance);
    if (lines.length !== region.r1 - region.r0 + 1) continue;
    const middle = (line: Placed[]) => line.reduce((sum, run) => sum + run.middle, 0) / line.length;
    if (!lines.every((line, n) => stretchOf(ys, middle(line)) === region.r0 + n)) continue;
    lines.forEach((line, n) => {
      const r = region.r0 + n;
      const part: Region = { r0: r, r1: r, c0: region.c0, c1: region.c1, runs: line, ruled: n === 0 && region.ruled };
      for (let c = region.c0; c <= region.c1; c++) regionOf[r * C + c] = part;
    });
  }

  // A cell over several rows beside rows ruled off in other columns only
  // (accounts rule over a total in the columns of figures, not across the
  // names): a cell in each row, with its lines there, where it has lines in
  // each, none across a rule, and all but one in a row at most level with
  // text in other cells of that row. Not so a group (its name in its middle),
  // a note over several rows, or a name set down the page a character a line.
  for (const region of new Set(regionOf)) {
    if (region.r1 === region.r0) continue;
    const lines = linesOf(region.runs, params.lineTolerance);
    if (lines.length < 2 || lines.every((line) => line.length === 1 && [...runs[line[0]!.run]!.text].length === 1)) continue;
    const middle = (line: Placed[]) => line.reduce((sum, run) => sum + run.middle, 0) / line.length;
    const rules = ys.slice(region.r0 + 1, region.r1 + 1);
    const across = (line: Placed[]) => {
      const top = Math.min(...line.map((run) => run.top));
      const bottom = Math.max(...line.map((run) => run.bottom));
      return rules.some((y) => top < y && bottom > y);
    };
    if (lines.some(across)) continue;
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
        beside.some((run) => Math.abs(run.middle - middle(line)) <= params.lineTolerance * Math.max(run.size, line[0]!.size)),
      );
      if (level.length === 0 || mine.length - level.length > 1) break;
      each.push(mine.flat());
    }
    if (each.length !== region.r1 - region.r0 + 1) continue;
    each.forEach((placed, n) => {
      const r = region.r0 + n;
      const part: Region = { r0: r, r1: r, c0: region.c0, c1: region.c1, runs: placed, ruled: n === 0 && region.ruled };
      for (let c = region.c0; c <= region.c1; c++) regionOf[r * C + c] = part;
    });
  }

  // Rows without rules between them: the lines that run across the cells.
  // A row is parted where each of its lines has text in two cells at least,
  // and either in more than half of its cells that have any, or a cell of
  // figures has a figure on more than one of them (the share under a profit,
  // in some columns only). A line with text in one cell only, which had text
  // in the line before, is that cell's text going on to a second line, and so
  // are words in cells they filled on the line before (a heading of three
  // lines in a narrow column); and lines that stand side by side, one
  // reaching down into the other (a name on two lines, its figures on one
  // between them), are one: names in two cells that go on to a second line
  // beside figures are not lines that run across. A name alone on its line
  // goes on with the next line where that line has more of the same cell at
  // its left, or the name filled its cell (「当社株主に帰属する」, then
  // 「当期純利益」 and its figures); where the next line stands further in, it
  // is a heading over the rows below it (「【事業会社】」), a row of its own.
  const splits: number[][] = ys.slice(0, R).map(() => []);
  for (let r = 0; r < R; r++) {
    const own = [...new Set(regionOf.slice(r * C, (r + 1) * C))].filter((region) => region.r0 === r && region.r1 === r);
    const placed = own.flatMap((region) => region.runs.map((run) => ({ run, region })));
    if (placed.length === 0) continue;
    const lines = linesOf(
      placed.map(({ run }) => run),
      params.lineTolerance,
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
    const leftOf = (line: Placed[], cell: Region) => Math.min(...line.filter((run) => owner.get(run) === cell).map((run) => run.left));
    lines.forEach((line, n) => {
      const cells = new Set(line.map((run) => owner.get(run)!));
      const top = Math.min(...line.map((run) => run.top));
      const bottom = Math.max(...line.map((run) => run.bottom));
      const size = Math.min(...line.map((run) => run.size));
      const left = new Map([...cells].map((cell) => [cell, leftOf(line, cell)]));
      // A heading: alone in its cell, over a line that stands further in there.
      const next = lines[n + 1];
      const only = cells.size === 1 ? [...cells][0]! : null;
      const heading = only !== null && next !== undefined && next.some((run) => owner.get(run) === only) && leftOf(next, only) > left.get(only)! + size;
      // The cells this line fills: no more room left in them than `wrapRoom`.
      const full = new Set(
        [...cells].filter((cell) => {
          const mine = line.filter((run) => owner.get(run) === cell);
          const width = Math.max(...mine.map((run) => run.right)) - Math.min(...mine.map((run) => run.left));
          return width >= xs[cell.c1 + 1]! - xs[cell.c0]! - params.wrapRoom * Math.max(...mine.map((run) => run.size));
        }),
      );
      const last = rows.at(-1);
      const beside = before !== null && before.bottom - top > params.overlap * Math.min(before.size, size);
      const goesOn =
        (last !== undefined && cells.size === 1 && last.cells.has([...cells][0]!)) ||
        (before !== null && [...cells].every((cell) => before!.full.has(cell)) && line.every((run) => !isFigure(runs[run.run]!.text)));
      const alone = last !== undefined && last.cells.size === 1 ? [...last.cells][0]! : null;
      const named = alone !== null && cells.has(alone) && (last!.full.has(alone) || left.get(alone)! <= last!.left.get(alone)! + size);
      if (last && !heading && (beside || goesOn || named)) {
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
    const filled = new Set(placed.map(({ region }) => region)).size;
    const across = rows.filter((_, n) => !heading(n));
    if (across.length < 2 || across.some((row) => row.cells.size < 2)) continue;
    const figures = own.some(
      (region) =>
        rows.filter((row) => row.cells.has(region)).length > 1 && region.runs.every((run) => isFigure(runs[run.run]!.text)),
    );
    if (!across.every((row) => row.cells.size * 2 > filled) && !figures) continue;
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
  const lineTolerance = params.lineTolerance;
  const addCell = (row0: number, row1: number, region: Region, placed: Placed[], ruled: boolean) => {
    const lines = linesOf(placed, lineTolerance);
    const cell: TableCell = {
      page,
      row: row0,
      rows: row1 - row0 + 1,
      column: region.c0,
      columns: region.c1 - region.c0 + 1,
      box: { x: xs[region.c0]!, y: bounds[row0]!, width: xs[region.c1 + 1]! - xs[region.c0]!, height: bounds[row1 + 1]! - bounds[row0]! },
      text: textOf(lines, runs, params.spaceGap),
      indent: placed.length === 0 ? null : Math.min(...placed.map((run) => run.left)),
      lines: lines.length,
      ink:
        placed.length === 0
          ? null
          : { top: Math.min(...placed.map((run) => run.top)), bottom: Math.max(...placed.map((run) => run.bottom)) },
      ruled,
    };
    for (let row = row0; row <= row1; row++) {
      for (let column = region.c0; column <= region.c1; column++) grid[row * C + column] = cells.length;
    }
    cells.push(cell);
  };
  for (const region of new Set(regionOf)) {
    const parts = region.r0 === region.r1 ? splits[region.r0]! : [];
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
  const filled = cells.filter((cell) => cell.text !== '').length;
  if (rows < (single ? 1 : params.minRows) || C < params.minColumns || filled < 2) return null;
  if (cells.some((cell) => cell.lines > params.maxCellLines)) return null;
  if (cells.length <= params.frameCells && box.width * box.height > (pageSize.width * pageSize.height) / 2) return null;

  const table: Table = { page, box, rows, columns: C, cells, grid, edges: xs, bounds, head: 0, caption: null, runs: taken };
  table.head = headOf(table);
  return table;
}

/**
 * The tables of a page drawn with rules, from the top of the page down. A
 * grid that holds another one is a frame round it, not a table. `runs` are
 * the page's text runs; each table says which of them are in it.
 */
export function findTables(
  strokes: readonly VisibleStroke[],
  runs: readonly TextRun[],
  page: number,
  pageSize: Size,
  params: TableParams,
): Table[] {
  const rules = rulesOf(strokes, runs, params);
  if (!rules) return [];
  const { level, plumb } = rules;
  const found: Table[] = [];
  const left: [Rule[], Rule[]][] = [];
  for (const group of crossingGroups(level, plumb, params.join)) {
    const levelOnes = group.filter((n) => n < level.length).map((n) => level[n]!);
    const plumbOnes = group.filter((n) => n >= level.length).map((n) => plumb[n - level.length]!);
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
  for (const table of tables) if (!table.single) table.caption = captionOf(table.box, runs, free, params);
  return tables;
}
