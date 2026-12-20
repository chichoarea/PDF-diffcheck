import { isRepeated, reviewOrder } from '../core/order';
import type { ChangeItem } from '../core/report';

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

/**
 * The item to go to from the page on screen, with nothing selected there: as
 * if the selection stood at the top of that page. Forward, the first item
 * listed on it or after it; back, the last one before it. The changes on
 * several pages are listed before the first page; on the first page nothing
 * has been passed yet, so forward starts at the top of the list, with them.
 */
export function stepFromPage(listed: readonly ChangeItem[], page: number, delta: 1 | -1): ChangeItem | null {
  if (delta > 0) {
    if (page === 0) return listed[0] ?? null;
    return listed.find((item) => !isRepeated(item) && item.page >= page) ?? null;
  }
  return listed.findLast((item) => isRepeated(item) || item.page < page) ?? null;
}

/**
 * The first item after the current one that has not been reviewed, going
 * round to the top; null when there is no other. With nothing selected (or
 * the selection no longer listed), from the top; or, given the page on
 * screen, as if the selection stood at the top of that page (see
 * stepFromPage).
 */
export function nextUnreviewed(
  listed: readonly ChangeItem[],
  currentId: string | null,
  page?: number,
): ChangeItem | null {
  let at = currentId === null ? -1 : listed.findIndex((item) => item.id === currentId);
  // On the first page, from the top of the list (see stepFromPage).
  if (at < 0 && page !== undefined && page > 0) {
    const first = listed.findIndex((item) => !isRepeated(item) && item.page >= page);
    at = (first < 0 ? listed.length : first) - 1;
  }
  for (let n = 1; n <= listed.length; n++) {
    const item = listed[(at + n + listed.length) % listed.length]!;
    if (item.id !== currentId && item.review.status === 'unreviewed') return item;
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
  /** A heading: how many items of its group are not reviewed yet. */
  open?: number;
}

/** The groups as the rows the list shows, top to bottom. */
export function listRows(groups: readonly ListGroup[]): ListRow[] {
  const rows: ListRow[] = [];
  for (const group of groups) {
    const heading = rows.length;
    const open = group.items.filter((item) => item.review.status === 'unreviewed').length;
    rows.push({ page: group.page, item: null, heading, open });
    for (const item of group.items) rows.push({ page: group.page, item, heading });
  }
  return rows;
}

/**
 * Which rows to draw: those in sight in a pane scrolled to `top` and `height`
 * high, and `extra` more on either side, so that scrolling does not outrun
 * the drawing. Rows are `rowHeight` high each. `to` is one past the last.
 */
export function visibleRows(
  pane: { top: number; height: number },
  rowHeight: number,
  count: number,
  extra: number,
): { from: number; to: number } {
  const first = Math.floor(pane.top / rowHeight);
  const last = Math.ceil((pane.top + pane.height) / rowHeight);
  return {
    from: Math.max(0, Math.min(count, first - extra)),
    to: Math.max(0, Math.min(count, last + extra)),
  };
}

