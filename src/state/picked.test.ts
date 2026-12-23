import { describe, expect, it } from 'vitest';
import type { ChangeItem, ReviewStatus } from '../core/report';
import { NONE, allPicked, noteOf, notesWith, pickAll, pickAgain, pickNoneOf, pickOnly, rangeTo, setAside, takeUp, toggle, toggleAll } from './picked';

const item = (id: string, status: ReviewStatus = 'unreviewed'): ChangeItem => ({
  id,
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
  review: { status, note: '' },
});

const list = ['a', 'b', 'c', 'd', 'e'].map((id) => item(id));
const ids = (picked: { ids: ReadonlySet<string> }) => [...picked.ids].sort().join('');

describe('toggle', () => {
  it('picks an item, and lets go of it again', () => {
    const one = toggle(NONE, 'b');
    expect(ids(one)).toBe('b');
    expect(ids(toggle(one, 'd'))).toBe('bd');
    expect(ids(toggle(toggle(one, 'd'), 'b'))).toBe('d');
  });
  it('takes an item reviewed before as well: it was asked for by itself', () => {
    expect(ids(toggle(NONE, item('x', 'approved').id))).toBe('x');
  });
});

describe('pickOnly, pickAll', () => {
  it('picks several at once, in place of what was picked or with it', () => {
    const one = toggle(NONE, 'e');
    expect(ids(pickOnly(list.slice(0, 2)))).toBe('ab');
    expect(ids(pickAll(one, list.slice(0, 2)))).toBe('abe');
  });
  it('leaves out those reviewed before, and says how many: a verdict is not given anew by the way', () => {
    const picked = pickOnly([item('a'), item('b', 'rejected'), item('c', 'approved'), item('d')]);
    expect(ids(picked)).toBe('ad');
    expect(picked.left).toBe(2);
  });
  it('picks them all where none is open: they are asked for to be marked otherwise', () => {
    const picked = pickOnly([item('b', 'rejected'), item('c', 'approved')]);
    expect(ids(picked)).toBe('bc');
    expect(picked.left).toBe(0);
  });
});

describe('pickNoneOf', () => {
  it('lets go of several, and keeps the others', () => {
    expect(ids(pickNoneOf(pickOnly(list), list.slice(1, 3)))).toBe('ade');
  });
});

describe('rangeTo', () => {
  it('picks from the item shown to the one pressed, both with it, down or up', () => {
    expect(ids(rangeTo(NONE, list, 'b', 'd'))).toBe('bcd');
    expect(ids(rangeTo(NONE, list, 'd', 'b'))).toBe('bcd');
  });
  it('draws the range anew from where it started, with what was picked before it', () => {
    const before = toggle(NONE, 'a');
    const first = rangeTo(toggle(before, 'c'), list, 'c', 'e');
    expect(ids(first)).toBe('acde');
    expect(ids(rangeTo(first, list, 'e', 'd'))).toBe('acd');
    expect(ids(rangeTo(first, list, 'e', 'b'))).toBe('abc');
  });
  it('starts from the item shown where the one it started from is no longer listed, or was let go', () => {
    const gone = toggle(NONE, 'z');
    expect(ids(rangeTo(gone, list, 'b', 'c'))).toBe('bcz');
    expect(ids(rangeTo(toggle(toggle(NONE, 'e'), 'e'), list, 'b', 'c'))).toBe('bc');
  });
  it('starts from the one pressed where none is shown', () => {
    expect(ids(rangeTo(NONE, list, null, 'c'))).toBe('c');
  });
  it('passes over those reviewed before, but not the one pressed alone', () => {
    const mixed = [item('a'), item('b', 'approved'), item('c')];
    expect(ids(rangeTo(NONE, mixed, 'a', 'c'))).toBe('ac');
    expect(rangeTo(NONE, mixed, 'a', 'c').left).toBe(1);
    expect(ids(rangeTo(NONE, mixed, 'b', 'b'))).toBe('b');
  });
});

describe('toggleAll: the button of several items', () => {
  const group = [item('a'), item('b'), item('c', 'approved')];
  it('picks what is open of them, and pressed again lets go of them', () => {
    expect(allPicked(NONE, group)).toBe(false);
    const picked = toggleAll(toggle(NONE, 'e'), group);
    expect(ids(picked)).toBe('abe');
    expect(allPicked(picked, group)).toBe(true);
    expect(ids(toggleAll(picked, group))).toBe('e');
  });
  it('picks the rest where only some are picked', () => {
    const one = toggle(NONE, 'b');
    expect(allPicked(one, group)).toBe(false);
    expect(ids(toggleAll(one, group))).toBe('ab');
  });
  it('lets go of one reviewed before too, that was picked by itself', () => {
    expect(ids(toggleAll(toggle(pickOnly(group), 'c'), group))).toBe('');
  });
  it('has nothing to pick in an empty list', () => {
    expect(allPicked(pickOnly(list), [])).toBe(false);
    expect(ids(toggleAll(NONE, []))).toBe('');
  });
});

describe('setAside, takeUp: another item shown while some are picked', () => {
  it('acts on the picked ones from the moment some are picked', () => {
    expect(NONE.on).toBe(false);
    for (const picked of [toggle(NONE, 'a'), pickOnly(list), rangeTo(NONE, list, 'a', 'b'), toggleAll(NONE, list)]) expect(picked.on).toBe(true);
  });
  it('keeps them while another item is marked by itself, and comes back to them', () => {
    const waiting = setAside(pickOnly(list.slice(0, 2)));
    expect([ids(waiting), waiting.on]).toEqual(['ab', false]);
    expect([ids(takeUp(waiting)), takeUp(waiting).on]).toEqual(['ab', true]);
  });
  it('starts the next range from the item shown then, with those picked before', () => {
    const waiting = setAside(toggle(NONE, 'a'));
    expect(ids(rangeTo(waiting, list, 'd', 'e'))).toBe('ade');
  });
  it('has nothing to act on once the last one is let go of', () => {
    expect(toggle(toggle(NONE, 'a'), 'a').on).toBe(false);
    expect(pickNoneOf(pickOnly(list), list).on).toBe(false);
    expect(takeUp(NONE).on).toBe(false);
  });
});

describe('at: where the review goes on once they are marked', () => {
  it('is the item picked last, or the end of the range', () => {
    expect(toggle(toggle(NONE, 'b'), 'd').at).toBe('d');
    expect(rangeTo(NONE, list, 'b', 'e').at).toBe('e');
    // Letting go of one is not a place to go on from.
    expect(toggle(toggle(toggle(NONE, 'b'), 'd'), 'b').at).toBe('d');
  });
  it('is where several were asked for, as it is given', () => {
    expect(pickOnly(list, 'c').at).toBe('c');
    expect(pickOnly(list, 'overview').at).toBe('overview');
    expect(pickNoneOf(pickOnly(list, 'overview'), list.slice(0, 1)).at).toBe('overview');
    expect(pickAll(NONE, list).at).toBeNull();
  });
});

describe('pickAgain', () => {
  it('picks just those marked before, when that is taken back', () => {
    const again = pickAgain(['b', 'x'], 'b');
    expect([ids(again), again.on, again.at, again.left]).toEqual(['bx', true, 'b', 0]);
  });
});

describe('one note for several items', () => {
  const noted = (id: string, note: string): ChangeItem => ({ ...item(id), review: { status: 'unreviewed', note } });
  const write = (items: ChangeItem[], text: string) => [...notesWith(noteOf(items), text, ' / ').values()].map((review) => review.note);

  it('goes on every one of them', () => {
    expect(noteOf([item('a'), item('b')])).toMatchObject({ text: '', after: false });
    expect(write([item('a'), item('b')], 'fix the list')).toEqual(['fix the list', 'fix the list']);
  });
  it('goes after a note there is, which it does not take away', () => {
    const items = [noted('a', 'ask Sato'), item('b')];
    // The box is empty all the same: it has to say that there are some.
    expect(noteOf(items)).toMatchObject({ text: '', after: true });
    expect(write(items, 'fix the list')).toEqual(['ask Sato / fix the list', 'fix the list']);
    expect(write(items, '')).toEqual(['ask Sato', '']);
  });
  it('is the one they all have, to be written on', () => {
    const items = [noted('a', 'fix'), noted('b', 'fix')];
    expect(noteOf(items)).toMatchObject({ text: 'fix', after: false });
    expect(write(items, 'fix the list')).toEqual(['fix the list', 'fix the list']);
    expect(write(items, '')).toEqual(['', '']);
  });
  it('gives back what each had', () => {
    const items = [noted('a', 'fix'), noted('b', 'fix')];
    expect([...noteOf(items).had]).toEqual([
      ['a', { note: 'fix' }],
      ['b', { note: 'fix' }],
    ]);
  });
});
