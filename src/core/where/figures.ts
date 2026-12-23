import { center, containsPoint, unionRect, type Point, type Rect } from '../geometry';
import { gapBetween, grown, isLevel, spelled, type Drawing, type Line } from './drawing';
import type { Title } from './titles';

// The figures of a sheet, each with its title. The sheet is cut through, down
// it or across it, where a cut crosses the least of what is drawn, and the
// parts again, until each has one title. Titles stand under their figures on
// one sheet and over them on another: it is cut both ways, and the better one
// is how this sheet does it. Where neither is good, or both are, no figure is
// named: a place that is told wrong is worse than one that is not.

export interface Figure {
  name: string;
  /** What is drawn of it, with the labels in it. */
  box: Rect;
  /** What of it lies in the part of another figure, across the cut between them: labels, with the lines that go from them. */
  over: readonly Rect[];
  /** Its title, the number and the scale of it. */
  title: Rect;
}

/** All of a figure, with its title and what is across the cut. */
export const extentOf = ({ box, over, title }: Figure): Rect => [title, ...over].reduce(unionRect, box);

/** The figure a place is in, or in whose title; of two, the smaller piece. */
export function figureIn(figures: readonly Figure[], at: Point): Figure | undefined {
  let best: { figure: Figure; area: number } | null = null;
  for (const figure of figures) {
    for (const box of [figure.box, figure.title, ...figure.over]) {
      const area = box.width * box.height;
      if (containsPoint(box, at) && (!best || area < best.area)) best = { figure, area };
    }
  }
  return best?.figure;
}

/**
 * What goes over the sheet for more than this share of it is its frame, or a
 * rule between the figures; and so is what goes from one of these to another,
 * no shorter than this.
 */
const RULE = 0.6;
const BETWEEN = 0.08;
/** A cut along such a rule is so much the better, if the rule goes along this share of it. */
const ALONG_RULE = 1.5;
const RULED = 0.8;
/** What stands alone and is no larger than this share of the sheet (an arrow to the north) counts this much where a cut goes through it. */
const SMALL = 0.12;
const LITTLE = 0.2;
/** A figure is no further from its title than so many squares; … */
const FROM_TITLE = 60;
/** …what hangs together with it is as far from one piece to the next as this, or, where only a bit of a figure would be had like that, further. */
const TOGETHER = [2, 4, 8];
/**
 * It is only a bit if it has less than this share of what is drawn there and
 * is no larger than so many times its title; under a heading, if it has less
 * than this share.
 */
const MOST = 0.25;
const TITLES = 1.5;
const MOST_UNDER_HEADING = 0.8;
/** Under a heading, what stands apart is of it, too, if this share of what is drawn there is in it: not the few lines of a mark at the foot of the page. */
const MORE = 0.04;
/** Numbered titles are over their figures if no more than this share of what is drawn is over the first of them; under them, if no more is under the last. */
const LITTLE_BESIDE = 0.03;
/** A text so much of the sheet wide is a line of a note, no label. */
const LINE = 0.3;
/** To tell of which figure a label is, what is no further apart than so many squares hangs together: a line begins a little beside its text. */
const HANGS = 3;
/**
 * Labels are no more than this share of what is at the title of either figure;
 * what is more than that of the one it lies at is of the other if it hangs
 * together with that at more places than these, not by a line or two.
 */
const LABELS = 0.6;
const LINKS = 24;
/** A title of several figures stands right at the titles of these: no further off than so many of its letters. */
const AT_TITLES = 3;
/** What it costs to leave a title without its figure, by the cut and at the end. */
const CUT_OFF = 3;
const LOST = 6;
/** Good is what costs less than this for each title, and much less than the other way; and as many titles as this have a figure. */
const PER_TITLE = 5;
const PER_NUMBER = 8;
const BETTER = 0.75;
const NAMED = 0.7;

interface Part {
  title: number;
  figure: Rect | null;
  area: Area;
  /** Where the figure begins, at its title. */
  start: readonly number[];
}

/** A table that says something: not the tiles of a floor, nor a chain of dimensions. */
export function saysSomething({ cells }: Drawing['tables'][number]): boolean {
  const said = cells.filter(({ text }) => text !== '');
  return said.length > 0.5 * cells.length && said.filter(({ text }) => /\p{L}/u.test(text)).length > 0.25 * said.length;
}

/** What a table is called; it stands no more than so many letters over it. */
const TABLE_NAME = /(?:表|一覧|リスト|明細|SCHEDULE|LIST|TABLE)\s*(?:[([〔][^()]*[)\]〕]\s*)*$/iu;
const OVER_TABLE = 2.5;

/** Where the tables of a sheet are that say something, each with its name over it. */
export function namedTables({ tables, words }: Drawing): Rect[] {
  const said = tables.filter(saysSomething);
  const names = said.length > 0 ? [...words.filter(isLevel), ...spelled(words, OVER_TABLE)].filter(({ text }) => TABLE_NAME.test(text)) : [];
  return said.map(({ box }) => {
    const over = names.filter(({ bbox, size }) => {
      const { x } = center(bbox);
      return x > box.x && x < box.x + box.width && bbox.y < box.y && box.y - bbox.y - bbox.height < OVER_TABLE * size;
    });
    return over.map(({ bbox }) => bbox).reduce(unionRect, box);
  });
}

/** The rules of a sheet: its frame, and those that part it into cells for its figures. */
function rulesOf({ size: { width, height }, lines }: Drawing): Set<Line> {
  interface Straight { line: Line; way: 'x' | 'y'; at: number; from: number; to: number }
  const rules: Straight[] = [];
  let left: Straight[] = [];
  for (const line of lines) {
    if (line.pts.length !== 4) continue;
    const [x0, y0, x1, y1] = line.pts as [number, number, number, number];
    const [dx, dy] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
    const way = dy < 2 && dx > BETWEEN * width ? 'x' : dx < 2 && dy > BETWEEN * height ? 'y' : null;
    if (!way) continue;
    const [at, from, to] = way === 'x' ? [(y0 + y1) / 2, Math.min(x0, x1), Math.max(x0, x1)] : [(x0 + x1) / 2, Math.min(y0, y1), Math.max(y0, y1)];
    const straight: Straight = { line, way, at, from, to };
    if (way === 'x' ? dx > RULE * width : dy > RULE * height) rules.push(straight);
    else left.push(straight);
  }
  const endsAt = ({ way, at }: Straight, end: number) =>
    rules.some((rule) => rule.way !== way && Math.abs(rule.at - end) < 1.5 && at > rule.from - 1.5 && at < rule.to + 1.5);
  for (let more = true; more; ) {
    const found = left.filter((one) => endsAt(one, one.from) && endsAt(one, one.to));
    left = left.filter((one) => !found.includes(one));
    rules.push(...found);
    more = found.length > 0;
  }
  return new Set(rules.map(({ line }) => line));
}

/** The sheet in squares: what is drawn in each, and what a cut down the sheet or across it would cross there. */
class Squares {
  readonly cell: number;
  readonly columns: number;
  readonly rows: number;
  /** Lines and text; lines alone. Without the titles, the lines under them, and the tables. */
  readonly ink: Uint8Array;
  readonly drawn: Uint8Array;
  /** The rules of the sheet. */
  readonly ruled: Uint8Array;
  /** From the top of each column down, and from the left of each row on: how much a cut crosses up to there. */
  readonly #down: Float32Array;
  readonly #over: Float32Array;
  /** The same for the rules of the sheet: how much of the way down a column, or along a row, one goes. */
  readonly #ruledDown: Float32Array;
  readonly #ruledOver: Float32Array;

  constructor(drawing: Drawing, hidden: readonly Rect[], squares: number) {
    const { size: { width, height }, words, lines } = drawing;
    const cell = (this.cell = Math.max(width, height) / squares);
    const columns = (this.columns = Math.ceil(width / cell) + 1);
    const rows = (this.rows = Math.ceil(height / cell) + 1);
    // A line that runs along with a cut does not cross it.
    const [down, over, drawn] = [new Uint8Array(columns * rows), new Uint8Array(columns * rows), new Uint8Array(columns * rows)];
    const enter = (into: readonly Uint8Array[], x0: number, y0: number, x1: number, y1: number) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (cell * 0.7)));
      for (let n = 0; n <= steps; n++) {
        const [column, row] = [Math.floor((x0 + ((x1 - x0) * n) / steps) / cell), Math.floor((y0 + ((y1 - y0) * n) / steps) / cell)];
        if (column >= 0 && row >= 0 && column < columns && row < rows) for (const squares of into) squares[row * columns + column] = 1;
      }
    };
    const all = [down, over, drawn];
    const [ruledDown, ruledOver] = [new Uint8Array(columns * rows), new Uint8Array(columns * rows)];
    const rules = rulesOf(drawing);
    for (const line of lines) {
      const { pts } = line;
      if (pts.length === 4) {
        const [x0, y0, x1, y1] = pts as [number, number, number, number];
        const [dx, dy] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
        enter(rules.has(line) ? [dx < dy ? ruledDown : ruledOver] : dx < 0.5 ? [over, drawn] : dy < 0.5 ? [down, drawn] : all, x0, y0, x1, y1);
        continue;
      }
      let [x, y] = [pts[0]!, pts[1]!];
      for (const t of [0.25, 0.5, 0.75, 1]) {
        const s = 1 - t;
        const along = (k: 0 | 1) => s * s * s * pts[k]! + 3 * s * s * t * pts[2 + k]! + 3 * s * t * t * pts[4 + k]! + t * t * t * pts[6 + k]!;
        const [nx, ny] = [along(0), along(1)];
        enter(all, x, y, nx, ny);
        [x, y] = [nx, ny];
      }
    }
    for (const { bbox: box } of words) {
      for (let y = box.y + 0.15 * box.height; y <= box.y + 0.9 * box.height; y += cell * 0.7) enter([down, over], box.x, y, box.x + box.width, y);
    }

    this.ruled = ruledDown.map((one, at) => one | ruledOver[at]!);
    this.ink = down.map((one, at) => one | over[at]!);
    this.drawn = drawn;
    const weight = this.#weights();
    for (const box of hidden) {
      const [left, top] = [Math.max(0, Math.floor(box.x / cell)), Math.max(0, Math.floor(box.y / cell))];
      const right = Math.min(columns - 1, Math.floor((box.x + box.width) / cell));
      const foot = Math.min(rows - 1, Math.floor((box.y + box.height) / cell));
      for (let row = top; row <= foot; row++) {
        for (let column = left; column <= right; column++) this.ink[row * columns + column] = this.drawn[row * columns + column] = 0;
      }
    }
    const count = (squares: Uint8Array, weight: Float32Array | null, way: 'down' | 'over') => {
      const sums = new Float32Array(way === 'down' ? columns * (rows + 1) : (columns + 1) * rows);
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const [at, before] = [row * columns + column, way === 'down' ? row * columns + column : row * (columns + 1) + column];
          sums[before + (way === 'down' ? columns : 1)] = sums[before]! + squares[at]! * (weight?.[at] ?? 1);
        }
      }
      return sums;
    };
    [this.#down, this.#over] = [count(down, weight, 'down'), count(over, weight, 'over')];
    [this.#ruledDown, this.#ruledOver] = [count(ruledDown, null, 'down'), count(ruledOver, null, 'over')];
  }

  /** How much each square counts to a cut through it: less where it is of something small that stands alone. */
  #weights(): Float32Array {
    const { ink, columns, rows } = this;
    const weight = new Float32Array(ink.length).fill(1);
    const small = SMALL * Math.max(columns, rows);
    const seen = new Uint8Array(ink.length);
    for (let start = 0; start < ink.length; start++) {
      if (seen[start] || !ink[start]) continue;
      seen[start] = 1;
      const piece = [start];
      let [left, top, right, foot] = [columns, rows, 0, 0];
      for (const at of piece) {
        const column = at % columns;
        const row = (at - column) / columns;
        [left, top, right, foot] = [Math.min(left, column), Math.min(top, row), Math.max(right, column), Math.max(foot, row)];
        for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) {
          for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x++) {
            const next = y * columns + x;
            if (seen[next] || !ink[next]) continue;
            seen[next] = 1;
            piece.push(next);
          }
        }
      }
      if (right - left < small && foot - top < small) for (const at of piece) weight[at] = LITTLE;
    }
    return weight;
  }

  /** As far as these squares go. */
  boxOf(squares: readonly number[]): Rect {
    const { cell, columns } = this;
    let [left, top, right, foot] = [Infinity, Infinity, -1, -1];
    for (const at of squares) {
      const column = at % columns;
      const row = (at - column) / columns;
      [left, top, right, foot] = [Math.min(left, column), Math.min(top, row), Math.max(right, column), Math.max(foot, row)];
    }
    return { x: left * cell, y: top * cell, width: (right - left + 1) * cell, height: (foot - top + 1) * cell };
  }

  /** As far as what is drawn or written within a box goes, without some of it. */
  boxWithin(box: Rect, without: ReadonlySet<number>): Rect {
    const { ink, cell, columns } = this;
    const squares: number[] = [];
    for (let row = Math.round(box.y / cell); row < Math.round((box.y + box.height) / cell); row++) {
      for (let column = Math.round(box.x / cell); column < Math.round((box.x + box.width) / cell); column++) {
        const at = row * columns + column;
        if (ink[at] && !without.has(at)) squares.push(at);
      }
    }
    return this.boxOf(squares);
  }

  /** Which share of what is drawn is between two rows. */
  drawnBetween(from: number, to: number): number {
    const { drawn, columns } = this;
    let [between, all] = [0, 0];
    for (let at = 0; at < drawn.length; at++) {
      all += drawn[at]!;
      if (at >= from * columns && at < to * columns) between += drawn[at]!;
    }
    return between / Math.max(1, all);
  }

  /** What a cut down the sheet at a column crosses between two rows; what one across it at a row does between two columns. */
  crossed(way: 'x' | 'y', at: number, from: number, to: number): number {
    return this.#sum(way, at, from, to, this.#down, this.#over);
  }

  /** Whether a rule of the sheet goes along such a cut. */
  isRuled(way: 'x' | 'y', at: number, from: number, to: number): boolean {
    return this.#sum(way, at, from, to, this.#ruledDown, this.#ruledOver) >= RULED * (to - from);
  }

  #sum(way: 'x' | 'y', at: number, from: number, to: number, down: Float32Array, over: Float32Array): number {
    if (way === 'x') return down[to * this.columns + at]! - down[from * this.columns + at]!;
    return over[at * (this.columns + 1) + to]! - over[at * (this.columns + 1) + from]!;
  }
}

/** In squares; `right` and `foot` are the first ones beyond. */
interface Area {
  left: number;
  top: number;
  right: number;
  foot: number;
}

interface Found {
  box: Rect;
  /** How far off its title it is. */
  gap: number;
  isBit: boolean;
  start: number[];
}

/**
 * What is drawn at a title, over it (`below`: the titles are below) or under
 * it, within a part of the sheet. `isHeading`: it is over all that is in its
 * part.
 */
function figureAt(squares: Squares, part: Area, title: Area, below: boolean, isHeading: boolean): Found | null {
  const { ink, drawn, columns, cell } = squares;
  const last = TOGETHER.at(-1);
  const [top, foot] = below ? [part.top, Math.min(part.foot, title.top)] : [Math.max(part.top, title.foot), part.foot];
  /** The first row from the title on with something drawn in it, right at the title or a little beside it. */
  const nearest = (beside: number): { row: number; left: number; right: number } | null => {
    const [left, right] = [Math.max(part.left, title.left - beside), Math.min(part.right, title.right + beside)];
    for (let n = 0; n < FROM_TITLE; n++) {
      const row = below ? title.top - 1 - n : title.foot + 1 + n;
      if (row < part.top || row >= part.foot) return null;
      for (let column = left; column < right; column++) if (drawn[row * columns + column]) return { row, left, right };
    }
    return null;
  };
  const start = nearest(2) ?? nearest(12) ?? (isHeading ? nearest(columns) : null);
  if (!start || start.row < top || start.row >= foot) return null;
  let all = 0;
  for (let row = top; row < foot; row++) for (let column = part.left; column < part.right; column++) all += drawn[row * columns + column]!;
  // In squares of several, one piece is next to the other if no more than two empty ones are between.
  for (const step of TOGETHER) {
    const [width, height] = [Math.ceil((part.right - part.left) / step), Math.ceil((foot - top) / step)];
    const [has, seen, isIn] = [new Uint8Array(width * height), new Uint8Array(width * height), new Uint8Array(width * height)];
    const lines = new Uint16Array(width * height);
    const within = (row: number, column: number) => Math.floor((row - top) / step) * width + Math.floor((column - part.left) / step);
    for (let row = top; row < foot; row++) {
      for (let column = part.left; column < part.right; column++) {
        if (ink[row * columns + column]) has[within(row, column)] = 1;
        lines[within(row, column)]! += drawn[row * columns + column]!;
      }
    }
    /** All that hangs together with one of these. */
    const pieceOf = (first: readonly number[]): number[] => {
      const piece = first.filter((at, n) => !seen[at] && first.indexOf(at) === n);
      for (const at of piece) seen[at] = 1;
      for (const at of piece) {
        const x = at % width;
        const y = (at - x) / width;
        for (let ny = Math.max(0, y - 3); ny <= Math.min(height - 1, y + 3); ny++) {
          for (let nx = Math.max(0, x - 3); nx <= Math.min(width - 1, x + 3); nx++) {
            const next = ny * width + nx;
            if (seen[next] || !has[next]) continue;
            seen[next] = 1;
            piece.push(next);
          }
        }
      }
      return piece;
    };
    const first: number[] = [];
    for (let column = start.left; column < start.right; column++) if (drawn[start.row * columns + column]) first.push(within(start.row, column));
    /** As far as the pieces go that are in the figure, and how much of it is drawn. */
    const extent = (more: readonly number[]) => {
      for (const at of more) isIn[at] = 1;
      let found = 0;
      const area: Area = { left: columns, top: squares.rows, right: 0, foot: 0 };
      for (let row = top; row < foot; row++) {
        for (let column = part.left; column < part.right; column++) {
          if (!ink[row * columns + column] || !isIn[within(row, column)]) continue;
          found += drawn[row * columns + column]!;
          [area.left, area.right] = [Math.min(area.left, column), Math.max(area.right, column + 1)];
          [area.top, area.foot] = [Math.min(area.top, row), Math.max(area.foot, row + 1)];
        }
      }
      return { found, area };
    };
    const { found, area: nearestPiece } = extent(pieceOf(first));
    const isBit = (nearestPiece.right - nearestPiece.left) * (nearestPiece.foot - nearestPiece.top) < TITLES * (title.right - title.left) * (title.foot - title.top);
    if (found < (isHeading ? MOST_UNDER_HEADING : MOST) * all && (isHeading || isBit) && step !== last) continue;
    // Whether it is the figure of that title is seen by what is nearest to it; all else that is under a heading is of it, too.
    const others: number[][] = [];
    if (isHeading && step === last) {
      for (const at of Array.from(has.keys()).filter((one) => has[one] && !seen[one])) {
        const piece = pieceOf([at]);
        if (piece.reduce((sum, one) => sum + lines[one]!, 0) >= MORE * all) others.push(piece);
      }
    }
    const area = others.length > 0 ? extent(others.flat()).area : nearestPiece;
    const begins: number[] = [];
    for (let column = start.left; column < start.right; column++) if (drawn[start.row * columns + column]) begins.push(start.row * columns + column);
    return {
      box: { x: area.left * cell, y: area.top * cell, width: (area.right - area.left) * cell, height: (area.foot - area.top) * cell },
      gap: Math.max(0, below ? title.top - nearestPiece.foot : nearestPiece.top - title.foot),
      isBit,
      start: begins,
    };
  }
  return null;
}

/** Parts of the sheet, each with its title, and what it cost to cut it like that. */
interface Cut {
  parts: Part[];
  cost: number;
}

/**
 * The sheet cut into parts of one title each, as cheaply as it can be.
 * `whole`: the tables and the lines of notes, where the titles are headings,
 * over all that is in their parts.
 */
function cutUp(squares: Squares, titles: readonly Area[], sheet: Area, below: boolean, whole: readonly Area[] | null = null): Cut {
  const { ink, drawn, columns } = squares;
  /** What stands across the cut to one side of a part, as a table under two figures, is in neither; nor is what comes after it. */
  const endOf = ({ left, right }: Area, title: Area) => {
    const isAcross = (one: Area) => (one.left < left && one.right > left + 1) || (one.left < right - 1 && one.right > right);
    return Math.min(...whole!.filter((one) => one.top >= title.foot && isAcross(one)).map(({ top }) => top));
  };
  const partOf = (part: Area, n: number): Cut => {
    const title = titles[n]!;
    const area = whole ? { ...part, foot: Math.min(part.foot, endOf(part, title)) } : part;
    const found = figureAt(squares, area, title, below, whole !== null);
    return { parts: [{ title: n, figure: found?.box ?? null, area, start: found?.start ?? [] }], cost: !found || found.isBit ? LOST : found.gap / 8 };
  };
  /** The cheapest cut each way that has titles on both sides. */
  const cutsOf = (part: Area, some: readonly number[]) => {
    /** Of the rows from the top of the part down to one, how many have something at a title, or no further beside it than this. */
    const rowsWith = (squares: Uint8Array, title: Area, beside: number) => {
      const [left, right] = [Math.max(part.left, title.left - beside), Math.min(part.right, title.right + beside)];
      const count = new Uint16Array(part.foot - part.top + 1);
      for (let row = part.top; row < part.foot; row++) {
        let any = 0;
        for (let column = left; column < right && !any; column++) any = squares[row * columns + column]!;
        count[row - part.top + 1] = count[row - part.top]! + any;
      }
      return (from: number, to: number) => (to > from ? count[to - part.top]! - count[Math.max(from, part.top) - part.top]! : 0);
    };
    /** For each title: any ink a little beside it; lines right at it, or anywhere beside it. */
    const nearTo = (title: Area) => ({ ink: rowsWith(ink, title, 6), drawn: rowsWith(drawn, title, 2), anywhere: rowsWith(drawn, title, columns) });
    const near = new Map(some.map((n) => [n, nearTo(titles[n]!)]));
    return (['x', 'y'] as const).flatMap((way) => {
      let best: { price: number; first: number[]; at: number; way: 'x' | 'y' } | null = null;
      const [from, to, side0, side1] = way === 'x' ? [part.left, part.right, part.top, part.foot] : [part.top, part.foot, part.left, part.right];
      const crossed = (at: number) => squares.crossed(way, at, side0, side1);
      const spanOf = (n: number) => (way === 'x' ? [titles[n]!.left, titles[n]!.right] : [titles[n]!.top, titles[n]!.foot]) as [number, number];
      for (let at = from + 1; at < to - 1; at++) {
        if (some.some((n) => at > spanOf(n)[0] && at < spanOf(n)[1])) continue;
        const first = some.filter((n) => spanOf(n)[1] <= at);
        if (first.length === 0 || first.length === some.length) continue;
        const rest = some.filter((n) => !first.includes(n));
        // What it crosses, less for a wide strip that is as free.
        const across = crossed(at);
        let free = 0;
        while (free < 9 && at - free - 1 >= from && at + free + 1 < to && crossed(at - free - 1) <= across && crossed(at + free + 1) <= across) free++;
        let price = across / Math.sqrt(side1 - side0) - (0.1 * free) / (1 + across) - (squares.isRuled(way, at, side0, side1) ? ALONG_RULE : 0);
        if (way === 'x') {
          // Titles stand in the middle of their figures: half way between two is the likelier place.
          const middle = (n: number) => (titles[n]!.left + titles[n]!.right) / 2;
          const [left, right] = [Math.max(...first.map(middle)), Math.min(...rest.map(middle))];
          if (right > left) price += Math.abs(at - (left + right) / 2) / (right - left);
        } else {
          // A cut goes between a title and the next figure: what is left between it and the title on its side
          // is that figure's; and no title is cut off from its own.
          const [keeping, losing] = below ? [first, rest] : [rest, first];
          for (const n of keeping) {
            const title = titles[n]!;
            const isLast = !keeping.some((other) => {
              const { top, left, right } = titles[other]!;
              return other !== n && (below ? top > title.top : top < title.top) && left < title.right + 20 && right > title.left - 20;
            });
            if (isLast) price += 0.12 * (below ? near.get(n)!.ink(title.foot, at) : near.get(n)!.ink(at, title.top));
          }
          for (const n of losing) {
            const has = (which: 'drawn' | 'anywhere') => (below ? near.get(n)![which](at, titles[n]!.top) : near.get(n)![which](titles[n]!.foot, at)) > 0;
            // What is under a heading may all be to one side of it.
            if (!has('drawn')) price += whole && has('anywhere') ? CUT_OFF / 2 : CUT_OFF;
          }
        }
        if (!best || price < best.price) best = { price, first, at, way };
      }
      return best ? [best] : [];
    });
  };
  // The cheapest cut of all may go through a figure further on: both ways are tried, down and across, and what counts is what all of it costs.
  const known = new Map<string, Cut>();
  const cut = (part: Area, some: readonly number[]): Cut => {
    if (some.length === 1) return partOf(part, some[0]!);
    // Two titles over one another: no cut goes between them.
    let best: Cut = { parts: [], cost: 1000 };
    for (const { price, first, at, way } of cutsOf(part, some).sort((a, b) => a.price - b.price)) {
      const own = Math.max(0, price);
      if (own >= best.cost) break;
      const sides = [
        [way === 'x' ? { ...part, right: at } : { ...part, foot: at }, first],
        [way === 'x' ? { ...part, left: at } : { ...part, top: at }, some.filter((n) => !first.includes(n))],
      ] as const;
      const [one, other] = sides.map(([area, there]) => {
        const key = Object.values(area).join();
        const done = known.get(key) ?? cut(area, there);
        known.set(key, done);
        return done;
      }) as [Cut, Cut];
      const cost = own + one.cost + other.cost;
      if (cost < best.cost) best = { parts: [...one.parts, ...other.parts], cost };
    }
    return best;
  };
  return cut(sheet, titles.map((_, n) => n));
}

/**
 * What lies in the part of one figure and is of another: a straight cut goes
 * through the labels to the left of a tall section that stand under the small
 * one before it. Such a piece hangs together with nothing at the title of its
 * part, and across the cut with what is at the title of the other; and it is
 * much less than that.
 */
function strays({ ink, ruled, columns, rows }: Squares, parts: readonly Part[]): { from: number; to: number; squares: number[] }[] {
  const partAt = new Int16Array(ink.length).fill(-1);
  parts.forEach(({ area }, n) => {
    for (let row = area.top; row < area.foot; row++) partAt.fill(n, row * columns + area.left, row * columns + area.right);
  });
  const hasRules = ruled.includes(1);
  /** Whether a rule of the sheet goes between two squares. */
  const isParted = (row: number, column: number, y: number, x: number) => {
    const steps = Math.max(Math.abs(x - column), Math.abs(y - row));
    for (let n = 1; n <= steps; n++) {
      if (ruled[Math.round(row + ((y - row) * n) / steps) * columns + Math.round(column + ((x - column) * n) / steps)]) return true;
    }
    return false;
  };
  /** What hangs together with a square, of those that are asked for. */
  const around = (at: number, isAsked: (next: number) => boolean, visit: (next: number) => void) => {
    const column = at % columns;
    const row = (at - column) / columns;
    for (let y = Math.max(0, row - HANGS); y <= Math.min(rows - 1, row + HANGS); y++) {
      for (let x = Math.max(0, column - HANGS); x <= Math.min(columns - 1, column + HANGS); x++) {
        const next = y * columns + x;
        if (ink[next] && isAsked(next) && !(hasRules && isParted(row, column, y, x))) visit(next);
      }
    }
  };
  const pieceAt = new Int32Array(ink.length).fill(-1);
  const pieces: { part: number; squares: number[]; begins: boolean }[] = [];
  for (let first = 0; first < ink.length; first++) {
    const part = partAt[first]!;
    if (!ink[first] || ruled[first] || part < 0 || pieceAt[first]! >= 0) continue;
    pieceAt[first] = pieces.length;
    const squares = [first];
    const isNew = (next: number) => pieceAt[next]! < 0 && partAt[next] === part;
    const take = (next: number) => {
      pieceAt[next] = pieces.length;
      squares.push(next);
    };
    for (const at of squares) around(at, isNew, take);
    pieces.push({ part, squares, begins: false });
  }
  for (const { start } of parts) for (const at of start) if (pieceAt[at]! >= 0) pieces[pieceAt[at]!]!.begins = true;
  const largest = parts.map(() => 0);
  for (const { part, squares, begins } of pieces) if (begins) largest[part] = Math.max(largest[part]!, squares.length);
  return pieces.flatMap(({ part, squares, begins }) => {
    if (begins) return [];
    const links = new Map<number, number>();
    const { left, top, right, foot } = parts[part]!.area;
    const isOther = (next: number) => pieceAt[next]! >= 0 && partAt[next] !== part;
    const link = (next: number) => {
      const other = pieces[pieceAt[next]!]!;
      if (other.begins && squares.length <= LABELS * other.squares.length) links.set(other.part, (links.get(other.part) ?? 0) + 1);
    };
    for (const at of squares) {
      const column = at % columns;
      const row = (at - column) / columns;
      // Only what lies near the edge of its part reaches over it.
      if (column - HANGS < left || column + HANGS >= right || row - HANGS < top || row + HANGS >= foot) around(at, isOther, link);
    }
    const [[to, many] = [part, 0]] = links;
    return links.size === 1 && (squares.length <= LABELS * largest[part]! || many > LINKS) ? [{ from: part, to, squares }] : [];
  });
}

/**
 * The titles of several figures, each with the titles of those: one that
 * stands right under two or more side by side, or right over them, within the
 * line that is drawn under it (3 TYP HSS BEAM TO POST under A SECTION and
 * B PLAN SECTION).
 */
function headsOf(titles: readonly Title[]): Map<Title, Title[]> {
  const heads = new Map<Title, Title[]>();
  for (const title of titles) {
    const { size, bbox: own } = title.word;
    const { x, width } = [...title.boxes, ...(title.frame ? [title.frame] : [])].reduce(unionRect);
    const at = titles.filter(({ word: { bbox } }) => {
      const { x: middle } = center(bbox);
      return bbox !== own && middle > x && middle < x + width && gapBetween({ ...bbox, x: 0, width: 1 }, { ...own, x: 0, width: 1 }) < AT_TITLES * size;
    });
    const [over, under] = [-1, 1].map((way) => at.filter(({ word: { bbox } }) => way * (center(bbox).y - center(own).y) > 0.8 * size));
    const isRow = (some: readonly Title[]) =>
      some.length > 1 && some.every(({ word: { bbox } }) => Math.abs(center(bbox).y - center(some[0]!.word.bbox).y) < 0.5 * size);
    const its = [over!, under!].find(isRow);
    if (its) heads.set(title, its);
  }
  for (const [title, its] of heads) if (its.some((one) => heads.has(one))) heads.delete(title);
  return heads;
}

/**
 * The figures of a sheet that has titles for several, beside its title block.
 * `areNumbered`: the titles are such by their numbers; then they may be those
 * of tables, too, and all stand over what they are of, or all under it. `end`:
 * how far down the sheet they are the titles of anything.
 */
export function figuresOf(drawing: Drawing, all: readonly Title[], block: Rect | null, squares: number, areNumbered = false, end = Infinity): Figure[] {
  const heads = areNumbered ? new Map<Title, Title[]>() : headsOf(all);
  const titles = all.filter((title) => !heads.has(title));
  if (titles.length < 2) return [];
  // Tables and the lines of notes are of no figure; numbered titles may be theirs.
  const tables = areNumbered ? drawing.tables.filter(saysSomething).map(({ box }) => box) : namedTables(drawing);
  const apart = [...tables, ...drawing.words.map(({ bbox }) => bbox).filter(({ width }) => width > LINE * drawing.size.width)];
  const hidden = [
    ...all.flatMap(({ word, boxes, frame }) => [grown(word.bbox, 0.3 * word.size), ...[...boxes.slice(1), ...(frame ? [frame] : [])].map((box) => grown(box, 1))]),
    ...(areNumbered ? [] : apart.map((box) => grown(box, 1))),
  ];
  const sheet = new Squares(drawing, hidden, squares);
  const { cell } = sheet;
  const boxes = titles.map((title) => title.boxes.reduce(unionRect));
  const areaOf = ({ x, y, width, height }: Rect): Area => ({
    left: Math.floor(x / cell),
    top: Math.floor(y / cell),
    right: Math.ceil((x + width) / cell),
    foot: Math.ceil((y + height) / cell),
  });
  const areas = boxes.map(areaOf);
  const whole: Area = { left: 0, top: 0, right: sheet.columns, foot: sheet.rows };
  if (block && block.height > block.width) whole.right = Math.floor(block.x / cell);
  else if (block) whole.foot = Math.floor(block.y / cell);
  whole.foot = Math.min(whole.foot, Math.floor(end / cell));
  if (areas.some((area) => area.right > whole.right || area.foot > whole.foot)) return [];
  const pieces = areNumbered ? apart.map(areaOf) : null;
  let ways = [true, false].map((below) => ({ below, ...cutUp(sheet, areas, whole, below, below ? null : pieces) })).sort((a, b) => a.cost - b.cost);
  if (areNumbered) {
    const over = sheet.drawnBetween(0, Math.min(...areas.map(({ top }) => top)));
    const under = sheet.drawnBetween(Math.max(...areas.map(({ foot }) => foot)), whole.foot);
    if (over > LITTLE_BESIDE !== under > LITTLE_BESIDE) ways = ways.filter(({ below }) => below === over > LITTLE_BESIDE);
  }
  const [better, other] = ways as [(typeof ways)[number], ((typeof ways)[number])?];
  const found = better.parts.filter((part) => part.figure);
  if (found.length < 2 || found.length < NAMED * titles.length) return [];
  if (better.cost >= (areNumbered ? PER_NUMBER : PER_TITLE) * titles.length || (other && better.cost > BETTER * other.cost)) return [];
  const over = found.map((): Rect[] => []);
  const lost = strays(sheet, found);
  for (const { to, squares: some } of lost) over[to]!.push(sheet.boxOf(some));
  const gone = new Set(lost.flatMap(({ squares: some }) => some));
  const figures = new Map(
    found.map(({ title, figure }, n): [Title, Figure] => [
      titles[title]!,
      { name: titles[title]!.name, box: lost.some(({ from }) => from === n) ? sheet.boxWithin(figure!, gone) : figure!, over: over[n]!, title: boxes[title]! },
    ]),
  );
  for (const [title, its] of heads) {
    const parts = its.flatMap((one) => figures.get(one) ?? []);
    if (parts.length > 0) figures.set(title, { name: title.name, box: parts.map(extentOf).reduce(unionRect), over: [], title: title.boxes.reduce(unionRect) });
  }
  return [...figures.values()];
}
