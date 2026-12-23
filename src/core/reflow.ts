import type { Rect } from './geometry';
import { isRestyled, pagesOf, type ChangeItem } from './report';

/**
 * Text that was pushed on to the next page, or broken into lines differently,
 * seen page by page: what is on another page now is reported here as gone and
 * there as new, though the text was changed in one place. (Lines that make a
 * note are compared by what they say, see notes/: how those are broken does
 * not matter within a page.) What tells it: what is gone stands in the new
 * text all the same, on the page next to it or across the ends of its lines.
 */

export interface Placed {
  text: string;
  bbox: Rect;
}

/** The texts as they are read: line by line from the top, each line from the left. */
export function inReadingOrder<T extends Placed>(texts: readonly T[]): T[] {
  const foot = (text: T) => text.bbox.y + text.bbox.height;
  const byFoot = [...texts].sort((a, b) => foot(a) - foot(b) || a.bbox.x - b.bbox.x);
  const ordered: T[] = [];
  let line: T[] = [];
  const end = () => {
    ordered.push(...line.sort((a, b) => a.bbox.x - b.bbox.x));
    line = [];
  };
  for (const text of byFoot) {
    const first = line[0];
    // On the same line: it stands no lower than half the height of the smaller of the two.
    if (first && foot(text) - foot(first) > Math.min(first.bbox.height, text.bbox.height) / 2) end();
    line.push(text);
  }
  end();
  return ordered;
}

export interface Reflow {
  /** The letters of the texts of the old page that changed or are gone, those too short to tell left out. */
  letters: number;
  /** How many of them stand in the new text all the same. */
  same: number;
}

const SPACES = /\s+/gu;
const bare = (text: string) => text.replace(SPACES, '');

/** How many of the letters of a text are in one of the pieces of `length` letters that stand in `around`. */
function lettersIn(around: string, text: readonly string[], length: number): number {
  let count = 0;
  let to = 0;
  for (let from = 0; from + length <= text.length; from++) {
    if (!around.includes(text.slice(from, from + length).join(''))) continue;
    count += from + length - Math.max(from, to);
    to = from + length;
  }
  return count;
}

/**
 * For each pair of pages (by its index) that has such texts: how many letters
 * they have, and how many of these stand in what is new on that page and the
 * ones before and after it, read on from line to line. `items`: those of a
 * comparison page by page. Text that only moved, or looks different, is where
 * it was read: not counted.
 *
 * A text that is gone is looked for piece by piece: of a paragraph, only the
 * end may have gone over to the next page. One that changed has to stand there
 * as a whole: most of a price that changed is in the price it is now.
 *
 * Spaces are not compared: where a line ends, there is one or there is none.
 * A text of fewer than `minLength` characters stands in any text by chance,
 * and says nothing. The same change on several pages is counted on each of
 * them, as it was before it was one item.
 */
export function reflowOf(items: readonly ChangeItem[], minLength: number): Map<number, Reflow> {
  const gone = new Map<number, { letters: string[]; whole: boolean }[]>();
  const come = new Map<number, Placed[]>();
  const add = <T>(map: Map<number, T[]>, page: number, value: T) => {
    const list = map.get(page);
    if (list) list.push(value);
    else map.set(page, [value]);
  };
  for (const item of items) {
    if (item.target !== 'text' || item.kind === 'moved' || isRestyled(item)) continue;
    const letters = [...bare(item.oldValue ?? '')];
    for (const page of pagesOf(item)) {
      if (letters.length >= minLength) add(gone, page, { letters, whole: item.newValue !== null });
      if (item.newValue !== null && item.newBox) add(come, page, { text: item.newValue, bbox: item.newBox });
    }
  }
  const read = new Map<number, string>();
  const textOf = (page: number) => {
    let text = read.get(page);
    if (text === undefined) {
      text = inReadingOrder(come.get(page) ?? [])
        .map((placed) => bare(placed.text))
        .join('');
      read.set(page, text);
    }
    return text;
  };
  const result = new Map<number, Reflow>();
  for (const [page, texts] of gone) {
    // A line cut in two by the end of a page stands in the two pages read on.
    const around = textOf(page - 1) + textOf(page) + textOf(page + 1);
    const count = { letters: 0, same: 0 };
    for (const { letters, whole } of texts) {
      count.letters += letters.length;
      count.same += around.includes(letters.join('')) ? letters.length : whole ? 0 : lettersIn(around, letters, minLength);
    }
    result.set(page, count);
  }
  return result;
}
