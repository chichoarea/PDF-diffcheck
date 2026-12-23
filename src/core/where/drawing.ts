import type { NotedText } from '../engine';
import { center, unionRect, type Point, type Rect, type Size } from '../geometry';
import { normalizeString, type TextEntity } from '../normalize';
import { Grid, type Interval } from '../planar';
import { strokeBounds } from '../strokes';

/** A text of a sheet: what it says, and where. */
export type Word = Pick<TextEntity, 'text' | 'bbox' | 'angle' | 'size'> & {
  /** It is drawn as lines, and noted what it says: its size is that of the box around it. */
  noted?: true;
};

/** A line (4 numbers) or a curve (8). */
export interface Line {
  pts: readonly number[];
}

/** A sheet, as far as it is looked at for what the places on it are called. */
export interface Drawing {
  size: Size;
  words: readonly Word[];
  lines: readonly Line[];
  /** The tables on it, of whatever kind: a floor of tiles is one too. */
  tables: readonly { box: Rect; cells: readonly { text: string }[] }[];
}

/** A letter is this many times as wide as it is high, along a line of text. */
const LETTER: Interval = [0.2, 2.2];

/**
 * What is noted of text that is drawn as lines, as words of the sheet: text on
 * one line, level or running up. A whole note comes in one piece, and it is not
 * told where its lines are: that is left out.
 */
export function wordsNoted(noted: readonly NotedText[] = []): Word[] {
  return noted.flatMap(({ str, bbox }) => {
    const text = normalizeString(str);
    if (text === '' || bbox.width <= 0 || bbox.height <= 0) return [];
    const isUp = text.length > 2 && bbox.height > 1.5 * bbox.width;
    const [long, size] = isUp ? [bbox.height, bbox.width] : [bbox.width, bbox.height];
    const each = long / size / text.length;
    return each > LETTER[0] && each < LETTER[1] ? [{ text, bbox, angle: isUp ? -90 : 0, size, noted: true }] : [];
  });
}

/** 「( )」 and an 「ア」 that is drawn into it are 「(ア)」 to whoever sees them: each is a text of its own in many Japanese drawings. */
export function withDrawnIn(words: readonly Word[]): Word[] {
  const empty = words.filter(({ text }) => text.includes('( )'));
  if (empty.length === 0) return [...words];
  const letters = words.filter(({ text }) => [...text].length <= 2);
  const drawnIn = new Set<Word>();
  const filled = new Map<Word, string>();
  for (const word of empty) {
    // About where in the text the brackets are: a letter of Han is twice as wide as one of Latin.
    const widthOf = (text: string) => [...text].reduce((sum, letter) => sum + (letter > '\u2e80' ? 2 : 1), 0);
    const before = word.text.slice(0, word.text.indexOf('( )'));
    const [from, whole] = [widthOf(before), widthOf(word.text)];
    const at = word.bbox.x + (word.bbox.width * (from + 1.5)) / whole;
    const letter = letters.find(({ bbox }) => {
      const { x, y } = center(bbox);
      return Math.abs(x - at) < 0.6 * word.size && Math.abs(y - center(word.bbox).y) < 0.4 * word.size;
    });
    if (!letter || drawnIn.has(letter)) continue;
    drawnIn.add(letter);
    filled.set(word, `${before}(${letter.text})${word.text.slice(before.length + 3)}`);
  }
  return words.filter((word) => !drawnIn.has(word)).map((word) => (filled.has(word) ? { ...word, text: filled.get(word)! } : word));
}

/** The letters of one word touch, but for so much of one, and are of one size but for so much of it. */
const TOUCHING = 0.12;
const ALIKE = 0.12;
const LAST_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]$/u;
const FIRST_LETTER = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u;

/**
 * The words that are broken in the middle put together again: 「(10)圧力検」 and
 * 「出器」, the second a hair smaller, is what a program leaves of a line that
 * was squeezed to fit. Half of it is no name of anything.
 */
export function mended(words: readonly Word[]): Word[] {
  const starts = words.filter((word) => isLevel(word) && FIRST_LETTER.test(word.text));
  const next = new Map<Word, Word>();
  if (starts.length > 0) {
    const grid = new Grid<Word>(4 * Math.max(1, middleOf(starts.map(({ size }) => size))));
    for (const word of starts) grid.insert(word.bbox, word);
    for (const word of words) {
      if (!isLevel(word) || !LAST_LETTER.test(word.text)) continue;
      const { bbox: box, size } = word;
      const [end, foot, slack] = [box.x + box.width, box.y + box.height, TOUCHING * size];
      const after = grid.query({ x: end - slack, y: box.y, width: 2 * slack, height: box.height }).find(({ bbox: { x, y, height }, size: other }) => {
        const touches = x > box.x && Math.abs(x - end) < slack && Math.abs(y + height - foot) < slack;
        return touches && Math.abs(other - size) < ALIKE * size;
      });
      if (after) next.set(word, after);
    }
  }
  if (next.size === 0) return [...words];
  const rests = new Set(next.values());
  return words
    .filter((word) => !rests.has(word))
    .map((first) => {
      let all = first;
      for (let one = next.get(first); one; one = next.get(one)) all = { ...all, text: all.text + one.text, bbox: unionRect(all.bbox, one.bbox) };
      return all;
    });
}

/** Text that is read from left to right as the sheet lies. */
export const isLevel = ({ angle }: Pick<Word, 'angle'>) => Math.abs(angle) < 1;

const LETTER_ALONE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]$/u;

/**
 * The words whose letters stand apart, each a text of its own, as in many
 * titles: 「平　面　図」. Up to so many letters apart; and not where they are set
 * one under the other.
 */
export function spelled(words: readonly Word[], apart: number): Word[] {
  const letters = words.filter((word) => isLevel(word) && LETTER_ALONE.test(word.text)).sort((a, b) => a.bbox.x - b.bbox.x);
  const isStacked = ({ bbox: { x, y }, size }: Word) =>
    letters.some(({ bbox: other, size: its }) => {
      const step = Math.abs(other.y - y);
      return Math.abs(its - size) < 0.05 * size && Math.abs(other.x - x) < 0.15 * size && Math.abs(step - 1.15 * size) < 0.25 * size;
    });
  const single = letters.filter((word) => !isStacked(word));
  const used = new Set<Word>();
  return single.flatMap((first) => {
    if (used.has(first)) return [];
    let all = first;
    for (const next of single) {
      const gap = next.bbox.x - all.bbox.x - all.bbox.width;
      if (gap <= 0 || gap > apart * first.size) continue;
      if (Math.abs(next.bbox.y - first.bbox.y) > 0.3 * first.size || Math.abs(next.size - first.size) > 0.1 * first.size) continue;
      used.add(next);
      all = { ...all, text: all.text + next.text, bbox: unionRect(all.bbox, next.bbox) };
    }
    return all === first ? [] : [all];
  });
}

/** The one in the middle; 0 of none. */
export const middleOf = (values: readonly number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

export const grown = (box: Rect, by: number): Rect => ({ x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by });

/** How far two boxes are from one another. */
export const gapBetween = (a: Rect, b: Rect) =>
  Math.hypot(Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width), Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height));

/** The lines of a sheet, by where they are (points): asked for those around a place. */
export function linesAround(lines: readonly Line[], cell = 24): (box: Rect) => Line[] {
  let grid: Grid<Line> | null = null;
  return (box) => {
    if (!grid) {
      grid = new Grid(cell);
      for (const line of lines) {
        const { pts } = line;
        if (pts.length === 4) grid.insertSegment(pts[0]!, pts[1]!, pts[2]!, pts[3]!, 0, line);
        else grid.insert(strokeBounds(line), line);
      }
    }
    return grid.query(box);
  };
}

/** A circle that is drawn so far round at least; the rest of it may be left out for a line that goes there. */
const ROUND = 1.4 * Math.PI;
/** The middle of each piece of it is this much as far from the point as its ends: of the side of a square, 0.7; of a line through the point, 0. */
const BOWED = 0.6;

/**
 * How large the circle around a point is, no smaller and no larger than these;
 * null where there is none. It is made of whatever pieces go round the point
 * as far from it at one end as at the other; a square is as good as a circle.
 */
export function ringAround({ x, y }: Point, lines: readonly Line[], [least, most]: Interval): number | null {
  const step = least / 3;
  const turned = new Map<number, number>();
  for (const { pts } of lines) {
    const [x0, y0, x1, y1] = [pts[0]! - x, pts[1]! - y, pts[pts.length - 2]! - x, pts[pts.length - 1]! - y];
    const [one, other] = [Math.hypot(x0, y0), Math.hypot(x1, y1)];
    const far = Math.max(one, other);
    if (Math.min(one, other) < least || far > most || Math.abs(one - other) > 0.12 * far) continue;
    const middle = (k: 0 | 1) => (pts.length === 4 ? (pts[k]! + pts[k + 2]!) / 2 : (pts[k]! + 3 * pts[k + 2]! + 3 * pts[k + 4]! + pts[k + 6]!) / 8);
    if (Math.hypot(middle(0) - x, middle(1) - y) < BOWED * far) continue;
    const turn = Math.abs(Math.atan2(y0, x0) - Math.atan2(y1, x1));
    const at = Math.round(far / step);
    turned.set(at, (turned.get(at) ?? 0) + Math.min(turn, 2 * Math.PI - turn));
  }
  for (const [at, turn] of [...turned].sort((a, b) => a[0] - b[0])) {
    if (turn + (turned.get(at + 1) ?? 0) > ROUND) return (at + 1) * step;
  }
  return null;
}
