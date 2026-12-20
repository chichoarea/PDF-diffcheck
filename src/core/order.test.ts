import { describe, expect, it } from 'vitest';
import { itemNumbers, numberOrder, reviewOrder } from './order';
import type { ChangeItem, ChangeKind } from './report';

const item = (id: string, page: number, kind: ChangeKind = 'changed', repeats?: number[]): ChangeItem => ({
  id,
  page,
  kind,
  target: kind === 'unexplained' ? 'region' : 'text',
  count: 1,
  oldValue: 'a',
  newValue: 'b',
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  ...(repeats && { repeats }),
  review: { status: 'unreviewed', note: '' },
});

const ids = (list: readonly ChangeItem[]) => list.map((it) => it.id);

describe('reviewOrder', () => {
  it('puts the same change on several pages first, then each page with 未説明 first, moves where they are', () => {
    const items = [
      item('a', 0),
      item('r1', 0, 'changed', [2, 5]),
      item('m', 0, 'moved'),
      item('b', 2),
      item('u', 2, 'unexplained'),
      item('r2', 2, 'changed', [5]),
      item('d', 5),
    ];
    expect(ids(reviewOrder(items))).toEqual(['r1', 'r2', 'a', 'm', 'u', 'b', 'd']);
  });

  it('leaves the order of flowing text alone, which has neither', () => {
    const header: ChangeItem = { ...item('h', 3), target: 'header' };
    expect(ids(reviewOrder([header, item('t1', 0), item('t2', 3)]))).toEqual(['h', 't1', 't2']);
  });
});

describe('itemNumbers', () => {
  it('numbers the items from 1 in the order they are reviewed', () => {
    const numbers = itemNumbers([item('a', 0), item('u', 0, 'unexplained'), item('b', 1)], 'fixed');
    expect([...numbers]).toEqual([
      ['u', 1],
      ['a', 2],
      ['b', 3],
    ]);
  });

  it('numbers 移動のみ after all the rest: what the list shows with them folded runs 1, 2, 3… without a gap', () => {
    const numbers = itemNumbers(
      [item('a', 0), item('m', 0, 'moved'), item('u', 1, 'unexplained'), item('n', 1, 'moved'), item('b', 1)],
      'fixed',
    );
    expect([...numbers]).toEqual([
      ['a', 1],
      ['u', 2],
      ['b', 3],
      ['m', 4],
      ['n', 5],
    ]);
  });

  it('gives an item the same number whatever is folded away or narrowed out: it numbers all of them', () => {
    const items = [item('a', 0), item('m', 0, 'moved'), item('b', 1)];
    expect(itemNumbers(items, 'fixed').get('m')).toBe(3);
  });

  it('keeps the order of the list in flowing text, where moved text is listed with the rest', () => {
    const numbers = itemNumbers([item('a', 0), item('m', 0, 'moved'), item('b', 1)], 'flow');
    expect([...numbers]).toEqual([
      ['a', 1],
      ['m', 2],
      ['b', 3],
    ]);
  });
});

describe('numberOrder', () => {
  it('is the order of the numbers: the list, with 移動のみ last', () => {
    const items = [item('m', 0, 'moved'), item('a', 0), item('b', 1)];
    expect(numberOrder(items, 'fixed').map((one) => one.id)).toEqual(['a', 'b', 'm']);
    expect(numberOrder(items, 'flow').map((one) => one.id)).toEqual(['m', 'a', 'b']);
  });
});
