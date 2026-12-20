import type { Rect } from './geometry';
import { pagesOf, type ChangeItem } from './report';

/**
 * Text that was broken into lines differently, or pushed on to the next
 * page, seen page by page: every line after the change is another line than
 * it was, and each is reported, though the text was changed in one place.
 * What tells it: the lines that are gone stand in the new text all the same,
 * across the ends of its lines or on the page next to it.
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
  /** The texts of the old page that changed or are gone, those too short to tell left out. */
  lines: number;
  /** How many of them stand in the new text all the same. */
  same: number;
}

const SPACES = /\s+/gu;
const bare = (text: string) => text.replace(SPACES, '');

/**
 * For each pair of pages (by its index) that has such texts: how many, and
 * how many of them stand in what is new on that page and the ones before and
 * after it, read on from line to line. `items`: those of a comparison page
 * by page. Text that only moved is where it was read: not counted.
 *
 * Spaces are not compared: where a line ends, there is one or there is none.
 * A text of fewer than `minLength` characters stands in any text by chance,
 * and says nothing. The same change on several pages is counted on each of
 * them, as it was before it was one item.
 */
export function reflowOf(items: readonly ChangeItem[], minLength: number): Map<number, Reflow> {
  const gone = new Map<number, string[]>();
  const come = new Map<number, Placed[]>();
  const add = <T>(map: Map<number, T[]>, page: number, value: T) => {
    const list = map.get(page);
    if (list) list.push(value);
    else map.set(page, [value]);
  };
  for (const item of items) {
    if (item.target !== 'text' || item.kind === 'moved') continue;
    for (const page of pagesOf(item)) {
      if (item.oldValue !== null && [...bare(item.oldValue)].length >= minLength) add(gone, page, bare(item.oldValue));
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
  for (const [page, lines] of gone) {
    // A line cut in two by the end of a page stands in the two pages read on.
    const around = textOf(page - 1) + textOf(page) + textOf(page + 1);
    let same = 0;
    for (const line of lines) if (around.includes(line)) same++;
    result.set(page, { lines: lines.length, same });
  }
  return result;
}
