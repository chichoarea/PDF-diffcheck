import type { Rect } from './geometry';
import type { RepeatParams } from './params';
import type { ChangeItem, TableWhere, TextAttrs } from './report';

// Page by page, the same change often stands at the same place on page after
// page: the edition in the header of every sheet, the date in each title
// block. Listed once for every page it buries the changes of the pages
// themselves, and has to be marked as many times. It is one change: one item,
// on the first page it is on, with the other pages in `repeats`.
//
// What is taken together has to be known to be the same change. Text is:
// the same words changed the same way at the same place. In a table that is
// the same row and column as well: 「7日」 in the tenth line of each page of a
// price list is another article on every page. A table that only moved, or is
// only set in another type, is told by its place alone: the title blocks of a
// set of drawings hold another number each, and all moved as one. On two pages
// that still happens by chance (a word or a footnote number taken out where
// another page had one too), on `minPages` and more it is what every page has.
// Lines are not: a line has nothing but its place, and two unrelated drawings
// have lines at the same place often enough. 未説明 is not either: the tool
// cannot tell what it is, let alone that it is the same twice.

/** What is compared of two items to tell that they are the same change. */
export type Repeatable = Pick<
  ChangeItem,
  'kind' | 'target' | 'oldValue' | 'newValue' | 'count' | 'oldBox' | 'newBox' | 'oldAttrs' | 'newAttrs' | 'parts' | 'relaid' | 'table'
>;

/** A size or an angle as two drawings of the same text give it, rounding errors aside. */
const attrsKey = (attrs: TextAttrs | null) =>
  attrs && [Math.round(attrs.size * 100) / 100, Math.round(attrs.angle * 10) / 10];

/** A table that has all the words it had, only elsewhere on its sheet or in another type. */
const sameWords = (item: Repeatable) => item.table?.part === 'table' && (item.kind === 'moved' || item.kind === 'changed');

/**
 * What has to be the same of two items for them to be one change, where they
 * stand aside: as a string. Null for what is never taken together: anything
 * but text and tables, and 未説明.
 */
export function repeatKey(item: Repeatable): string | null {
  if (item.kind === 'unexplained' || (item.target !== 'text' && item.target !== 'table')) return null;
  const words = sameWords(item) ? [] : [item.oldValue, item.newValue, item.count];
  return JSON.stringify([
    item.target,
    item.kind,
    item.relaid === true,
    ...words,
    attrsKey(item.oldAttrs),
    attrsKey(item.newAttrs),
    ...(item.parts ?? []).map((part) => [part.oldValue, part.newValue, part.column, part.row]),
  ]);
}

const near = (a: Rect | null, b: Rect | null, tolerance: number) =>
  a === null || b === null
    ? a === b
    : Math.abs(a.x - b.x) <= tolerance &&
      Math.abs(a.y - b.y) <= tolerance &&
      Math.abs(a.width - b.width) <= tolerance &&
      Math.abs(a.height - b.height) <= tolerance;

/** The names of the row and the column. The title may be missing: a table that goes on over pages has it on the first. */
const sameCell = (a: TableWhere, b: TableWhere) =>
  (a.caption === null || b.caption === null || a.caption === b.caption) &&
  JSON.stringify([a.part, a.row, a.number, a.column]) === JSON.stringify([b.part, b.row, b.number, b.column]);

/**
 * The two stand at the same place, each on its own pair of pages: on each
 * side, every edge of the one box within `tolerance` points of the other's,
 * or neither has a box there; and in the same row and column of a table,
 * where both are known to be in one.
 */
export function samePlace(a: Repeatable, b: Repeatable, tolerance: number): boolean {
  return (
    near(a.oldBox, b.oldBox, tolerance) &&
    near(a.newBox, b.newBox, tolerance) &&
    (!a.table || !b.table || sameCell(a.table, b.table))
  );
}

/** A change on the first page it was found on, and where else it is so far. */
interface Entry {
  /** The id of the item on that first page. */
  id: string;
  place: Repeatable;
  /** The other pages it is on, in order… */
  pages: number[];
  /** …and the ids of the items it is on them, before there were `minPages` of them. */
  ids: string[];
}

/** The changes of the pages taken so far that a later page may repeat, by repeatKey. */
export type RepeatIndex = Map<string, Entry[]>;

/** An item that is from now on part of another one: the same change on an earlier page. */
export interface Absorbed {
  id: string;
  into: string;
}

/**
 * The items of one more page (`page`, in reading order, with their ids)
 * against those of the pages before it, in `index`.
 *
 * An item that is the same change at the same place as the item of an earlier
 * page is that change once more. Until it is on `params.minPages` pages it
 * stays an item of its own page, `kept`. On the page that makes it so many,
 * the earlier item becomes the one item for them all: the items it was on the
 * pages in between are `absorbed` into it, and its id is in `repeated`, as it
 * is for every page after that the change is on, where the item is not kept.
 *
 * An earlier item takes one of a page at most, and each page is measured
 * against the first one, so that the place does not creep away page by page.
 * `index` is updated: it holds the changes of every page taken.
 */
export function takeRepeats<T extends Repeatable & { id: string }>(
  index: RepeatIndex,
  page: number,
  items: readonly T[],
  params: RepeatParams,
): { kept: T[]; repeated: string[]; absorbed: Absorbed[] } {
  const kept: T[] = [];
  const repeated: string[] = [];
  const absorbed: Absorbed[] = [];
  const fresh: { key: string; item: T }[] = [];
  for (const item of items) {
    const key = repeatKey(item);
    if (key === null) {
      kept.push(item);
      continue;
    }
    const entry = index
      .get(key)
      ?.find((one) => one.pages.at(-1) !== page && samePlace(one.place, item, params.tolerance));
    if (!entry) {
      kept.push(item);
      fresh.push({ key, item });
      continue;
    }
    entry.pages.push(page);
    const on = entry.pages.length + 1;
    if (on < params.minPages) {
      entry.ids.push(item.id);
      kept.push(item);
      continue;
    }
    if (on === params.minPages) for (const id of entry.ids) absorbed.push({ id, into: entry.id });
    repeated.push(entry.id);
  }
  // Items of the same page are not taken together: they go in after it.
  for (const { key, item } of fresh) {
    const entry = { id: item.id, place: item, pages: [], ids: [] };
    const entries = index.get(key);
    if (entries) entries.push(entry);
    else index.set(key, [entry]);
  }
  return { kept, repeated, absorbed };
}

/**
 * The items of all the pages, as takeRepeats kept them, as they are in the
 * end: each that is on `minPages` pages or more with the other pages in
 * `repeats`, and without the items absorbed into it.
 */
export function withRepeats(items: readonly ChangeItem[], index: RepeatIndex, params: RepeatParams): ChangeItem[] {
  const repeats = new Map<string, number[]>();
  const absorbed = new Set<string>();
  for (const entries of index.values()) {
    for (const entry of entries) {
      if (entry.pages.length + 1 < params.minPages) continue;
      repeats.set(entry.id, entry.pages);
      for (const id of entry.ids) absorbed.add(id);
    }
  }
  return items
    .filter((item) => !absorbed.has(item.id))
    .map((item) => {
      const pages = repeats.get(item.id);
      return pages ? { ...item, repeats: [...pages] } : item;
    });
}
