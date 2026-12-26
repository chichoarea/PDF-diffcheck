import type { PageText } from '../engine';
import type { Rect } from '../geometry';
import { CIRCLED, normalizeString } from '../normalize';

// What the flowing-text comparison reads of a page: its visible text runs, in
// the order the file has them. That order is taken as the reading order;
// nothing here looks at the layout to find a better one.

export interface FlowRun {
  /** 0-based page in its file. */
  page: number;
  /** NFKC, whitespace collapsed and trimmed. Empty for a run of nothing but spaces. */
  text: string;
  /** The run had whitespace at its start / end, or was nothing else. */
  spaceBefore: boolean;
  spaceAfter: boolean;
  bbox: Rect;
  /** Baseline direction in degrees, clockwise on screen. */
  angle: number;
  size: number;
  /**
   * How far along the run each character of `text` begins, from 0 to 1, and
   * the end of the last: where the engine tells, or else where the text is not
   * written as it reads (「ＧＶ」 reads "GV", and takes the room of two
   * ideographs).
   */
  edges?: readonly number[];
}

export type { PageSpan as Span } from '../report';

export function flowRuns(texts: readonly PageText[], page: number): FlowRun[] {
  const runs: FlowRun[] = [];
  for (const raw of texts) {
    if (raw.str === '') continue;
    const text = normalizeString(raw.str);
    const edges = raw.edges || raw.str !== text ? edgesOf(raw, text) : undefined;
    runs.push({
      page,
      text,
      spaceBefore: /^\s/u.test(raw.str),
      spaceAfter: /\s$/u.test(raw.str),
      bbox: raw.bbox,
      angle: raw.angle,
      size: raw.size,
      ...(edges && { edges }),
    });
  }
  return runs;
}

/** A character with the marks that go with it (「ｶﾞ」). */
const WRITTEN = /[^][\p{M}\uff9e\uff9f]*/gu;
/** Written one em wide, though what it reads may be Latin: 「Ａ」, 「①」, 「㎡」, 「℃」, 「Ⅱ」. */
const FULL_WIDTH = /[\u2100-\u218f\u2460-\u24ff\u3200-\u33ff\uff01-\uff60\uffe0-\uffe6]/u;
const HALF_WIDTH = /[\uff61-\uff9f]/u;

/** See `FlowRun.edges`; undefined where what is written cannot be followed in what it reads. */
function edgesOf({ str, edges: known }: PageText, text: string): number[] | undefined {
  const written = str.trim();
  const before = str.length - str.trimStart().length;
  const edges: number[] = [];
  let end = 0;
  for (const { 0: piece, index } of written.matchAll(WRITTEN)) {
    const start = known ? known[before + index]! : end;
    end = known ? known[before + index + piece.length]! : start + (HALF_WIDTH.test(piece) ? piece.length * 0.5 : FULL_WIDTH.test(piece) ? 1 : widthOf(piece));
    // Of the spaces, some are left out of what is read.
    const read = normalizeString(piece) || (text[edges.length] === ' ' ? ' ' : '');
    // And one is read that is not written: 「5½」 is 5 1/2.
    if (text[edges.length] === ' ' && read !== ' ') edges.push(start);
    if (!text.startsWith(read, edges.length)) return undefined;
    for (let n = 0; n < read.length; n++) edges.push(start + (n / read.length) * (end - start));
  }
  if (edges.length !== text.length || end === 0) return undefined;
  const whole = known ? 1 : end;
  return [...edges, end].map((edge) => edge / whole);
}

/** Japanese and Chinese characters, which are written without spaces between words. */
const CJK = /[　-ヿ㐀-鿿豈-﫿＀-￯]/u;
export const isCjk = (char: string | undefined): boolean => char !== undefined && CJK.test(char);

/**
 * A run along its line. Text turned by a quarter or a half is read along its
 * own direction; anything else is taken as it lies.
 */
export interface Lie {
  /** 0, 1, 2, 3: quarter turns clockwise. */
  turn: number;
  /** Where the run starts and ends along the line. */
  start: number;
  end: number;
  /** Across the line: grows from one line to the next. This is the run's far side… */
  across: number;
  /** …and this how much of the way across it takes. */
  thick: number;
}

export function lieOf(run: Pick<FlowRun, 'angle' | 'bbox'>): Lie {
  const quarter = Math.round(run.angle / 90);
  const turn = Math.abs(run.angle - quarter * 90) <= 1 ? ((quarter % 4) + 4) % 4 : 0;
  const { x, y, width, height } = run.bbox;
  switch (turn) {
    case 1: // reads downwards; lines follow one another leftwards
      return { turn, start: y, end: y + height, across: -x, thick: width };
    case 2: // upside down
      return { turn, start: -(x + width), end: -x, across: -y, thick: height };
    case 3: // reads upwards; lines follow one another rightwards
      return { turn, start: -(y + height), end: -y, across: x + width, thick: width };
    default:
      return { turn, start: x, end: x + width, across: y + height, thick: height };
  }
}

/** How wide a text is, in units of its size, roughly: enough to place a word in its run. */
export function widthOf(text: string): number {
  let width = 0;
  for (const char of text) width += isCjk(char) || CIRCLED.includes(char) ? 1 : char === ' ' ? 0.3 : 0.55;
  return width;
}

/** The part of a run's box that its characters `from` to `to` take. */
export function partOf(run: FlowRun, from: number, to: number): Rect {
  const whole = widthOf(run.text);
  if (whole === 0 || (from <= 0 && to >= run.text.length)) return run.bbox;
  const reach = (at: number) => run.edges?.[at] ?? widthOf(run.text.slice(0, at)) / whole;
  const [a, b] = [reach(from), reach(to)];
  const { x, y, width, height } = run.bbox;
  switch (lieOf(run).turn) {
    case 1:
      return { x, y: y + a * height, width, height: (b - a) * height };
    case 2:
      return { x: x + (1 - b) * width, y, width: (b - a) * width, height };
    case 3:
      return { x, y: y + (1 - b) * height, width, height: (b - a) * height };
    default:
      return { x: x + a * width, y, width: (b - a) * width, height };
  }
}
