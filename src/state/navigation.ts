import { isRepeated, reviewOrder } from '../core/order';
import type { ChangeItem, PageSpan, ReviewStatus } from '../core/report';

export { isRepeated };

/**
 * The items the list shows, in list order (see reviewOrder): 移動のみ only
 * when unfolded.
 */
export function listedItems(items: readonly ChangeItem[], showMoved: boolean): ChangeItem[] {
  const ordered = reviewOrder(items);
  return showMoved ? ordered : ordered.filter((item) => item.kind !== 'moved');
}

/**
 * The item `delta` steps away from the current one. With nothing selected
 * (or the selection no longer listed), stepping forward starts at the top and
 * stepping back at the bottom. Stops at the ends.
 */
export function stepItem(
  listed: readonly ChangeItem[],
  currentId: string | null,
  delta: 1 | -1,
): ChangeItem | null {
  if (listed.length === 0) return null;
  const at = currentId === null ? -1 : listed.findIndex((item) => item.id === currentId);
  if (at < 0) return listed[delta > 0 ? 0 : listed.length - 1]!;
  return listed[Math.min(listed.length - 1, Math.max(0, at + delta))]!;
}

/** What is on screen, for the keys to go on from: which items of the list come before it. */
export interface OnScreen {
  isBefore: (item: ChangeItem) => boolean;
  /** Nothing has been passed yet: on from here is from the top of the list. */
  atTop: boolean;
}

/**
 * A page, page by page. The changes on several pages are listed before the
 * first one; on the first page nothing has been passed yet, so forward starts
 * at the top of the list, with them.
 */
export const onPage = (page: number): OnScreen => ({
  isBefore: (item) => isRepeated(item) || item.page < page,
  atTop: page === 0,
});

/**
 * Flowing text: a page of the new file from the height `y` on, which is
 * where the part in sight begins. The headers and footers are of the whole
 * file, and are listed before it. `placeOf`: where an item is in the new file.
 */
export function onPlace(
  listed: readonly ChangeItem[],
  at: { page: number; y: number },
  placeOf: (item: ChangeItem) => PageSpan | null,
): OnScreen {
  const ofFile = (item: ChangeItem) => item.target === 'header' || item.target === 'footer';
  const isBefore = (item: ChangeItem) => {
    if (ofFile(item)) return true;
    const place = placeOf(item);
    const page = place?.page ?? item.page;
    return page < at.page || (page === at.page && place !== null && place.box.y + place.box.height < at.y);
  };
  return { isBefore, atTop: at.page === 0 && listed.every((item) => ofFile(item) || !isBefore(item)) };
}

/**
 * The item to go to from what is on screen, with nothing selected there: as
 * if the selection stood right before it. Forward, the first item listed in
 * it or after it; back, the last one before it.
 */
export function stepFrom(listed: readonly ChangeItem[], at: OnScreen, delta: 1 | -1): ChangeItem | null {
  if (delta < 0) return listed.findLast(at.isBefore) ?? null;
  return (at.atTop ? listed[0] : listed.find((item) => !at.isBefore(item))) ?? null;
}

/**
 * The first item after the current one that has not been reviewed, going
 * round to the top; null when there is no other. With nothing selected (or
 * the selection no longer listed), from the top; or, given what is on screen,
 * as if the selection stood right before that (see stepFrom).
 */
export function nextUnreviewed(
  listed: readonly ChangeItem[],
  currentId: string | null,
  on?: OnScreen,
  /** Items passed over, reviewed or not: those marked just now, or about to be. */
  except?: ReadonlySet<string>,
): ChangeItem | null {
  let at = currentId === null ? -1 : listed.findIndex((item) => item.id === currentId);
  if (at < 0 && on && !on.atTop) {
    const first = listed.findIndex((item) => !on.isBefore(item));
    at = (first < 0 ? listed.length : first) - 1;
  }
  for (let n = 1; n <= listed.length; n++) {
    const item = listed[(at + n + listed.length) % listed.length]!;
    if (item.id !== currentId && item.review.status === 'unreviewed' && !except?.has(item.id)) return item;
  }
  return null;
}

/**
 * What a group of the list is about: a page; 'file' for the headers and
 * footers of flowing text, which are about the file as a whole; 'repeated'
 * for the same changes on several pages (see ChangeItem.repeats).
 */
export type GroupPage = number | 'file' | 'repeated';

export interface ListGroup {
  page: GroupPage;
  items: ChangeItem[];
}

/** The list's groups, in order. Pages without items do not appear. */
export function groupItems(listed: readonly ChangeItem[]): ListGroup[] {
  const groups: ListGroup[] = [];
  for (const item of listed) {
    const page: GroupPage =
      item.target === 'header' || item.target === 'footer' ? 'file' : isRepeated(item) ? 'repeated' : item.page;
    const last = groups[groups.length - 1];
    if (last && last.page === page) last.items.push(item);
    else groups.push({ page, items: [item] });
  }
  return groups;
}

/** One line of the list: a group's heading (no item), or an item. */
export interface ListRow {
  /** What the group is about (see GroupPage). */
  page: GroupPage;
  item: ChangeItem | null;
  /** Index of the heading row this row stands under (a heading: its own). */
  heading: number;
  /** A heading: how many items of its group are not reviewed yet… */
  open?: number;
  /** …and how many need something done. */
  needsAction?: number;
}

/** The groups as the rows the list shows, top to bottom. */
export function listRows(groups: readonly ListGroup[]): ListRow[] {
  const rows: ListRow[] = [];
  for (const group of groups) {
    const heading = rows.length;
    const count = (status: ReviewStatus) => group.items.filter((item) => item.review.status === status).length;
    rows.push({ page: group.page, item: null, heading, open: count('unreviewed'), needsAction: count('rejected') });
    for (const item of group.items) rows.push({ page: group.page, item, heading });
  }
  return rows;
}

/** Where the top of each row is, one under the other; and last, where they end. */
export function rowTops(rows: readonly ListRow[], heightOf: (row: ListRow) => number): number[] {
  const tops = [0];
  for (const row of rows) tops.push(tops[tops.length - 1]! + heightOf(row));
  return tops;
}

/** The pane the list is scrolled in, in pixels (see ChangeList). */
export interface ListPane {
  scrollTop: number;
  /** How much of it shows. */
  height: number;
  /** What is over the lines and scrolls away with them (the numbers, the notes)… */
  head: number;
  /** …and what stays at the top of the pane, the lines going under it (the progress, the filters). */
  sticky: number;
}

/**
 * Where to scroll the pane for a row to be in sight; null where it is. Once
 * the head is scrolled away, the heading `pinned` under the fixed part, so
 * high, covers what is there: that does not count as in sight.
 */
export function scrollToRow(pane: ListPane, row: { top: number; height: number }, pinned: number): number | null {
  const { scrollTop, height, head, sticky } = pane;
  const top = head + sticky + row.top;
  if (top < Math.max(head + sticky, scrollTop + sticky + pinned)) return top - pinned - sticky;
  if (top + row.height > scrollTop + height) return top + row.height - height;
  return null;
}

/**
 * Where to scroll the pane once the filter has changed; null to leave it.
 *
 * A list that got shorter is read anew, from its top: with the selected item
 * kept in sight instead, it stood further down, and what was over it looked
 * as if it were not there (work goes from the top down, so the item selected
 * is mostly the last of those asked for). In one that got `longer` the
 * reader stays at the selected item, now among the others again; with none
 * in the list, its top. The top of the lines, not of the pane: the filters
 * just pressed stay where they are, and do not come down with the head. And
 * with the head in sight nothing moves at all, for the same reason.
 *
 * `selected`: the row of the selected item, where the list has it. `pinned`:
 * see scrollToRow.
 */
export function scrollForFilter(
  pane: ListPane,
  selected: { top: number; height: number } | undefined,
  longer: boolean,
  pinned: number,
): number | null {
  if (pane.scrollTop < pane.head) return null;
  return longer && selected !== undefined ? scrollToRow(pane, selected, pinned) : pane.head;
}

/** Of the rows, the last whose top is not under a place; -1 where all are. `tops`: see rowTops. */
export function rowAt(tops: readonly number[], place: number): number {
  let [low, high] = [-1, tops.length - 2];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (tops[middle]! <= place) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * Which rows to draw: those in sight in a pane scrolled to `top` and `height`
 * high, and `extra` more on either side, so that scrolling does not outrun
 * the drawing. `tops`: see rowTops. `to` is one past the last.
 */
export function visibleRows(
  pane: { top: number; height: number },
  tops: readonly number[],
  extra: number,
): { from: number; to: number } {
  const count = tops.length - 1;
  const [end, foot] = [tops[count]!, pane.top + pane.height];
  const first = pane.top >= end ? count : Math.max(0, rowAt(tops, pane.top));
  let last = foot >= end ? count : rowAt(tops, foot) + 1;
  // One that only begins where the pane ends is not in sight.
  if (last > 0 && tops[last - 1]! >= foot) last--;
  return { from: Math.max(0, first - extra), to: Math.min(count, last + extra) };
}

