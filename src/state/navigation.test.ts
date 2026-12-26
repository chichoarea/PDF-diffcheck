import { describe, expect, it } from 'vitest';
import type { ChangeItem, ChangeKind, ReviewStatus } from '../core/report';
import {
  groupItems,
  listRows,
  rowTops,
  listedItems,
  nextUnreviewed,
  onPage,
  onPlace,
  scrollForFilter,
  scrollToRow,
  stepFrom,
  stepItem,
  visibleRows,
} from './navigation';

const item = (id: string, page: number, kind: ChangeKind = 'changed'): ChangeItem => ({
  id,
  page,
  kind,
  target: 'text',
  count: 1,
  oldValue: 'a',
  newValue: 'b',
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
});

const items = [item('a', 0), item('m', 0, 'moved'), item('b', 2), item('c', 2, 'removed')];
const ids = (list: ChangeItem[]) => list.map((i) => i.id);

describe('listedItems', () => {
  it('leaves moved-only items out while they are folded', () => {
    expect(ids(listedItems(items, false))).toEqual(['a', 'b', 'c']);
  });
  it('lists them in place once unfolded', () => {
    expect(ids(listedItems(items, true))).toEqual(['a', 'm', 'b', 'c']);
  });
});

describe('stepItem', () => {
  const listed = listedItems(items, false);
  it('starts at the top going forward and at the bottom going back', () => {
    expect(stepItem(listed, null, 1)!.id).toBe('a');
    expect(stepItem(listed, null, -1)!.id).toBe('c');
  });
  it('moves one item and crosses pages', () => {
    expect(stepItem(listed, 'a', 1)!.id).toBe('b');
    expect(stepItem(listed, 'b', -1)!.id).toBe('a');
  });
  it('stops at the ends', () => {
    expect(stepItem(listed, 'c', 1)!.id).toBe('c');
    expect(stepItem(listed, 'a', -1)!.id).toBe('a');
  });
  it('restarts when the selection is no longer listed', () => {
    expect(stepItem(listed, 'm', 1)!.id).toBe('a');
  });
  it('has nowhere to go in an empty list', () => {
    expect(stepItem([], null, 1)).toBeNull();
  });
});

describe('unexplained items', () => {
  const mixed = [item('a', 0), item('u1', 0, 'unexplained'), item('b', 2), item('m', 2, 'moved'), item('u2', 2, 'unexplained')];
  it('come first on their own page, before its other changes', () => {
    expect(ids(listedItems(mixed, false))).toEqual(['u1', 'a', 'u2', 'b']);
    expect(ids(listedItems(mixed, true))).toEqual(['u1', 'a', 'u2', 'b', 'm']);
  });
  it('stand in the group of their page, as the keys step through them', () => {
    const groups = groupItems(listedItems(mixed, false));
    expect(groups.map((g) => [g.page, ids(g.items)])).toEqual([
      [0, ['u1', 'a']],
      [2, ['u2', 'b']],
    ]);
  });
  it('leave the order of flowing text alone, which has none', () => {
    const header: ChangeItem = { ...item('h', 3), target: 'header' };
    expect(ids(listedItems([header, item('t1', 0), item('t2', 3)], true))).toEqual(['h', 't1', 't2']);
  });
});

describe('stepFrom a page', () => {
  const listed = [item('a', 0), item('b', 2), item('c', 2), item('d', 5)];
  it('goes forward to the first item on the page shown, or after it', () => {
    expect(stepFrom(listed, onPage(2), 1)!.id).toBe('b');
    expect(stepFrom(listed, onPage(3), 1)!.id).toBe('d');
  });
  it('goes back to the last item before it', () => {
    expect(stepFrom(listed, onPage(2), -1)!.id).toBe('a');
    expect(stepFrom(listed, onPage(5), -1)!.id).toBe('c');
  });
  it('has nowhere to go past the ends', () => {
    expect(stepFrom(listed, onPage(6), 1)).toBeNull();
    expect(stepFrom(listed, onPage(0), -1)).toBeNull();
  });
});

describe('stepFrom a place in flowing text', () => {
  const at = (id: string, page: number, y: number): ChangeItem => ({ ...item(id, page), newSpans: [{ page, box: { x: 0, y, width: 50, height: 10 } }] });
  const listed = [{ ...item('h', 0), target: 'header' as const }, at('a', 0, 300), at('b', 2, 100), at('c', 2, 500), at('d', 5, 100)];
  const place = (page: number, y: number) => onPlace(listed, { page, y }, (one) => one.newSpans?.[0] ?? null);

  it('goes forward to the first item in sight, or after it', () => {
    expect(stepFrom(listed, place(2, 0), 1)!.id).toBe('b');
    // Scrolled past the first one of the page.
    expect(stepFrom(listed, place(2, 200), 1)!.id).toBe('c');
    expect(stepFrom(listed, place(3, 0), 1)!.id).toBe('d');
    expect(stepFrom(listed, place(5, 105), 1)!.id).toBe('d'); // in part in sight
    expect(stepFrom(listed, place(5, 200), 1)).toBeNull();
  });
  it('goes back to the last one before it', () => {
    expect(stepFrom(listed, place(2, 200), -1)!.id).toBe('b');
    expect(stepFrom(listed, place(2, 0), -1)!.id).toBe('a');
  });
  it('starts with the headers and footers until a change has been passed', () => {
    expect(stepFrom(listed, place(0, 0), 1)!.id).toBe('h');
    expect(stepFrom(listed, place(0, 200), 1)!.id).toBe('h');
    expect(stepFrom(listed, place(0, 400), 1)!.id).toBe('b');
    expect(nextUnreviewed(listed, null, place(1, 0))!.id).toBe('b');
    expect(nextUnreviewed(listed, null, place(6, 0))!.id).toBe('h');
  });
});

describe('groupItems', () => {
  it('groups in order and skips pages without items', () => {
    const groups = groupItems(listedItems(items, true));
    expect(groups.map((g) => [g.page, ids(g.items)])).toEqual([
      [0, ['a', 'm']],
      [2, ['b', 'c']],
    ]);
  });
});

describe('headers and footers of flowing text', () => {
  const header: ChangeItem = { ...item('h1', 0), target: 'header' };
  const footer: ChangeItem = { ...item('h2', 3), target: 'footer' };
  it('stand in a group of their own, for the file as a whole', () => {
    const groups = groupItems([header, footer, item('t1', 0), item('t2', 3)]);
    expect(groups.map((g) => [g.page, ids(g.items)])).toEqual([
      ['file', ['h1', 'h2']],
      [0, ['t1']],
      [3, ['t2']],
    ]);
  });
});

describe('the same change on several pages', () => {
  const repeated = (id: string, page: number, repeats: number[], kind: ChangeKind = 'changed'): ChangeItem => ({
    ...item(id, page, kind),
    repeats,
  });
  const mixed = [
    item('a', 0),
    repeated('r1', 0, [2, 5]),
    item('u', 2, 'unexplained'),
    item('b', 2),
    repeated('r2', 2, [5]),
    repeated('rm', 0, [1], 'moved'),
    item('d', 5),
  ];
  it('is listed first, before the pages, in the order of the Report', () => {
    expect(ids(listedItems(mixed, false))).toEqual(['r1', 'r2', 'a', 'u', 'b', 'd']);
    expect(ids(listedItems(mixed, true))).toEqual(['r1', 'r2', 'rm', 'a', 'u', 'b', 'd']);
  });
  it('stands in a group of its own', () => {
    const groups = groupItems(listedItems(mixed, false));
    expect(groups.map((g) => [g.page, ids(g.items)])).toEqual([
      ['repeated', ['r1', 'r2']],
      [0, ['a']],
      [2, ['u', 'b']],
      [5, ['d']],
    ]);
  });
  it('is before the first page for the keys that go on from the page shown', () => {
    const listed = listedItems(mixed, false);
    // On the first page nothing has been passed: the keys start at the top of the list.
    expect(stepFrom(listed, onPage(0), 1)!.id).toBe('r1');
    expect(nextUnreviewed(listed, null, onPage(0))!.id).toBe('r1');
    // Further on, they start at the top of that page, past the group.
    expect(nextUnreviewed(listed, null, onPage(2))!.id).toBe('u');
    expect(stepFrom(listed, onPage(2), 1)!.id).toBe('u');
    expect(stepFrom(listed, onPage(2), -1)!.id).toBe('a');
    expect(stepFrom(listed, onPage(0), -1)!.id).toBe('r2');
    expect(stepFrom(listed, onPage(6), 1)).toBeNull();
  });
});

describe('nextUnreviewed', () => {
  const reviewed = (id: string, page: number): ChangeItem => ({
    ...item(id, page),
    review: { status: 'approved', note: '' },
  });
  it('is the first unreviewed item after the current one', () => {
    const listed = [item('a', 0), reviewed('b', 0), item('c', 1)];
    expect(nextUnreviewed(listed, 'a')!.id).toBe('c');
  });
  it('goes round to the top when nothing is left below', () => {
    const listed = [item('a', 0), reviewed('b', 0), reviewed('c', 1)];
    expect(nextUnreviewed(listed, 'c')!.id).toBe('a');
  });
  it('passes over the items it is told to: those just marked, or about to be', () => {
    const listed = [item('a', 0), item('b', 0), item('c', 0), item('d', 1)];
    expect(nextUnreviewed(listed, 'b', undefined, new Set(['b', 'c']))!.id).toBe('d');
    expect(nextUnreviewed(listed, 'b', undefined, new Set(['b', 'c', 'd']))!.id).toBe('a');
    expect(nextUnreviewed(listed, null, undefined, new Set(['a', 'b', 'c', 'd']))).toBeNull();
  });
  it('is nothing when everything else is reviewed', () => {
    const listed = [reviewed('a', 0), item('b', 0)];
    expect(nextUnreviewed(listed, 'b')).toBeNull();
    expect(nextUnreviewed([], null)).toBeNull();
  });
  it('starts at the top without a selection', () => {
    expect(nextUnreviewed([reviewed('a', 0), item('b', 0)], null)!.id).toBe('b');
  });
  it('starts at the top of the page on screen, given one, and goes round from the end', () => {
    const listed = [item('a', 0), reviewed('b', 2), item('c', 3), item('d', 5)];
    expect(nextUnreviewed(listed, null, onPage(2))!.id).toBe('c');
    expect(nextUnreviewed(listed, null, onPage(5))!.id).toBe('d');
    expect(nextUnreviewed(listed, null, onPage(6))!.id).toBe('a');
  });
  it('goes on from the selection rather than the page, while it is listed', () => {
    const listed = [item('a', 0), item('b', 2), item('c', 3)];
    expect(nextUnreviewed(listed, 'a', onPage(3))!.id).toBe('b');
    expect(nextUnreviewed(listed, 'gone', onPage(3))!.id).toBe('c');
  });
});

describe('listRows', () => {
  it('lays the groups out as rows: a heading, then its items', () => {
    const items = [item('a', 0, 'unexplained'), item('b', 0), item('c', 0), item('d', 2)];
    const rows = listRows(groupItems(listedItems(items, true)));
    expect(rows.map((row) => (row.item ? row.item.id : `[${row.page}]`))).toEqual(['[0]', 'a', 'b', 'c', '[2]', 'd']);
    // Every row knows the heading it stands under (a heading: itself).
    expect(rows.map((row) => row.heading)).toEqual([0, 0, 0, 0, 4, 4]);
  });

  it('is empty for an empty list', () => {
    expect(listRows([])).toEqual([]);
  });

  it('says on each heading how many items of its group are not reviewed yet', () => {
    const done: ChangeItem = { ...item('b', 0), review: { status: 'rejected', note: '' } };
    const rows = listRows(groupItems([item('a', 0), done, { ...item('c', 2), review: { status: 'approved', note: '' } }]));
    expect(rows.filter((row) => row.item === null).map((row) => [row.page, row.open])).toEqual([
      [0, 1],
      [2, 0],
    ]);
  });

  it('says on each heading how many items of its group need something done', () => {
    // Six of nine readers took "Reviewed" over an item that needs action to mean that it was dealt with.
    const as = (id: string, page: number, status: ReviewStatus): ChangeItem => ({ ...item(id, page), review: { status, note: '' } });
    const rows = listRows(
      groupItems([as('a', 0, 'rejected'), as('b', 0, 'approved'), as('c', 0, 'rejected'), as('d', 2, 'dismissed'), as('e', 3, 'unreviewed')]),
    );
    expect(rows.filter((row) => row.item === null).map((row) => [row.page, row.open, row.needsAction])).toEqual([
      [0, 0, 2],
      [2, 0, 0],
      [3, 1, 0],
    ]);
  });
});

/** Rows 30 high, one under the other. */
const even = (count: number) => Array.from({ length: count + 1 }, (_, n) => 30 * n);
const at = (row: number) => ({ top: 30 * row, height: 30 });

describe('rowTops', () => {
  it('stacks the rows, each as high as it is', () => {
    const rows = listRows(groupItems([item('a', 0), item('b', 0), item('c', 2)]));
    const heightOf = ({ item: of }: { item: ChangeItem | null }) => (of ? 46 : 30);
    expect(rowTops(rows, heightOf)).toEqual([0, 30, 76, 122, 152, 198]);
    expect(rowTops([], heightOf)).toEqual([0]);
  });
});

describe('scrollToRow', () => {
  // The head is 120 high, the fixed part 200; the pane shows 560: twelve rows of 30 under the fixed part.
  const pane = (scrollTop: number) => ({ scrollTop, height: 560, head: 120, sticky: 200 });

  it('leaves the list where it is while the row is in sight', () => {
    // Scrolled to 420, rows 10 to 21 are under the fixed part, the first of them under the pinned heading.
    expect(scrollToRow(pane(420), at(11), 30)).toBeNull();
    expect(scrollToRow(pane(420), at(21), 30)).toBeNull();
    expect(scrollToRow(pane(0), at(0), 30)).toBeNull();
  });
  it('brings a row from above right under the pinned heading', () => {
    expect(scrollToRow(pane(420), at(10), 30)).toBe(390);
    expect(scrollToRow(pane(420), at(1), 30)).toBe(120);
  });
  it('brings a row from below to the bottom edge', () => {
    expect(scrollToRow(pane(420), at(22), 30)).toBe(450);
    expect(scrollToRow(pane(0), at(8), 30)).toBe(30);
  });
});

describe('scrollForFilter', () => {
  const pane = (scrollTop: number) => ({ scrollTop, height: 560, head: 120, sticky: 200 });

  it('starts a list that got shorter at its top, also with the selected item further down in it', () => {
    // A tester marked seven, the last of them still selected, and asked for those: the list stood
    // 24 px down, the first of the seven under the pinned heading, and was read as six.
    expect(scrollForFilter(pane(144.5), at(10), false, 30)).toBe(120);
    expect(scrollForFilter(pane(4000), at(60), false, 30)).toBe(120);
    expect(scrollForFilter(pane(4000), undefined, false, 30)).toBe(120);
  });
  it('keeps the selected item in sight in a list that got longer', () => {
    expect(scrollForFilter(pane(120), at(60), true, 30)).toBe(1590);
    expect(scrollForFilter(pane(1590), at(60), true, 30)).toBeNull();
    expect(scrollForFilter(pane(1590), undefined, true, 30)).toBe(120);
  });
  it('leaves the list while its head is in sight: what was just pressed would move from under the mouse', () => {
    expect(scrollForFilter(pane(0), at(60), false, 30)).toBeNull();
    expect(scrollForFilter(pane(119), at(60), true, 30)).toBeNull();
  });
});

describe('visibleRows', () => {
  it('gives the rows in sight and a few around them', () => {
    // Rows 30 high; scrolled to 300 in a pane 120 high: rows 10 to 13 show.
    expect(visibleRows({ top: 300, height: 120 }, even(1000), 5)).toEqual({ from: 5, to: 19 });
  });

  it('counts a row that is only partly in sight', () => {
    expect(visibleRows({ top: 315, height: 100 }, even(1000), 0)).toEqual({ from: 10, to: 14 });
  });

  it('stays within the list', () => {
    expect(visibleRows({ top: 0, height: 120 }, even(1000), 5)).toEqual({ from: 0, to: 9 });
    expect(visibleRows({ top: 29_900, height: 120 }, even(1000), 5)).toEqual({ from: 991, to: 1000 });
    expect(visibleRows({ top: 0, height: 600 }, even(3), 5)).toEqual({ from: 0, to: 3 });
    expect(visibleRows({ top: 0, height: 0 }, even(0), 5)).toEqual({ from: 0, to: 0 });
  });

  it('knows rows of different heights', () => {
    const tops = [0, 30, 76, 122, 152, 198];
    expect(visibleRows({ top: 0, height: 76 }, tops, 0)).toEqual({ from: 0, to: 2 });
    expect(visibleRows({ top: 75, height: 48 }, tops, 0)).toEqual({ from: 1, to: 4 });
    expect(visibleRows({ top: 76, height: 46 }, tops, 0)).toEqual({ from: 2, to: 3 });
    expect(visibleRows({ top: 400, height: 46 }, tops, 0)).toEqual({ from: 5, to: 5 });
  });
});
