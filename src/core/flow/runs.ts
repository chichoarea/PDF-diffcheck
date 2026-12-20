import type { RawText } from '../engine';
import type { Rect } from '../geometry';
import { normalizeString } from '../normalize';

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
}

export type { PageSpan as Span } from '../report';

export function flowRuns(texts: readonly RawText[], page: number): FlowRun[] {
  const runs: FlowRun[] = [];
  for (const raw of texts) {
    if (raw.str === '') continue;
    runs.push({
      page,
      text: normalizeString(raw.str),
      spaceBefore: /^\s/u.test(raw.str),
      spaceAfter: /\s$/u.test(raw.str),
      bbox: raw.bbox,
      angle: raw.angle,
      size: raw.size,
    });
  }
  return runs;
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

export function lieOf(run: FlowRun): Lie {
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
  for (const char of text) width += isCjk(char) ? 1 : char === ' ' ? 0.3 : 0.55;
  return width;
}

/** The part of a run's box that its characters `from` to `to` take. */
export function partOf(run: FlowRun, from: number, to: number): Rect {
  const whole = widthOf(run.text);
  if (whole === 0 || (from <= 0 && to >= run.text.length)) return run.bbox;
  const a = widthOf(run.text.slice(0, from)) / whole;
  const b = widthOf(run.text.slice(0, to)) / whole;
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
