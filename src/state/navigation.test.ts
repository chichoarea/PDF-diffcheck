import { describe, expect, it } from 'vitest';
import type { ChangeItem, ChangeKind } from '../core/report';
import { groupItems, listRows, listedItems, nextUnreviewed, stepFromPage, stepItem, visibleRows } from './navigation';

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

describe('stepFromPage', () => {
  const listed = [item('a', 0), item('b', 2), item('c', 2), item('d', 5)];
  it('goes forward to the first item on the page shown, or after it', () => {
    expect(stepFromPage(listed, 2, 1)!.id).toBe('b');
    expect(stepFromPage(listed, 3, 1)!.id).toBe('d');
  });
  it('goes back to the last item before it', () => {
    expect(stepFromPage(listed, 2, -1)!.id).toBe('a');
    expect(stepFromPage(listed, 5, -1)!.id).toBe('c');
  });
  it('has nowhere to go past the ends', () => {
    expect(stepFromPage(listed, 6, 1)).toBeNull();
    expect(stepFromPage(listed, 0, -1)).toBeNull();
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
    expect(stepFromPage(listed, 0, 1)!.id).toBe('r1');
    expect(nextUnreviewed(listed, null, 0)!.id).toBe('r1');
    // Further on, they start at the top of that page, past the group.
    expect(nextUnreviewed(listed, null, 2)!.id).toBe('u');
    expect(stepFromPage(listed, 2, 1)!.id).toBe('u');
    expect(stepFromPage(listed, 2, -1)!.id).toBe('a');
    expect(stepFromPage(listed, 0, -1)!.id).toBe('r2');
    expect(stepFromPage(listed, 6, 1)).toBeNull();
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
    expect(nextUnreviewed(listed, null, 2)!.id).toBe('c');
    expect(nextUnreviewed(listed, null, 5)!.id).toBe('d');
    expect(nextUnreviewed(listed, null, 6)!.id).toBe('a');
  });
  it('goes on from the selection rather than the page, while it is listed', () => {
    const listed = [item('a', 0), item('b', 2), item('c', 3)];
    expect(nextUnreviewed(listed, 'a', 3)!.id).toBe('b');
    expect(nextUnreviewed(listed, 'gone', 3)!.id).toBe('c');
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
});

describe('visibleRows', () => {
  it('gives the rows in sight and a few around them', () => {
    // Rows 30 high; scrolled to 300 in a pane 120 high: rows 10 to 13 show.
    expect(visibleRows({ top: 300, height: 120 }, 30, 1000, 5)).toEqual({ from: 5, to: 19 });
  });

  it('counts a row that is only partly in sight', () => {
    expect(visibleRows({ top: 315, height: 100 }, 30, 1000, 0)).toEqual({ from: 10, to: 14 });
  });

  it('stays within the list', () => {
    expect(visibleRows({ top: 0, height: 120 }, 30, 1000, 5)).toEqual({ from: 0, to: 9 });
    expect(visibleRows({ top: 29_900, height: 120 }, 30, 1000, 5)).toEqual({ from: 991, to: 1000 });
    expect(visibleRows({ top: 0, height: 600 }, 30, 3, 5)).toEqual({ from: 0, to: 3 });
    expect(visibleRows({ top: 0, height: 0 }, 30, 0, 5)).toEqual({ from: 0, to: 0 });
  });
});
