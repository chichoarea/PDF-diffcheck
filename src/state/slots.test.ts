import { describe, expect, it } from 'vitest';
import { bothReady, initialSlots, orderingSlotsReducer, planDrop, slotsReducer, type SlotsState } from './slots';

type Doc = { id: string };

const start = (s: SlotsState<Doc>, slot: 0 | 1, loadId: number, name: string) =>
  slotsReducer(s, { type: 'start', slot, loadId, name });

describe('planDrop', () => {
  it('puts the first file in 旧 and the second in 新', () => {
    expect(planDrop(initialSlots<Doc>(), 2)).toEqual([0, 1]);
  });

  it('puts a single file in 旧 first', () => {
    expect(planDrop(initialSlots<Doc>(), 1)).toEqual([0]);
  });

  it('fills the remaining slot on a later drop', () => {
    const s = start(initialSlots<Doc>(), 0, 1, 'a.pdf');
    expect(planDrop(s, 1)).toEqual([1]);
  });

  it('takes none of the files where there are more than free slots: which two to compare is not guessed', () => {
    expect(planDrop(initialSlots<Doc>(), 3)).toBeNull();
    const one = start(initialSlots<Doc>(), 0, 1, 'a.pdf');
    expect(planDrop(one, 2)).toBeNull();
    const s = start(one, 1, 2, 'b.pdf');
    expect(planDrop(s, 1)).toBeNull();
  });

  it('reuses a slot whose file failed to open', () => {
    let s = start(start(initialSlots<Doc>(), 0, 1, 'bad.pdf'), 1, 2, 'b.pdf');
    s = slotsReducer(s, { type: 'failed', loadId: 1, reason: 'corrupt' });
    expect(planDrop(s, 1)).toEqual([0]);
  });
});

describe('slotsReducer', () => {
  it('moves a slot from loading to ready', () => {
    let s = start(initialSlots<Doc>(), 0, 1, 'a.pdf');
    expect(s.slots[0]).toEqual({ status: 'loading', loadId: 1, name: 'a.pdf' });
    s = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'A' } });
    expect(s.slots[0]).toEqual({ status: 'ready', loadId: 1, name: 'a.pdf', doc: { id: 'A' } });
    expect(s.slots[1]).toEqual({ status: 'empty' });
  });

  it('shows the reason in the slot that failed and leaves the other alone', () => {
    let s = start(start(initialSlots<Doc>(), 0, 1, 'a.pdf'), 1, 2, 'locked.pdf');
    s = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'A' } });
    s = slotsReducer(s, { type: 'failed', loadId: 2, reason: 'encrypted' });
    expect(s.slots[0].status).toBe('ready');
    expect(s.slots[1]).toEqual({ status: 'error', loadId: 2, name: 'locked.pdf', reason: 'encrypted' });
  });

  it('drops a result that arrives for a load that was replaced', () => {
    let s = start(initialSlots<Doc>(), 0, 1, 'bad.pdf');
    s = slotsReducer(s, { type: 'failed', loadId: 1, reason: 'corrupt' });
    s = start(s, 0, 2, 'good.pdf');
    const after = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'stale' } });
    expect(after).toBe(s);
  });

  it('swaps 旧 and 新, and a pending load still lands in its own file', () => {
    let s = start(start(initialSlots<Doc>(), 0, 1, 'a.pdf'), 1, 2, 'b.pdf');
    s = slotsReducer(s, { type: 'swap' });
    expect(s.slots.map((x) => (x.status === 'empty' ? null : x.name))).toEqual(['b.pdf', 'a.pdf']);
    s = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'A' } });
    expect(s.slots[1]).toMatchObject({ status: 'ready', name: 'a.pdf', doc: { id: 'A' } });
  });

  it('swaps a single file into the other slot', () => {
    let s = start(initialSlots<Doc>(), 0, 1, 'a.pdf');
    s = slotsReducer(s, { type: 'swap' });
    expect(s.slots[0]).toEqual({ status: 'empty' });
    expect(s.slots[1]).toMatchObject({ name: 'a.pdf' });
    expect(planDrop(s, 1)).toEqual([0]);
  });
});

describe('two files dropped together', () => {
  // Stands in for the dates the files give: the larger `made`, the newer.
  type Dated = { made: number };
  const reduce = orderingSlotsReducer<Dated>((first, second) => (first.doc.made > second.doc.made ? 'dates' : null));
  const names = (s: SlotsState<Dated>) => s.slots.map((slot) => (slot.status === 'empty' ? null : slot.name));
  const dropTwo = (first: string, second: string) => {
    let s = reduce(initialSlots<Dated>(), { type: 'start', slot: 0, loadId: 1, name: first, together: 1 });
    s = reduce(s, { type: 'start', slot: 1, loadId: 2, name: second, together: 1 });
    return s;
  };

  it('puts the older one in 旧 once both are open, where the files say which is older', () => {
    let s = dropTwo('r7.pdf', 'r4.pdf');
    s = reduce(s, { type: 'loaded', loadId: 1, doc: { made: 7 } });
    // Nothing is decided while one of them is still opening.
    expect(names(s)).toEqual(['r7.pdf', 'r4.pdf']);
    s = reduce(s, { type: 'loaded', loadId: 2, doc: { made: 4 } });
    expect(names(s)).toEqual(['r4.pdf', 'r7.pdf']);
    expect(bothReady(s)?.map((slot) => slot.doc.made)).toEqual([4, 7]);
    // …and says why, for the page to say so.
    expect(s.ordered).toBe('dates');
  });

  it('says nothing of an order it did not change', () => {
    let s = dropTwo('r4.pdf', 'r7.pdf');
    s = reduce(s, { type: 'loaded', loadId: 1, doc: { made: 4 } });
    s = reduce(s, { type: 'loaded', loadId: 2, doc: { made: 7 } });
    expect(s.ordered).toBeUndefined();
  });

  it('forgets why once the files are swapped by hand, or taken out', () => {
    let s = dropTwo('r7.pdf', 'r4.pdf');
    s = reduce(s, { type: 'loaded', loadId: 1, doc: { made: 7 } });
    s = reduce(s, { type: 'loaded', loadId: 2, doc: { made: 4 } });
    expect(reduce(s, { type: 'swap' }).ordered).toBeUndefined();
    expect(reduce(s, { type: 'remove', slot: 0 }).ordered).toBeUndefined();
  });

  it('decides the same in whichever order the two finish opening', () => {
    let s = dropTwo('r7.pdf', 'r4.pdf');
    s = reduce(s, { type: 'loaded', loadId: 2, doc: { made: 4 } });
    s = reduce(s, { type: 'loaded', loadId: 1, doc: { made: 7 } });
    expect(names(s)).toEqual(['r4.pdf', 'r7.pdf']);
  });

  it('keeps the order they came in where the files do not say otherwise', () => {
    let s = dropTwo('r4.pdf', 'r7.pdf');
    s = reduce(s, { type: 'loaded', loadId: 1, doc: { made: 4 } });
    s = reduce(s, { type: 'loaded', loadId: 2, doc: { made: 7 } });
    expect(names(s)).toEqual(['r4.pdf', 'r7.pdf']);
  });

  it('leaves files dropped one at a time where they were put', () => {
    let s = reduce(initialSlots<Dated>(), { type: 'start', slot: 0, loadId: 1, name: 'r7.pdf' });
    s = reduce(s, { type: 'loaded', loadId: 1, doc: { made: 7 } });
    s = reduce(s, { type: 'start', slot: 1, loadId: 2, name: 'r4.pdf' });
    s = reduce(s, { type: 'loaded', loadId: 2, doc: { made: 4 } });
    expect(names(s)).toEqual(['r7.pdf', 'r4.pdf']);
  });

  it('leaves alone a file dropped later in place of one that did not open', () => {
    let s = dropTwo('broken.pdf', 'r4.pdf');
    s = reduce(s, { type: 'failed', loadId: 1, reason: 'corrupt' });
    s = reduce(s, { type: 'loaded', loadId: 2, doc: { made: 4 } });
    s = reduce(s, { type: 'start', slot: 0, loadId: 3, name: 'r7.pdf' });
    s = reduce(s, { type: 'loaded', loadId: 3, doc: { made: 7 } });
    expect(names(s)).toEqual(['r7.pdf', 'r4.pdf']);
  });
});

describe('clear', () => {
  it('empties both slots, for a new comparison', () => {
    let s = start(start(initialSlots<Doc>(), 0, 1, 'a.pdf'), 1, 2, 'b.pdf');
    s = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'A' } });
    s = slotsReducer(s, { type: 'loaded', loadId: 2, doc: { id: 'B' } });
    s = slotsReducer(s, { type: 'clear' });
    expect(s).toEqual(initialSlots<Doc>());
    expect(planDrop(s, 2)).toEqual([0, 1]);
  });

  it('drops a file that finishes loading afterwards', () => {
    let s = start(initialSlots<Doc>(), 0, 1, 'a.pdf');
    s = slotsReducer(s, { type: 'clear' });
    s = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'A' } });
    expect(s).toEqual(initialSlots<Doc>());
  });
});

describe('remove', () => {
  it('takes the file out of its slot and leaves the other alone; the next file goes there', () => {
    let s = start(initialSlots<Doc>(), 0, 1, 'wrong.pdf');
    s = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'W' } });
    s = slotsReducer(s, { type: 'remove', slot: 0 });
    expect(s.slots[0]).toEqual({ status: 'empty' });
    expect(planDrop(s, 1)).toEqual([0]);
  });

  it('keeps the file of the other slot where it is', () => {
    let s = start(start(initialSlots<Doc>(), 0, 1, 'a.pdf'), 1, 2, 'b.pdf');
    s = slotsReducer(s, { type: 'loaded', loadId: 2, doc: { id: 'B' } });
    s = slotsReducer(s, { type: 'remove', slot: 0 });
    expect(s.slots[1]).toMatchObject({ status: 'ready', name: 'b.pdf' });
    expect(planDrop(s, 1)).toEqual([0]);
  });

  it('drops a file that finishes loading after it was taken out', () => {
    let s = start(initialSlots<Doc>(), 1, 1, 'a.pdf');
    s = slotsReducer(s, { type: 'remove', slot: 1 });
    s = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'A' } });
    expect(s).toEqual(initialSlots<Doc>());
  });
});

describe('bothReady', () => {
  it('is true only when both documents are open', () => {
    let s = start(start(initialSlots<Doc>(), 0, 1, 'a.pdf'), 1, 2, 'b.pdf');
    expect(bothReady(s)).toBeNull();
    s = slotsReducer(s, { type: 'loaded', loadId: 1, doc: { id: 'A' } });
    expect(bothReady(s)).toBeNull();
    s = slotsReducer(s, { type: 'loaded', loadId: 2, doc: { id: 'B' } });
    expect(bothReady(s)?.map((x) => x.doc.id)).toEqual(['A', 'B']);
  });
});
