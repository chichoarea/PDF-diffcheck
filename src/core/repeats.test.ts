import { describe, expect, it } from 'vitest';
import type { Rect } from './geometry';
import type { RepeatParams } from './params';
import type { ChangeItem, TableWhere } from './report';
import { repeatKey, samePlace, takeRepeats, withRepeats, type RepeatIndex } from './repeats';

const box = (x: number, y: number, width = 40, height = 10): Rect => ({ x, y, width, height });

const item = (id: string, page: number, over: Partial<ChangeItem> = {}): ChangeItem => ({
  id,
  page,
  kind: 'changed',
  target: 'text',
  oldValue: '令和4年版',
  newValue: '令和7年版',
  oldBox: box(1000, 40),
  newBox: box(1000, 40),
  oldAttrs: { size: 9, angle: 0 },
  newAttrs: { size: 9, angle: 0 },
  count: 1,
  review: { status: 'unreviewed', note: '' },
  ...over,
});

const PARAMS: RepeatParams = { tolerance: 2, minPages: 3 };

/** The items of the pages in turn, as the pipeline takes them: what each page keeps, and what it says of earlier items. */
function run(pages: ChangeItem[][], params = PARAMS) {
  const index: RepeatIndex = new Map();
  const all: ChangeItem[] = [];
  const taken = pages.map((items, page) => {
    const { kept, repeated, absorbed } = takeRepeats(index, page, items, params);
    all.push(...kept);
    return { kept: kept.map((one) => one.id), repeated, absorbed };
  });
  return { taken, items: withRepeats(all, index, params) };
}

/** The same change at another place. */
const at = (id: string, page: number, x: number, y = 40) => item(id, page, { oldBox: box(x, y), newBox: box(x, y) });

describe('repeatKey', () => {
  it('is the same for the same change, wherever it is', () => {
    expect(repeatKey(item('a', 0))).toBe(repeatKey(at('b', 5, 10, 10)));
  });

  it('tells apart what changed, how, from what and to what', () => {
    const one = repeatKey(item('a', 0));
    expect(repeatKey(item('a', 0, { newValue: '令和8年版' }))).not.toBe(one);
    expect(repeatKey(item('a', 0, { oldValue: '令和3年版' }))).not.toBe(one);
    expect(repeatKey(item('a', 0, { kind: 'moved', newValue: '令和4年版' }))).not.toBe(
      repeatKey(item('a', 0, { newValue: '令和4年版' })),
    );
    // The same text drawn at another size (書式変更): only the same sizes are the same change.
    const restyled = (from: number, to: number) =>
      repeatKey(item('a', 0, { newValue: '令和4年版', oldAttrs: { size: from, angle: 0 }, newAttrs: { size: to, angle: 0 } }));
    expect(restyled(11.04, 10.56)).not.toBe(restyled(11.04, 10));
    // A note that moved, and one that is broken into lines otherwise.
    const moved = { kind: 'moved' as const, newValue: '令和4年版' };
    expect(repeatKey(item('a', 0, { ...moved, relaid: true }))).not.toBe(repeatKey(item('a', 0, moved)));
  });

  it('takes sizes and angles that differ by a rounding error as the same', () => {
    const drawn = (size: number, angle: number) =>
      repeatKey(item('a', 0, { oldAttrs: { size, angle }, newAttrs: { size, angle } }));
    expect(drawn(11.04, 0)).toBe(drawn(11.040000001, 1e-9));
  });

  it('tells the cells of a table apart by all that changed in their row', () => {
    const row = (second: string, column = ['数量']): Partial<ChangeItem> => ({
      target: 'table',
      oldAttrs: null,
      newAttrs: null,
      parts: [
        { oldValue: '1', newValue: '2', column: ['階'] },
        { oldValue: '18', newValue: second, column },
      ],
    });
    const one = repeatKey(item('a', 0, row('20')));
    expect(one).not.toBeNull();
    expect(repeatKey(item('b', 3, row('20')))).toBe(one);
    expect(repeatKey(item('b', 3, row('21')))).not.toBe(one);
    expect(repeatKey(item('b', 3, row('20', ['単価'])))).not.toBe(one);
    expect(repeatKey(item('b', 3))).not.toBe(repeatKey(item('b', 3, { target: 'table' })));
  });

  it('takes a table that moved, or is set in another type, for the same change whatever it holds', () => {
    const table: TableWhere = { caption: null, part: 'table', row: [], column: [] };
    const block = (words: string, over: Partial<ChangeItem>) =>
      repeatKey(item('a', 0, { target: 'table', table, oldValue: words, newValue: words, oldAttrs: null, newAttrs: null, ...over }));
    expect(block('図番 | A-101', { kind: 'moved' })).toBe(block('図番 | A-102', { kind: 'moved' }));
    const smaller = (size: number) => ({ oldAttrs: { size: 10, angle: 0 }, newAttrs: { size, angle: 0 } });
    expect(block('図番 | A-101', smaller(9))).toBe(block('図番 | A-102', smaller(9)));
    expect(block('図番 | A-101', smaller(9))).not.toBe(block('図番 | A-101', smaller(8)));
    // Put in or taken out, it is what it says.
    expect(block('図番 | A-101', { kind: 'added', oldValue: null })).not.toBe(block('図番 | A-102', { kind: 'added', oldValue: null }));
  });

  it('is only for text and tables: never lines, which have nothing but their place, nor 未説明, nor a whole page', () => {
    const none = { oldValue: null, newValue: null, oldAttrs: null, newAttrs: null };
    expect(repeatKey(item('a', 0, { ...none, target: 'stroke', kind: 'removed', newBox: null }))).toBeNull();
    expect(repeatKey(item('a', 0, { ...none, target: 'region', kind: 'unexplained' }))).toBeNull();
    expect(repeatKey(item('a', 0, { ...none, target: 'page', kind: 'added', oldBox: null }))).toBeNull();
  });
});

describe('samePlace', () => {
  it('is the same place where every edge of both boxes is within the tolerance', () => {
    expect(samePlace(item('a', 0), item('b', 1, { oldBox: box(1001.5, 41), newBox: box(999, 38.5) }), 2)).toBe(true);
    expect(samePlace(item('a', 0), item('b', 1, { newBox: box(1000, 43) }), 2)).toBe(false);
    expect(samePlace(item('a', 0), item('b', 1, { oldBox: box(1000, 40, 45) }), 2)).toBe(false);
  });

  it('is another place in another row or column of a table, wherever the two stand on their pages', () => {
    const cell = (row: string[], column: string[], over: Partial<TableWhere> = {}) =>
      item('a', 0, { table: { caption: '単価表', part: 'cell', row, column, ...over } });
    const one = cell(['C-1023'], ['納期']);
    expect(samePlace(one, cell(['C-1023'], ['納期']), 2)).toBe(true);
    expect(samePlace(one, cell(['D-1048'], ['納期']), 2)).toBe(false);
    expect(samePlace(one, cell(['C-1023'], ['単価']), 2)).toBe(false);
    expect(samePlace(cell([], ['納期'], { number: '3' }), cell([], ['納期'], { number: '28' }), 2)).toBe(false);
    expect(samePlace(one, cell(['C-1023'], ['納期'], { caption: '労務費' }), 2)).toBe(false);
  });

  it('is the same place in a table that has its title on one of the pages only, or was read as one on one only', () => {
    const head = (caption: string | null) =>
      item('a', 0, { table: { caption, part: 'head', row: [], column: ['単価'] } });
    expect(samePlace(head('単価表'), head(null), 2)).toBe(true);
    expect(samePlace(head('単価表'), item('b', 1), 2)).toBe(true);
  });

  it('wants the same sides: a box on one, none on the other, is not the same place', () => {
    const added = item('a', 0, { kind: 'added', oldValue: null, oldBox: null, oldAttrs: null });
    expect(samePlace(added, { ...added }, 2)).toBe(true);
    expect(samePlace(added, item('b', 1), 2)).toBe(false);
  });
});

describe('takeRepeats', () => {
  it('makes one item of the same change at the same place on three pages and more', () => {
    const other = (id: string, page: number) => item(id, page, { oldValue: '910', newValue: '1820', oldBox: box(400, 300), newBox: box(400, 300) });
    const { taken, items } = run([
      [item('p1-1', 0), other('p1-2', 0)],
      [at('p2-1', 1, 1000.4), item('p2-2', 1, { oldValue: 'A', newValue: 'B' })],
      [item('p3-1', 2)],
      [item('p4-1', 3), other('p4-2', 3)],
    ]);
    expect(taken).toEqual([
      { kept: ['p1-1', 'p1-2'], repeated: [], absorbed: [] },
      // On two pages it may be by chance: an item of each page so far.
      { kept: ['p2-1', 'p2-2'], repeated: [], absorbed: [] },
      // The third makes it what every page has: the first item is the one for them all.
      { kept: [], repeated: ['p1-1'], absorbed: [{ id: 'p2-1', into: 'p1-1' }] },
      { kept: ['p4-2'], repeated: ['p1-1'], absorbed: [] },
    ]);
    // It stays where it was first, and says what other pages it is on.
    expect(items.map((one) => [one.id, one.repeats])).toEqual([
      ['p1-1', [1, 2, 3]],
      ['p1-2', undefined],
      ['p2-2', undefined],
      ['p4-2', undefined],
    ]);
    // Those that were not taken together have no `repeats` at all, as before there were any.
    expect('repeats' in items[1]!).toBe(false);
  });

  it('leaves the same change on two pages an item on each', () => {
    const { taken, items } = run([[item('p1-1', 0)], [item('p2-1', 1)]]);
    expect(taken[1]).toEqual({ kept: ['p2-1'], repeated: [], absorbed: [] });
    expect(items.map((one) => [one.id, one.repeats])).toEqual([
      ['p1-1', undefined],
      ['p2-1', undefined],
    ]);
  });

  it('takes two pages together where that is the least asked for', () => {
    const { taken, items } = run([[item('p1-1', 0)], [item('p2-1', 1)]], { tolerance: 2, minPages: 2 });
    expect(taken[1]).toEqual({ kept: [], repeated: ['p1-1'], absorbed: [] });
    expect(items.map((one) => [one.id, one.repeats])).toEqual([['p1-1', [1]]]);
  });

  it('keeps apart the same change at another place', () => {
    const { items } = run([[item('p1-1', 0)], [at('p2-1', 1, 1000, 60)], [at('p3-1', 2, 1000, 60)]]);
    expect(items.map((one) => one.id)).toEqual(['p1-1', 'p2-1', 'p3-1']);
  });

  it('measures each page against the first, so that the place does not creep away page by page', () => {
    const { items } = run([[at('p1-1', 0, 1000)], [at('p2-1', 1, 1001.5)], [at('p3-1', 2, 1003)], [at('p4-1', 3, 1000.5)]]);
    // The third is 3 points off the first: not the same place, and it is left an item of its own page.
    expect(items.map((one) => [one.id, one.repeats])).toEqual([
      ['p1-1', [1, 3]],
      ['p3-1', undefined],
    ]);
  });

  it('takes one of a page into an earlier item, and leaves a second copy on the page as it is', () => {
    const { taken, items } = run([[item('p1-1', 0)], [item('p2-1', 1)], [item('p3-1', 2), item('p3-2', 2)]]);
    expect(taken[2]).toEqual({ kept: ['p3-2'], repeated: ['p1-1'], absorbed: [{ id: 'p2-1', into: 'p1-1' }] });
    expect(items.find((one) => one.id === 'p1-1')!.repeats).toEqual([1, 2]);
  });

  it('does not take items of one page together', () => {
    const { taken } = run([[item('p1-1', 0), item('p1-2', 0), item('p1-3', 0)]]);
    expect(taken[0]).toEqual({ kept: ['p1-1', 'p1-2', 'p1-3'], repeated: [], absorbed: [] });
  });

  it('leaves every line and every 未説明 an item of its own page', () => {
    const none = { oldValue: null, newValue: null, oldAttrs: null, newAttrs: null };
    const line = (id: string, page: number) => item(id, page, { ...none, target: 'stroke', kind: 'removed', newBox: null });
    const region = (id: string, page: number) => item(id, page, { ...none, target: 'region', kind: 'unexplained' });
    const { items } = run([0, 1, 2].map((page) => [line(`p${page + 1}-1`, page), region(`p${page + 1}-2`, page)]));
    expect(items).toHaveLength(6);
    expect(items.every((one) => one.repeats === undefined)).toBe(true);
  });
});
