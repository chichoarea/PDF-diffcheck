import { describe, expect, it } from 'vitest';
import type { ChangeItem, ChangeKind, ChangeTarget, ReviewStatus } from '../core/report';
import {
  NO_FILTER,
  facetCounts,
  filterItems,
  hasNumberChange,
  isFiltered,
  searchKey,
  type ListFilter,
  type Searchable,
} from './listFilter';

const item = (
  id: string,
  kind: ChangeKind,
  text: string,
  more: {
    target?: ChangeTarget;
    status?: ReviewStatus;
    note?: string;
    parts?: ChangeItem['parts'];
    old?: string;
    renumbered?: true;
  } = {},
): ChangeItem => ({
  id,
  page: 0,
  kind,
  target: more.target ?? (kind === 'unexplained' ? 'region' : 'text'),
  count: 1,
  oldValue: more.old ?? null,
  newValue: text,
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  ...(more.parts && { parts: more.parts }),
  ...(more.renumbered && { renumbered: true }),
  review: { status: more.status ?? 'unreviewed', note: more.note ?? '' },
});

const items = [
  item('u', 'unexplained', '未説明の差分'),
  item('a', 'added', '防水層の施工', { status: 'approved' }),
  item('b', 'removed', 'Ｍ１０ ボルト', { status: 'rejected', note: '要確認' }),
  item('c', 'changed', '910 → 1820'),
  item('d', 'changed', '防 水 シート', { note: '  ' }),
  item('m', 'moved', '防水層の施工'),
  item('s', 'added', '線分 4本 追加', { target: 'stroke' }),
  item('p', 'removed', 'ページ削除', { target: 'page', status: 'approved', note: '差し替え' }),
];
// What the list writes of each item stands in for its words here; its number is its place, from 1.
const search: Searchable = {
  keyOf: (it) => searchKey(it.newValue ?? ''),
  numberOf: (it) => items.indexOf(it) + 1,
};
const ids = (list: readonly ChangeItem[]) => list.map((it) => it.id);
const only = (filter: Partial<ListFilter>): ListFilter => ({ ...NO_FILTER, ...filter });

describe('searchKey', () => {
  it('takes full-width and half-width forms, and capitals, alike', () => {
    expect(searchKey('Ｍ１０ ボルト')).toBe(searchKey('m10ボルト'));
    expect(searchKey('ｱｽﾌｧﾙﾄ')).toBe(searchKey('アスファルト'));
  });

  it('takes every dash alike: the list writes 3–4轴, a keyboard has 3-4轴', () => {
    for (const typed of ['3-4轴', '3−4轴', '3—4轴', '3~4轴', '３～４轴', '3〜4轴', '3ー4轴']) expect(searchKey(typed), typed).toBe(searchKey('3–4轴'));
    // A long vowel is no dash.
    expect(searchKey('サーバー室')).toBe('サーバー室');
  });

  it('leaves out white space, which a PDF puts between the letters of a word', () => {
    expect(searchKey('防 水\tシート')).toBe('防水シート');
  });
});

describe('filterItems', () => {
  it('lets everything through, as it is, where nothing is asked for', () => {
    expect(filterItems(items, NO_FILTER, search)).toBe(items);
    expect(filterItems(items, only({ query: '  ' }), search)).toBe(items);
    expect(isFiltered(only({ query: ' ' }))).toBe(false);
  });

  it('keeps one kind of change, in the order of the list', () => {
    expect(ids(filterItems(items, only({ kind: 'changed' }), search))).toEqual(['c', 'd']);
    expect(isFiltered(only({ kind: 'changed' }))).toBe(true);
  });

  it('keeps 未説明 alone, where that is asked for', () => {
    expect(ids(filterItems(items, only({ kind: 'unexplained' }), search))).toEqual(['u']);
  });

  it('counts text that moved and was changed on the way as a change, and as a move', () => {
    const moved = item('mc', 'moved', 'Within six days.', { parts: [{ oldValue: 'three', newValue: 'six' }] });
    const list = [item('c', 'changed', 'x'), moved, item('m', 'moved', 'y')];
    expect(ids(filterItems(list, only({ kind: 'changed' }), search))).toEqual(['c', 'mc']);
    expect(ids(filterItems(list, only({ kind: 'moved' }), search))).toEqual(['mc', 'm']);
  });

  it('keeps one kind of thing that changed: text, line segments, whole pages', () => {
    expect(ids(filterItems(items, only({ target: 'stroke' }), search))).toEqual(['s']);
    expect(ids(filterItems(items, only({ target: 'page' }), search))).toEqual(['p']);
    expect(ids(filterItems(items, only({ target: 'text' }), search))).toEqual(['a', 'b', 'c', 'd', 'm']);
    expect(isFiltered(only({ target: 'text' }))).toBe(true);
  });

  it('keeps the changes in tables apart from the rest of the text, page by page and in flowing text', () => {
    const where = { caption: null, part: 'cell' as const, row: ['71 A 1'], column: ['数量'] };
    const inTable = { ...item('t', 'changed', '0.39 → 0.4'), table: where };
    const cells = { ...item('x', 'changed', '0.39 → 0.4', { target: 'table' }), table: where };
    const header = item('h', 'changed', '令和5年 → 令和6年', { target: 'header' });
    const all = [...items, inTable, cells, header];
    expect(ids(filterItems(all, only({ target: 'table' }), search))).toEqual(['t', 'x']);
    expect(ids(filterItems(all, only({ target: 'text' }), search))).toEqual(['a', 'b', 'c', 'd', 'm', 'h']);
    expect(facetCounts(all, NO_FILTER, search).target).toEqual({ text: 6, table: 2, stroke: 1, page: 1 });
  });

  it('keeps what is still open, or what was given a verdict, or what has a note', () => {
    expect(ids(filterItems(items, only({ status: 'unreviewed' }), search))).toEqual(['u', 'c', 'd', 'm', 's']);
    expect(ids(filterItems(items, only({ status: 'rejected' }), search))).toEqual(['b']);
    expect(ids(filterItems(items, only({ status: 'approved' }), search))).toEqual(['a', 'p']);
    // A note of nothing but spaces is no note.
    expect(ids(filterItems(items, only({ status: 'noted' }), search))).toEqual(['b', 'p']);
    expect(isFiltered(only({ status: 'noted' }))).toBe(true);
  });

  it('keeps the items whose words hold what is searched for, however it was typed', () => {
    expect(ids(filterItems(items, only({ query: '防水' }), search))).toEqual(['a', 'd', 'm']);
    expect(ids(filterItems(items, only({ query: 'm10' }), search))).toEqual(['b']);
    expect(ids(filterItems(items, only({ query: '１８２０' }), search))).toEqual(['c']);
  });

  it('finds an item by its number, written as #4 (or ＃４)', () => {
    expect(ids(filterItems(items, only({ query: '#4' }), search))).toEqual(['c']);
    expect(ids(filterItems(items, only({ query: '＃４' }), search))).toEqual(['c']);
    // A number on its own is looked for in the words: 4 is in 線分 4本.
    expect(ids(filterItems(items, only({ query: '4' }), search))).toEqual(['s']);
  });

  it('finds no item by number while there are no numbers yet, only the words', () => {
    expect(filterItems(items, only({ query: '#4' }), { keyOf: search.keyOf })).toEqual([]);
  });

  it('keeps in its place an item that was let through and is being marked, whatever it is by now', () => {
    const open = only({ status: 'unreviewed' });
    expect(ids(filterItems(items, open, search, new Set(['b'])))).toEqual(['u', 'b', 'c', 'd', 'm', 's']);
    expect(filterItems(items, NO_FILTER, search, new Set(['b']))).toBe(items);
  });

  it('keeps what passes everything that is asked for', () => {
    expect(ids(filterItems(items, only({ kind: 'added', query: '防水' }), search))).toEqual(['a']);
    expect(filterItems(items, only({ kind: 'removed', query: '防水' }), search)).toEqual([]);
    expect(ids(filterItems(items, only({ kind: 'added', status: 'unreviewed' }), search))).toEqual(['s']);
    expect(ids(filterItems(items, only({ target: 'text', status: 'noted' }), search))).toEqual(['b']);
  });
});

describe('hasNumberChange', () => {
  const changed = (old: string, now: string, more: Parameters<typeof item>[3] = {}) =>
    hasNumberChange(item('x', 'changed', now, { old, ...more }));

  it('finds a number that changed, came in or went out', () => {
    expect(changed('910', '1820')).toBe(true);
    expect(hasNumberChange(item('x', 'added', 'Ｍ１０ ボルト'))).toBe(true);
    expect(hasNumberChange(item('x', 'removed', '', { old: '(1) OJ L 201, 31.7.2002, p. 37.' }))).toBe(true);
  });

  it('does not find one where the words changed around the same numbers', () => {
    expect(changed('30日以内に請求書', '30日以内に明細書')).toBe(false);
    expect(hasNumberChange(item('x', 'added', '防水層の施工'))).toBe(false);
    expect(hasNumberChange(item('x', 'moved', '第3条の規定', { old: '第3条の規定' }))).toBe(false);
  });

  it('looks at each place that changed in a sentence, not at the whole sentence', () => {
    const parts = [{ oldValue: 'invoice', newValue: 'statement' }];
    expect(changed('within 30 days of the invoice', 'within 30 days of the statement', { parts })).toBe(false);
    expect(changed('x', 'y', { parts: [...parts, { oldValue: '30', newValue: '60' }] })).toBe(true);
  });

  it('reads a sign as part of its number, and a full stop after it as not', () => {
    expect(changed('△13.1', '13.1')).toBe(true);
    expect(changed('within 30.', 'within 30')).toBe(false);
  });

  it('reads numbers written in English words', () => {
    expect(hasNumberChange(item('x', 'moved', 'x', { parts: [{ oldValue: 'three', newValue: 'six' }] }))).toBe(true);
    expect(changed('Thirty days', 'thirty days')).toBe(false);
    expect(changed('someone', 'everyone')).toBe(false);
  });

  it('leaves out a list numbered anew: the numbers moved up, nothing was changed', () => {
    expect(changed('(4)–(10)', '(3)–(9)', { renumbered: true })).toBe(false);
  });
});

describe('filterItems with numbers', () => {
  it('keeps the items where a number changed, with what else is asked for', () => {
    expect(ids(filterItems(items, only({ numbers: true }), search))).toEqual(['b', 'c', 's']);
    expect(ids(filterItems(items, only({ numbers: true, target: 'text' }), search))).toEqual(['b', 'c']);
    expect(isFiltered(only({ numbers: true }))).toBe(true);
  });
});

describe('facetCounts', () => {
  it('counts each kind, each kind of thing and each state', () => {
    const counts = facetCounts(items, NO_FILTER, search);
    expect(counts.kind).toEqual({ added: 2, removed: 2, changed: 2, moved: 1, unexplained: 1 });
    expect(counts.target).toEqual({ text: 5, table: 0, stroke: 1, page: 1 });
    expect(counts.status).toEqual({ unreviewed: 5, approved: 2, rejected: 1, dismissed: 0, noted: 2 });
    expect(counts.found).toBe(8);
  });

  it('counts each among what the rest of the filter lets through: what pressing it would show', () => {
    const counts = facetCounts(items, only({ status: 'unreviewed', target: 'text' }), search);
    // The kinds of what is open and is text…
    expect(counts.kind).toEqual({ added: 0, removed: 0, changed: 2, moved: 1, unexplained: 0 });
    // …the kinds of thing among what is open…
    expect(counts.target).toEqual({ text: 3, table: 0, stroke: 1, page: 0 });
    // …and the states of the text.
    expect(counts.status).toEqual({ unreviewed: 3, approved: 1, rejected: 1, dismissed: 0, noted: 1 });
  });

  it('counts text that moved and was changed as a change too', () => {
    const moved = item('mc', 'moved', 'x', { parts: [{ oldValue: 'a', newValue: 'b' }] });
    expect(facetCounts([moved], NO_FILTER, search).kind).toMatchObject({ changed: 1, moved: 1 });
  });

  it('counts the items with a number changed among what the rest lets through, and the rest among those', () => {
    expect(facetCounts(items, NO_FILTER, search).numbers).toBe(3);
    expect(facetCounts(items, only({ target: 'text' }), search).numbers).toBe(2);
    const counts = facetCounts(items, only({ numbers: true }), search);
    expect(counts.kind).toEqual({ added: 1, removed: 1, changed: 1, moved: 0, unexplained: 0 });
    expect(counts.target).toEqual({ text: 2, table: 0, stroke: 1, page: 0 });
  });

  it('says how many items the words alone find, whatever else is asked for', () => {
    expect(facetCounts(items, only({ query: '防水', kind: 'removed' }), search).found).toBe(3);
    expect(facetCounts(items, only({ query: 'どこにもない' }), search).found).toBe(0);
  });
});
