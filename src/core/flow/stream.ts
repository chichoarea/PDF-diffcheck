import { unionRect, type Rect } from '../geometry';
import { CIRCLED } from '../normalize';
import type { FlowParams } from '../params';
import { ordinal } from './numbers';
import { isCjk, lieOf, partOf, widthOf, type FlowRun, type Lie, type Span } from './runs';

// The body of a document as one text, from its first page to its last.
//
// The text itself must not depend on where the lines happen to break: the
// same words set to another width have to come out the same. So a line break
// is a space (or nothing, in Japanese and Chinese, or where a word was
// hyphenated), and nothing else about the layout gets into the text. What the
// layout does say (here a paragraph ends, here the next cell of a table
// begins) is kept beside the text, as `breaks`.

export interface Stream {
  text: string;
  /** The runs the text was made of, in order. */
  runs: FlowRun[];
  /** Where each run's text starts in `text`. */
  starts: number[];
  /** How much of each run's text is in `text` (a hyphen at a line's end may be gone). */
  lengths: number[];
  /** Offsets in `text` at which something new begins: a paragraph, a heading, a cell. */
  breaks: number[];
  /** Offsets in `text` at which a hyphen at the end of a line was taken out. */
  joins: number[];
  /**
   * Offsets in `text` at which a line begins, but the first: where the text
   * went on to the next line, column, cell or page.
   */
  lineStarts: number[];
}

const HYPHENATED = /\p{L}[-\u2010]$/u;
const CONTINUES = /^\p{Ll}/u;

/**
 * Whether a line break went through a number, a size or a unit: 「L-30×」 /
 * 「15×2.0」, 「D13」 / 「@200」, 「3.5kN/」 / 「m2」, "2019-" / "2020". What touches
 * the sign on its own line touches it on the next one too.
 */
const goesOn = (line: string, next: string): boolean =>
  (/[\p{Nd}\p{L})\]°%][×✕/]$/u.test(line) && /^[\p{Nd}\p{L}(]/u.test(next)) ||
  (/[\p{Nd}\p{L})\]°%]$/u.test(line) && /^[×✕/][\p{Nd}\p{L}(]/u.test(next)) ||
  (/[\p{Nd}\p{L}°%][±@~〜～]$/u.test(line) && /^\p{Nd}/u.test(next)) ||
  (/\p{Nd}$/u.test(line) && /^(?:[@~〜～*]\p{Nd}|[%‰°])/u.test(next)) ||
  (/\p{Nd}[-\u2010–*]$/u.test(line) && /^\p{Nd}/u.test(next)) ||
  (/\p{Nd}[-\u2010]$/u.test(line) && CONTINUES.test(next));

/**
 * What comes after a number in a circle that numbers no item. The text speaks
 * of an item, or of several (「①のみ」, 「①～③」, 「①和②」); or the number is that
 * of a layer of the ground, or of a line of the plan: 「⑦层」, 「③轴」, 「①通り」.
 */
const NO_ITEM = `[のはをがとにでも和与或及又、。,・~〜～–—\\-${CIRCLED}]|以外|から|より|または|および|号|层(?!高)|轴(?![力压])|通り(?!抜)`;
/**
 * What a list item or a heading begins with: "(1)", "(ア)", "a)", "1.", 「①」,
 * a bullet, 「第3条」, 「2節」. A line that starts like this starts something new.
 */
export const LABEL = new RegExp(
  '^(?:' +
    [
      String.raw`[([][0-9a-zA-Z\u30a2-\u30f3\u4e00-\u5341]{1,3}[)\]]`,
      String.raw`[0-9a-zA-Z\u30a2-\u30f3]{1,2}\)`,
      String.raw`\d{1,3}\.(?!\d)`,
      `[${CIRCLED}](?!${NO_ITEM})`,
      '[・•●○◦■□◆▪※]',
      '第?[0-9一二三四五六七八九十百]+[章節条項编款]',
    ].join('|') +
    ')',
  'u',
);

/** …and the number in it. */
const NUMBER = new RegExp(String.raw`[0-9a-zA-Z\u30a2-\u30f3]+|[${CIRCLED}]`, 'u');

/** A line that ends with one of these may be the end of something; one that ends in a word goes on with the next. */
const ENDED = /[\p{P}\p{S}]$/u;

/**
 * Whether a line begins an item of a list. The number in 「…notice of sixty」
 * / 「(60) days…」 begins none: the line before it is full and stops in the
 * middle of a sentence, and there is no (59) before. Asked where nothing
 * about the lines themselves says that something new begins.
 */
function beginsItem(line: string, before: string, said: (label: string) => boolean): boolean {
  const label = LABEL.exec(line)?.[0];
  if (label === undefined) return false;
  if (ENDED.test(before)) return true;
  const number = NUMBER.exec(label)?.[0] ?? '';
  const place = ordinal(number);
  if (!place || (place.kind !== '1' && place.kind !== '①') || place.levels[0]! <= 1) return true;
  const last = place.levels[0]! - 1;
  return said(label.replace(number, place.kind === '①' ? CIRCLED[last]! : String(last)));
}

/** The first word of a run, as far as it can be told without a dictionary. */
function firstWord(text: string): string {
  const first = [...text][0] ?? '';
  if (isCjk(first) || CIRCLED.includes(first)) return first;
  const space = text.indexOf(' ');
  return space < 0 ? text : text.slice(0, space);
}

interface Line {
  turn: number;
  start: number;
  end: number;
  /** Of its first run. */
  across: number;
  size: number;
  /** How far the lines around this one reach. */
  reach: number;
}

/**
 * The lines of a page: runs that follow one another along a line. Returns
 * for each run the number of its line, and the lines.
 */
function linesOf(page: readonly FlowRun[], lies: readonly (Lie | null)[], params: FlowParams['stream']) {
  const lineOf = new Int32Array(page.length).fill(-1);
  const lines: Line[] = [];
  let before = -1;
  page.forEach((run, r) => {
    const lie = lies[r];
    if (!lie) return;
    let same = false;
    if (before >= 0) {
      const last = lies[before]!;
      const size = Math.max(page[before]!.size, run.size);
      const gap = lie.start - last.end;
      // On the base line of the run before; or a raised or lowered figure
      // right after it (the 3 of m³), or what follows such a figure.
      const level = Math.abs(lie.across - last.across) <= params.lineTolerance * size;
      const overlap = Math.min(lie.across, last.across) - Math.max(lie.across - lie.thick, last.across - last.thick);
      const inline =
        run.size !== page[before]!.size &&
        overlap > 0.3 * Math.min(lie.thick, last.thick) &&
        gap <= params.inlineGap * size;
      same = lie.turn === last.turn && gap >= -0.5 * size && (level || inline);
    }
    if (same) {
      const line = lines.at(-1)!;
      line.end = Math.max(line.end, lie.end);
    } else {
      lines.push({ turn: lie.turn, start: lie.start, end: lie.end, across: lie.across, size: run.size, reach: lie.end });
    }
    lineOf[r] = lines.length - 1;
    before = r;
  });
  // How far a line could have gone: as far as the lines of its block, those
  // that follow one another down the page around it and stand above or below
  // it. Lines elsewhere (a wide title further up, the next column, another
  // cell of a table) say nothing about it.
  const follows = (upper: Line, lower: Line) => {
    const step = lower.across - upper.across;
    const size = Math.max(upper.size, lower.size);
    return upper.turn === lower.turn && step > 0 && step <= params.blockGap * size;
  };
  lines.forEach((line, n) => {
    const take = (other: Line) => {
      const shared = Math.min(line.end, other.end) - Math.max(line.start, other.start);
      if (shared >= 0.5 * Math.min(line.end - line.start, other.end - other.start)) {
        line.reach = Math.max(line.reach, other.end);
      }
    };
    for (let m = n - 1; m >= Math.max(0, n - params.reachLines) && follows(lines[m]!, lines[m + 1]!); m--) take(lines[m]!);
    for (let m = n + 1; m <= Math.min(lines.length - 1, n + params.reachLines) && follows(lines[m - 1]!, lines[m]!); m++) take(lines[m]!);
  });
  return { lineOf, lines };
}

/** `separate`: each of `pages` is a text of its own, not the next page of one (the notes of a sheet). */
export function buildStream(
  pages: readonly (readonly FlowRun[])[],
  params: FlowParams['stream'],
  separate = false,
): Stream {
  const parts: string[] = [];
  let length = 0;
  const stream: Stream = { text: '', runs: [], starts: [], lengths: [], breaks: [], joins: [], lineStarts: [] };

  /** The run before: where it lies, and the line it is on. */
  let before: { run: FlowRun; lie: Lie; line: Line } | null = null;
  let spaced = false;
  /** Where the last cell of the line so far begins, if a wide gap parted the line into cells. */
  let cell: number | null = null;

  for (const page of pages) {
    /** The first line of the page is still to come. */
    let first = true;
    const lies = page.map((run) => (run.text === '' ? null : lieOf(run)));
    const { lineOf, lines } = linesOf(page, lies, params);

    page.forEach((run, r) => {
      const lie = lies[r];
      if (!lie) {
        spaced = true;
        return;
      }
      const line = lines[lineOf[r]!]!;
      if (before) {
        const last = before.run;
        const size = Math.max(last.size, run.size);
        let space: boolean;
        let hard: boolean;
        if (line === before.line) {
          const gap = lie.start - before.lie.end;
          space = spaced || last.spaceAfter || run.spaceBefore || gap > params.spaceGap * size;
          hard = gap > params.cellGap * size;
          if (hard) cell = lie.start;
        } else {
          // What touches there, though each sign and figure may be a run of its own.
          const line = parts.slice(-3).join('');
          let next = run.text;
          for (let n = r + 1; n < page.length && next.length < 2 && lineOf[n] === lineOf[r]; n++) {
            const apart = lies[n]!.start - lies[n - 1]!.end > params.spaceGap * Math.max(page[n]!.size, page[n - 1]!.size);
            if (apart || page[n]!.spaceBefore || page[n - 1]!.spaceAfter) break;
            next += page[n]!.text;
          }
          space = last.spaceAfter || run.spaceBefore || !goesOn(line, next);
          if (HYPHENATED.test(line)) {
            space = false;
            if (CONTINUES.test(run.text)) {
              // "exam-" / "ple": one word. The hyphen goes; where it was is kept.
              parts[parts.length - 1] = parts[parts.length - 1]!.slice(0, -1);
              stream.lengths[stream.lengths.length - 1]!--;
              length--;
              stream.joins.push(length);
            }
          }
          const onPage = last.page === run.page && lie.turn === before.lie.turn;
          const step = lie.across - before.lie.across;
          const sizes = Math.abs(run.size - last.size) > params.sizeChange * size;
          const apart = onPage && step > params.blockGap * size;
          // Back up the page: the next column, the next cell of a table.
          const back = onPage && step < -params.lineTolerance * size;
          // Would the next word have fitted on the line that ended?
          const word = (lie.end - lie.start) * (widthOf(firstWord(run.text)) / widthOf(run.text));
          const early = before.lie.end + word + params.fitSlack * last.size < before.line.reach;
          // After a row of a table, back to the left of where its last cell
          // began: the next row. (A cell's own text goes on below the cell.)
          const row = cell !== null && lie.turn === before.lie.turn && lie.start < cell - params.lineTolerance * size;
          const laid = sizes || apart || back || early || row;
          hard = laid || (separate && first) || beginsItem(run.text, last.text, (label) => parts.some((part) => part.includes(label)));
          cell = null;
        }
        if (space && (isCjk(last.text.at(-1)) || isCjk(run.text[0]))) space = false;
        if (space) {
          parts.push(' ');
          length++;
        }
        if (hard) stream.breaks.push(length);
        if (line !== before.line) stream.lineStarts.push(length);
      }
      stream.runs.push(run);
      stream.starts.push(length);
      stream.lengths.push(run.text.length);
      parts.push(run.text);
      length += run.text.length;
      before = { run, lie, line };
      first = false;
      spaced = false;
    });
  }
  stream.text = parts.join('');
  return stream;
}

/** The last run that starts at or before an offset of the text. */
export function runAt(stream: Stream, offset: number): number {
  let low = 0;
  let high = stream.starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (stream.starts[middle]! <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The page (0-based) the text is on at an offset; 0 for a text of nothing. */
export function pageAt(stream: Stream, offset: number): number {
  return stream.runs.length === 0 ? 0 : stream.runs[runAt(stream, offset)]!.page;
}

const sameLine = (a: Rect, b: Rect) =>
  Math.abs(a.y - b.y) <= 0.3 * Math.min(a.height, b.height) &&
  Math.abs(a.height - b.height) <= 0.3 * Math.max(a.height, b.height) &&
  b.x >= a.x - 0.5 * a.height &&
  b.x - (a.x + a.width) <= 1.5 * a.height;

/**
 * Where the characters `from` to `to` of the text are in the file: a box for
 * each line they run over.
 */
export function spansOf(stream: Stream, from: number, to: number): Span[] {
  const spans: Span[] = [];
  if (stream.runs.length === 0 || to <= from) return spans;
  for (let r = runAt(stream, from); r < stream.runs.length && stream.starts[r]! < to; r++) {
    const run = stream.runs[r]!;
    const start = stream.starts[r]!;
    const a = Math.max(from, start) - start;
    const b = Math.min(to, start + stream.lengths[r]!) - start;
    if (b <= a) continue;
    // A hyphen that was taken out at the line's end still belongs to the word.
    const whole = b === stream.lengths[r] ? run.text.length : b;
    const box = partOf(run, a, whole);
    const last = spans.at(-1);
    if (last && last.page === run.page && sameLine(last.box, box)) last.box = unionRect(last.box, box);
    else spans.push({ page: run.page, box });
  }
  return spans;
}

/**
 * A place in the text where nothing stands, as a box of no width: after the
 * character before `offset`, or before the first one.
 */
export function gapAt(stream: Stream, offset: number): Span | null {
  if (stream.runs.length === 0) return null;
  if (offset > 0) {
    // The end of what comes before: skip back over a space between runs.
    for (let at = Math.min(offset, stream.text.length); at > 0; at--) {
      const [span] = spansOf(stream, at - 1, at).slice(-1);
      if (span) {
        const { x, y, width, height } = span.box;
        return { page: span.page, box: { x: x + width, y, width: 0, height } };
      }
    }
  }
  const first = stream.runs[0]!;
  return { page: first.page, box: { ...first.bbox, width: 0 } };
}

/**
 * The text from one offset to another as it is shown to a reader: where
 * something new begins in it (a paragraph, a cell) and the text has no space,
 * as in Japanese, one is put in, so that the parts do not run together.
 */
export function shownText(stream: Stream, from: number, to: number): string {
  let low = 0;
  let high = stream.breaks.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (stream.breaks[middle]! <= from) low = middle + 1;
    else high = middle;
  }
  let out = '';
  let at = from;
  for (; low < stream.breaks.length && stream.breaks[low]! < to; low++) {
    const stop = stream.breaks[low]!;
    out += stream.text.slice(at, stop);
    if (!out.endsWith(' ')) out += ' ';
    at = stop;
  }
  return out + stream.text.slice(at, to);
}

