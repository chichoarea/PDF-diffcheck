import { describe, expect, it } from 'vitest';
import { countParts, eachItsOwn, sameChange, tallyChanges } from './alike';
import type { ChangeItem } from './report';

let made = 0;
const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: `p1-${++made}`,
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: '910',
  newValue: '1820',
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});

/** How many items each different change has. */
const counts = (items: ChangeItem[]) => tallyChanges(items).map((change) => change.items.length);

describe('tallyChanges', () => {
  it('puts together the items that say the same change, wherever each is', () => {
    const steel = { oldValue: 'Q235B', newValue: 'Q355B' };
    const table = (row: string) => ({ caption: null, part: 'cell' as const, row: [row], column: ['Steel'] });
    const items = [
      item({ ...steel, table: table('Rib') }),
      item({ oldValue: '2', newValue: '4' }),
      item({ ...steel, table: table('Plate'), page: 3 }),
      item({ ...steel, repeats: [4, 5] }),
    ];
    const [first, second] = tallyChanges(items);
    expect(first!.items).toEqual([items[0], items[2], items[3]]);
    expect(second!.items).toEqual([items[1]]);
  });

  it('gives the most frequent first, then as they come', () => {
    const a = { oldValue: 'a', newValue: 'A' };
    const b = { oldValue: 'b', newValue: 'B' };
    const c = { oldValue: 'c', newValue: 'C' };
    expect(tallyChanges([item(a), item(b), item(c), item(b)]).map((change) => change.items[0]!.oldValue)).toEqual(['b', 'a', 'c']);
  });

  it('tells what was put in from what was taken out, and one changed value from another', () => {
    expect(
      counts([
        item({ kind: 'added', oldValue: null, newValue: 'x' }),
        item({ kind: 'removed', oldValue: 'x', newValue: null }),
        item({ kind: 'moved', oldValue: 'x', newValue: 'x' }),
        item({ oldValue: 'x', newValue: 'y' }),
        item({ oldValue: 'x', newValue: 'z' }),
      ]),
    ).toEqual([1, 1, 1, 1, 1]);
  });

  it('takes text that only looks different by from what to what, not by its words', () => {
    const size = (from: number, to: number, text: string) =>
      item({ oldValue: text, newValue: text, oldAttrs: { size: from, angle: 0 }, newAttrs: { size: to, angle: 0 } });
    // 9.4 to 8.8 points beside many of 8.4 to 8 is worth a look: a change of its own.
    expect(counts([size(8.4, 8, '1,096'), size(8.4, 8, '△124'), size(9.4, 8.8, '1,096')])).toEqual([2, 1]);
  });

  it('goes by each change of a sentence, once: a word replaced twice in it is the same change', () => {
    const part = (oldValue: string, newValue: string) => ({ oldValue, newValue });
    const renamed = part('Supplier', 'Contractor');
    const items = [
      // The only change of its sentence: such an item has no parts, its values are the change.
      item({ ...renamed }),
      item({ ...renamed, count: 2, parts: [renamed, renamed] }),
      item({ ...renamed, count: 2, parts: [renamed, part('30', '45')] }),
    ];
    expect(tallyChanges(items).map((change) => change.items)).toEqual([[items[0], items[1]], [items[2]]]);
    expect(sameChange(items[1]!, items)).toEqual([items[0], items[1]]);
  });

  it('tells a row that was put in from the same words put in as text', () => {
    const cell = { oldValue: null, newValue: '最新' };
    const added = { kind: 'added' as const, ...cell };
    const row = { caption: null, part: 'row' as const, row: ['最新'], column: [] };
    expect(counts([item(added), item({ ...added, target: 'table', table: row, parts: [cell] })])).toEqual([1, 1]);
  });

  it('tells a note that is only broken into lines otherwise from the same words gone elsewhere', () => {
    const moved = { kind: 'moved' as const, oldValue: '注1', newValue: '注1' };
    expect(counts([item(moved), item({ ...moved, relaid: true }), item(moved)])).toEqual([2, 1]);
  });

  it('takes text that moved by its words, and by what changed in it on the way', () => {
    const moved = { kind: 'moved' as const, oldValue: '第5条', newValue: '第5条' };
    const onTheWay = [{ oldValue: '甲', newValue: '乙' }];
    expect(
      counts([
        item(moved),
        item(moved),
        item({ ...moved, parts: onTheWay }),
        item({ ...moved, oldValue: '第6条', newValue: '第6条', parts: onTheWay }),
        item({ ...onTheWay[0] }),
      ]),
    ).toEqual([2, 1, 1, 1]);
  });

  it('takes lines, pages and what is left unexplained by their kind', () => {
    const lines = (kind: 'added' | 'removed', count: number) => item({ kind, target: 'stroke', oldValue: null, newValue: null, count });
    expect(
      counts([
        lines('added', 75),
        lines('added', 1),
        lines('removed', 74),
        item({ kind: 'unexplained', target: 'region', oldValue: null, newValue: null }),
        item({ kind: 'unexplained', target: 'region', oldValue: null, newValue: null }),
        item({ kind: 'added', target: 'page', oldValue: null, newValue: null }),
      ]),
    ).toEqual([2, 2, 1, 1]);
  });
});

describe('marks of the legend', () => {
  const mark = (old: string[] | null, now: string[] | null, more: ChangeItem['known'] = {}) =>
    item({ kind: old === null ? 'added' : now === null ? 'removed' : 'changed', target: 'stroke', oldValue: null, newValue: null, known: { mark: { old, new: now }, ...more } });

  it('are the same change where the same one was put in, taken out or put in the place of the same other', () => {
    const items = [mark(null, ['煙感知器']), mark(null, ['熱感知器']), mark(null, ['煙感知器']), mark(['煙感知器'], null), mark(['煙感知器'], ['煙感知器'], { turn: 90 }), mark(['煙感知器'], ['煙感知器'], { turn: 180 })];
    expect(counts(items)).toEqual([2, 1, 1, 1, 1]);
    expect(eachItsOwn(tallyChanges(items)[0]!)).toBe(false);
    expect(sameChange(items[0]!, items)).toEqual([items[0], items[2]]);
  });

  it('are not where only the letter changed, and it stands for something else', () => {
    const letter = (mark?: { old: string[]; new: string[] }) => item({ oldValue: 'S', newValue: 'H', ...(mark ? { known: { mark } } : {}) });
    expect(counts([letter(), letter({ old: ['煙感知器'], new: ['熱感知器'] }), letter({ old: ['煙感知器'], new: ['熱感知器'] })])).toEqual([2, 1]);
  });
});

describe('eachItsOwn', () => {
  const lines = () => item({ kind: 'changed', target: 'stroke', oldValue: null, newValue: null });

  it('is so for several lines counted together: a door turned and a wall moved are not one change', () => {
    const [change] = tallyChanges([lines(), lines(), lines()]);
    expect(eachItsOwn(change!)).toBe(true);
  });

  it('is so for pages and for what is left unexplained as well', () => {
    const page = () => item({ kind: 'added', target: 'page', oldValue: null, newValue: null });
    const region = () => item({ kind: 'unexplained', target: 'region', oldValue: null, newValue: null });
    expect(tallyChanges([page(), page(), region(), region()]).map(eachItsOwn)).toEqual([true, true]);
  });

  it('is not so for a single one, nor for the same words changed in several places', () => {
    expect(tallyChanges([lines(), item({}), item({})]).map(eachItsOwn)).toEqual([false, false]);
  });
});

describe('sameChange', () => {
  const renamed = { oldValue: 'Supplier', newValue: 'Contractor' };

  it('gives the items that say the same change as one of them, it too, in their order', () => {
    const items = [item(renamed), item({ oldValue: '30', newValue: '45' }), item({ ...renamed, page: 2 }), item(renamed)];
    expect(sameChange(items[2]!, items)).toEqual([items[0], items[2], items[3]]);
    expect(sameChange(items[1]!, items)).toEqual([items[1]]);
  });

  it('goes by what changed, not by the verdict given', () => {
    const approved = item({ ...renamed, review: { status: 'approved', note: 'ok' } });
    const open = item(renamed);
    expect(sameChange(open, [approved, open])).toEqual([approved, open]);
  });

  it('is nothing for what has no words to be the same by: two lines put in are two changes', () => {
    const lines = item({ kind: 'added', target: 'stroke', oldValue: null, newValue: null });
    const region = item({ kind: 'unexplained', target: 'region', oldValue: null, newValue: null });
    const page = item({ kind: 'added', target: 'page', oldValue: null, newValue: null });
    for (const one of [lines, region, page]) expect(sameChange(one, [one, { ...one, id: 'other' }])).toEqual([]);
  });
});

describe('countParts', () => {
  const part = (oldValue: string | null, newValue: string | null) => ({ oldValue, newValue });
  const name = part('Supplier', 'Contractor');
  const days = part('30', '14');

  it('counts the items a change is in, alone or beside others', () => {
    const often = countParts([
      item({ ...name }),
      item({ ...name, count: 2, parts: [name, days] }),
      item({ ...name, count: 3, parts: [name, name, part(null, 'promptly')] }),
    ]);
    expect(often(name)).toBe(3);
    expect(often(days)).toBe(1);
    expect(often(part(null, 'promptly'))).toBe(1);
    expect(often(part('promptly', null))).toBe(0);
  });
});
