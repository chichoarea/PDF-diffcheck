import type { Interval } from '../planar';
import type { Point, Rect, Size } from '../geometry';
import { CIRCLED } from '../normalize';
import type { WhereParams } from '../params';
import { middleOf, ringAround, type Drawing, type Line, type Word } from './drawing';

// The axes of a plan (通り芯, 轴线, grid lines) and the fields of the frame
// of a sheet: both are names in a row, one after the other, by which people
// tell one another where something is.

/** Which of the names of axes a text is: X3, the third of its family. */
export interface AxisName {
  family: string;
  n: number;
  /** What is after it: the 7 of B.7, the stroke of X3'. */
  rest: string;
}

const IROHA = 'いろはにほへとちりぬるをわかよたれそつねならむうゐのおくやまけふこえてあさきゆめみしゑひもせす';
const IROHA_KATAKANA = 'イロハニホヘトチリヌルヲワカヨタレソツネナラム';
const KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五'];
const letterOf = (letter: string) => letter.charCodeAt(0) - 64;

/** The name of an axis as it is written beside it: X3, Y12a, 7, 7', B, AA, B.7, い, 一, 2-B; null for any other text. */
export function axisName(text: string): AxisName | null {
  const name = text.replace(/\s*(?:通り芯|通り|通|軸|轴)$/u, '');
  let match = /^([A-Za-z]{1,2})[-_]?(\d{1,3})([a-z]|['’′]+|\.\d)?$/u.exec(name);
  if (match) return { family: `${match[1]!.toUpperCase()}#`, n: Number(match[2]), rest: match[3] ?? '' };
  match = /^(\d{1,2})([A-Za-z]|['’′]+|\.\d)?$/u.exec(name);
  if (match) return { family: '#', n: Number(match[1]), rest: match[2] ?? '' };
  match = /^([A-Z])([A-Z])?(['’′]+|\.\d+)?$/u.exec(name);
  if (match) return { family: 'A', n: match[2] ? 26 + letterOf(match[2]) : letterOf(match[1]!), rest: match[3] ?? '' };
  // The axes of one part of a large building: its number, then theirs.
  match = /^(\d{1,2})-(?:(\d{1,2})|([A-Z]))$/u.exec(name);
  if (match) return { family: `${match[1]}-${match[2] ? '#' : 'A'}`, n: match[2] ? Number(match[2]) : letterOf(match[3]!), rest: '' };
  if (name.length === 1 && IROHA.includes(name)) return { family: 'い', n: IROHA.indexOf(name), rest: '' };
  if (name.length === 1 && IROHA_KATAKANA.includes(name)) return { family: 'イ', n: IROHA_KATAKANA.indexOf(name), rest: '' };
  if (name.length === 1 && CIRCLED.includes(name)) return { family: '#', n: CIRCLED.indexOf(name), rest: '' };
  if (KANJI.includes(name)) return { family: '一', n: KANJI.indexOf(name), rest: '' };
  return null;
}

const inTurn = (a: AxisName, b: AxisName) => a.n - b.n || (a.rest < b.rest ? -1 : a.rest > b.rest ? 1 : 0);

/** A name in its row. */
export interface Mark {
  name: string;
  /** Where its middle is along the row. */
  at: number;
  ringed: boolean;
  /** From where to where the line goes that it stands at the end of, across the row. */
  line: Interval | null;
}

/** Names of one family in a row, one after the other: side by side ('x') or one under the other ('y'). */
export interface Row {
  way: 'x' | 'y';
  family: string;
  /** From left to right, or from the top down, whichever way they count. */
  marks: readonly Mark[];
  /** They count the other way: Y4 is over Y0. */
  backwards: boolean;
  /** Where the row is across its way. */
  cross: number;
  /** How large the names are. */
  size: number;
  /** From one to the next, as most of them are apart. */
  pitch: number;
}

/** One after the other; or so many, with one left out now and then (X7 is not on this side). */
const MANY = 4;
const LEFT_OUT = 0.2;
/** Names closer together than this (in units of their size) are a list. */
const APART = 3;

/** The names on a sheet that stand in rows, but for those in its title block. */
export function rowsOf({ words }: Pick<Drawing, 'words'>, around: (box: Rect) => Line[], isAside: (box: Rect) => boolean = () => false): Row[] {
  interface Found { word: Word; name: AxisName; x: number; y: number }
  const families = new Map<string, Found[]>();
  for (const word of words) {
    const name = word.text.length <= 8 ? axisName(word.text) : null;
    if (!name || isAside(word.bbox)) continue;
    const found = { word, name, x: word.bbox.x + word.bbox.width / 2, y: word.bbox.y + word.bbox.height / 2 };
    const list = families.get(name.family);
    if (list) list.push(found);
    else families.set(name.family, [found]);
  }
  const rows: Row[] = [];
  for (const way of ['x', 'y'] as const) {
    const [at, cross] = way === 'x' ? (['x', 'y'] as const) : (['y', 'x'] as const);
    for (const [family, all] of families) {
      // Those that stand on one line, of one size.
      const lines: Found[][] = [];
      for (const one of [...all].sort((a, b) => a[cross] - b[cross] || a[at] - b[at])) {
        const { size } = one.word;
        const line = lines.findLast((some) => Math.abs(some.at(-1)![cross] - one[cross]) < 0.5 * size && Math.abs(some[0]!.word.size - size) < 0.1 * size);
        if (line) line.push(one);
        else lines.push([one]);
      }
      for (const line of lines) {
        const isAgain = (one: (typeof line)[number], other: (typeof line)[number]) =>
          other.word.text === one.word.text && Math.abs(other[at] - one[at]) < 0.5 * one.word.size;
        const there = line.filter((one, n) => !line.slice(0, n).some((other) => isAgain(one, other)));
        for (const run of runsInTurn(there.sort((a, b) => a[at] - b[at]))) {
          const { size } = run[0]!.word;
          const pitch = middleOf(run.slice(1).map((one, n) => one[at] - run[n]![at]));
          if (pitch < APART * size) continue;
          rows.push({
            way,
            family,
            marks: run.map((one) => ({ name: one.word.text, at: one[at], ...standsAt(one, one.word.size, way, around) })),
            backwards: inTurn(run[0]!.name, run[1]!.name) > 0,
            cross: middleOf(run.map((one) => one[cross])),
            size,
            pitch,
          });
        }
      }
    }
  }
  return rows;
}

/** Names in a line, cut where they do not go on counting one way; those that count one after the other. */
function runsInTurn<T extends { name: AxisName }>(line: readonly T[]): T[][] {
  const runs: T[][] = [];
  for (let from = 0, to = 1; from < line.length; from = Math.max(to, from + 1), to = from + 1) {
    const way = to < line.length ? Math.sign(inTurn(line[to]!.name, line[from]!.name)) : 0;
    if (way === 0) continue;
    while (to < line.length && Math.sign(inTurn(line[to]!.name, line[to - 1]!.name)) === way) to++;
    const run = line.slice(from, to);
    const steps = run.slice(1).map(({ name }, n) => Math.abs(name.n - run[n]!.name.n));
    const missing = steps.filter((step) => step > 1).length;
    if (missing === 0 || (run.length >= MANY && missing <= LEFT_OUT * steps.length && steps.every((step) => step <= 3))) runs.push(run);
  }
  return runs;
}

/** What a name of an axis stands in and at: a circle, and the line that goes on from it. */
function standsAt({ x, y }: Point, size: number, way: 'x' | 'y', around: (box: Rect) => Line[]): Pick<Mark, 'ringed' | 'line'> {
  const reach = 4 * size;
  const near = around({ x: x - reach, y: y - reach, width: 2 * reach, height: 2 * reach });
  let line: Interval | null = null;
  for (const { pts } of near) {
    if (pts.length !== 4) continue;
    const [x0, y0, x1, y1] = pts as [number, number, number, number];
    const [from, to, aside, off] = way === 'x' ? [y0, y1, Math.abs(x1 - x0), (x0 + x1) / 2 - x] : [x0, x1, Math.abs(y1 - y0), (y0 + y1) / 2 - y];
    const length = Math.abs(to - from);
    if (length <= 3 * size || aside > 0.02 * length || Math.abs(off) > 0.4 * size) continue;
    if (!line || length > line[1] - line[0]) line = [Math.min(from, to), Math.max(from, to)];
  }
  return { ringed: ringAround({ x, y }, near, [0.6 * size, reach]) !== null, line };
}

const ends = ({ marks }: Row): Interval => [marks[0]!.at, marks.at(-1)!.at];
const shareOf = ({ marks }: Row, has: (mark: Mark) => unknown) => marks.filter(has).length / marks.length;

/** The fields a sheet is divided into along its frame, as a map is: C4. */
export interface Fields {
  across: Row;
  down: Row;
  /** All the rows of them: mostly on both sides of the sheet. */
  rows: readonly Row[];
}

/**
 * Letters one way and numbers the other, close along the edges of the sheet
 * from one end of it to the other, all as far apart: each stands in the
 * middle of its field. On two sides facing each other, or so many that they
 * are nothing else.
 */
export function fieldsOf(rows: readonly Row[], { width, height }: Size): Fields | null {
  const along = rows.filter((row) => {
    if (row.family !== '#' && row.family !== 'A') return false;
    const [length, depth] = row.way === 'x' ? [width, height] : [height, width];
    const [first, last] = ends(row);
    const even = row.marks.slice(1).every((mark, n) => Math.abs(mark.at - row.marks[n]!.at - row.pitch) < 0.06 * row.pitch);
    const atEdge = Math.min(row.cross, depth - row.cross) < 0.09 * depth;
    return even && atEdge && row.pitch > 5 * row.size && first - row.pitch / 2 < 0.12 * length && last + row.pitch / 2 > 0.88 * length;
  });
  const twins = (row: Row) =>
    along.filter(
      ({ way, family, marks }) =>
        way === row.way && family === row.family && marks.length === row.marks.length && Math.abs(marks[0]!.at - row.marks[0]!.at) < row.size,
    );
  for (const across of along) {
    if (across.way !== 'x') continue;
    for (const down of along) {
      if (down.way !== 'y' || down.family === across.family) continue;
      const all = [...twins(across), ...twins(down)];
      if (all.length >= 3 || across.marks.length + down.marks.length >= 8) return { across, down, rows: all };
    }
  }
  return null;
}

/** The axes of one plan, across it and down it; or of an elevation or a section, only one of the two. */
export interface Axes {
  across: Row | null;
  down: Row | null;
  /** As far as they go. */
  box: Rect;
}

/** So many of the names in a row have a circle, or stand at the end of a line. */
const STANDING = 0.6;

/**
 * Whether a row can be one of axes: its names stand in circles or at the ends
 * of lines. Two or three numbers in circles are as well the parts of an area
 * that is reckoned up, one over the other: these need the lines too.
 */
function stands(row: Row): boolean {
  const lined = shareOf(row, (mark) => mark.line);
  if (row.marks.length === 2) return lined === 1 && shareOf(row, (mark) => mark.ringed) === 1;
  return shareOf(row, (mark) => mark.ringed || mark.line) >= STANDING && (row.marks.length > 3 || lined >= STANDING);
}

/** Whether two of these boxes are no two plans beside one another. */
function clash(a: Rect, b: Rect): boolean {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 && width * height > 0.15 * Math.min(a.width * a.height, b.width * b.height);
}

/**
 * The axes on a sheet, one for each plan that has them. Two rows of names are
 * those of one plan where each stands at a side of what the other goes over;
 * the rows with the most names first. A row by itself is one of axes where
 * they are long lines and go over a good part of the sheet, or of the figure
 * it is at (`figureAt`: where it is).
 */
export function axesOf(rows: readonly Row[], { width, height }: Size, fields: Fields | null, figureAt: (at: Point) => Rect | null): Axes[] {
  const free = rows.filter((row) => !fields?.rows.includes(row));
  const standing = free.filter(stands);
  const pairs: (Axes & { across: Row; down: Row; score: number })[] = [];
  for (const across of standing) {
    if (across.way !== 'x') continue;
    const [left, right] = ends(across);
    for (const down of standing) {
      if (down.way !== 'y' || down.family === across.family || Math.abs(down.size - across.size) > 0.06 * across.size) continue;
      const [top, foot] = ends(down);
      const isBeside = (at: number, from: number, to: number, pitch: number) => {
        const [out, into] = [Math.max(1.6 * pitch + 8 * across.size, 0.35 * (to - from)), 0.1 * (to - from)];
        return (at <= from + into && at >= from - out) || (at >= to - into && at <= to + out);
      };
      if (!isBeside(down.cross, left, right, across.pitch) || !isBeside(across.cross, top, foot, down.pitch)) continue;
      const off = Math.min(Math.abs(down.cross - left), Math.abs(down.cross - right)) + Math.min(Math.abs(across.cross - top), Math.abs(across.cross - foot));
      pairs.push({ across, down, box: { x: left, y: top, width: right - left, height: foot - top }, score: across.marks.length + down.marks.length - 0.002 * off });
    }
  }
  const found: Axes[] = [];
  const used = new Set<Row>();
  for (const { score: _, ...axes } of pairs.sort((a, b) => b.score - a.score)) {
    if (used.has(axes.across) || used.has(axes.down) || found.some(({ box }) => clash(box, axes.box))) continue;
    used.add(axes.across).add(axes.down);
    found.push(axes);
  }
  // The same names once more on the other side of a plan are no axes of their own.
  const isOf = ({ across, down, box }: Axes, row: Row, { x, y }: Point) => {
    if (across && down) {
      const by = 1.6 * Math.max(across.pitch, down.pitch) + 8 * across.size;
      return x > box.x - by && x < box.x + box.width + by && y > box.y - by && y < box.y + box.height + by;
    }
    const other = (across ?? down)!;
    const isLevelAt = (n: number) => Math.abs(other.marks.at(n)!.at - row.marks.at(n)!.at) < row.size;
    return other.way === row.way && other.family === row.family && isLevelAt(0) && isLevelAt(-1);
  };
  for (const row of [...free].sort((a, b) => b.marks.length - a.marks.length)) {
    const long = shareOf(row, ({ line }) => line && line[1] - line[0] > 0.4 * row.pitch);
    if (used.has(row) || long < 0.7 || (row.marks.length < 3 && shareOf(row, (mark) => mark.ringed) < 1)) continue;
    const [first, last] = ends(row);
    const middle = row.way === 'x' ? { x: (first + last) / 2, y: row.cross } : { x: row.cross, y: (first + last) / 2 };
    if (found.some((axes) => isOf(axes, row, middle))) continue;
    const figure = figureAt(middle);
    const whole = figure ? 0.4 * (row.way === 'x' ? figure.width : figure.height) : 0.25 * (row.way === 'x' ? width : height);
    if (last - first < whole) continue;
    const lines = row.marks.flatMap(({ line }) => (line ? [line] : []));
    const [from, to] = figure
      ? row.way === 'x' ? [figure.y, figure.y + figure.height] : [figure.x, figure.x + figure.width]
      : [middleOf(lines.map((line) => line[0])), middleOf(lines.map((line) => line[1]))];
    const box = row.way === 'x' ? { x: first, y: from, width: last - first, height: to - from } : { x: from, y: first, width: to - from, height: last - first };
    if (found.some((axes) => clash(axes.box, box))) continue;
    used.add(row);
    found.push({ across: row.way === 'x' ? row : null, down: row.way === 'y' ? row : null, box });
  }
  return found;
}

/** What is wider than this share of the distance between two axes is told by where it begins and ends. */
const WIDE = 0.6;
/** So far into a field of the frame, by its size, something only goes over its edge. */
const OVER = 0.15;
/** What is so far within the axes at least is told by them, though the rest of it is outside: a line from the plan to a note beside it. */
const WITHIN = 0.25;

/** Which axes something is told by, or which fields of the frame. */
export interface Stretch {
  /**
   * One name: it is on that axis. Two: it is between these, or goes from the
   * one to the other, in the order they count; an empty one stands for what is
   * beyond the last axis on that side.
   */
  names: string[];
  /** From where to where these bays go; of an axis, the bays on either side of it. */
  span: Interval;
}

/**
 * Which axis something is on, or which two it is between, or from which to
 * which it goes; or beyond which it is, on its outer side. `beside`: how far
 * off a text may stand that is written beside what is on the axis.
 */
export function along({ marks, backwards }: Row, from: number, to: number, params: WhereParams, beside = 0): Stretch {
  const last = marks.length - 1;
  const bay = (n: number) => marks[n + 1]!.at - marks[n]!.at;
  /**
   * The two marks a place is between, -1 for none before it, one more than the
   * last for none after it; the same one twice where it is on it: no further
   * off than `share` of the way to the next, or than `least`.
   */
  const between = (at: number, share: number, least = 0): Interval => {
    const found = marks.findIndex((mark) => mark.at > at);
    const next = found < 0 ? last + 1 : found;
    const on = Math.max(share * bay(Math.min(last - 1, Math.max(0, next - 1))), least);
    const near = [next - 1, next].find((n) => marks[n] && Math.abs(marks[n]!.at - at) <= on);
    return near === undefined ? [next - 1, next] : [near, near];
  };
  // As much of it as is not beyond the axes.
  const [least, most] = [marks[0]!.at - params.overAxis * bay(0), marks[last]!.at + params.overAxis * bay(last - 1)];
  const [start, end] = [Math.max(from, least), Math.min(to, most)];
  let at: Interval;
  if (end < start || (end - start < WITHIN * (to - from) && !(start === least && end === most))) {
    at = (from + to) / 2 < marks[0]!.at ? [-1, 0] : [last, last + 1];
  } else {
    at = between((start + end) / 2, params.onAxis, Math.max((end - start) / 4, Math.min(beside, params.overAxis * bay(0))));
    if (end - start > WIDE * bay(Math.min(last - 1, Math.max(0, at[0])))) {
      // Its very ends often go a little over what it reaches.
      const over = 0.1 * (end - start);
      at = [Math.max(0, between(start + over, params.overAxis)[0]), Math.min(last, between(end - over, params.overAxis)[1])];
    }
  }
  const nameOf = (n: number) => marks[n]?.name ?? '';
  const edge = (n: number) => marks[n]?.at ?? (n < 0 ? -Infinity : Infinity);
  const [one, other] = at;
  if (one === other) return { names: [nameOf(one)], span: [edge(one - 1), edge(one + 1)] };
  return { names: backwards ? [nameOf(other), nameOf(one)] : [nameOf(one), nameOf(other)], span: [edge(one), edge(other)] };
}

/** Which field of the frame a place is in, or from which to which something goes, C4, C4–D6; and as far as these go. */
export function fieldOf({ across, down }: Fields, { x, y, width, height }: Rect): { names: string[]; box: Rect } {
  const markAt = (row: Row, at: number) => row.marks.reduce((best, mark) => (Math.abs(mark.at - at) < Math.abs(best.at - at) ? mark : best));
  const field = (px: number, py: number) => {
    const [column, line] = [markAt(across, px), markAt(down, py)];
    return { name: across.family === 'A' ? column.name + line.name : line.name + column.name, x: column.at, y: line.at };
  };
  const isIn = Math.max(width / across.pitch, height / down.pitch) <= WIDE;
  // Not a field it only goes a little into.
  const [inX, inY] = isIn ? [width / 2, height / 2] : [Math.min(OVER * across.pitch, width / 2), Math.min(OVER * down.pitch, height / 2)];
  const [first, end] = [field(x + inX, y + inY), field(x + width - inX, y + height - inY)];
  return {
    names: first.name === end.name ? [first.name] : [first.name, end.name],
    box: { x: first.x - across.pitch / 2, y: first.y - down.pitch / 2, width: end.x - first.x + across.pitch, height: end.y - first.y + down.pitch },
  };
}
