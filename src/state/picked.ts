import type { ChangeItem } from '../core/report';

// Several items picked, to be marked in one go. "Picked" they are ticked in
// the list; "selected" is the one item shown on the page. The bar and the
// keys act on all that are picked, or on the selected one alone.

/** The items picked, and what the next step goes by. */
export interface Picked {
  ids: ReadonlySet<string>;
  /** The bar and the keys act on all of them; else on the item shown, by itself, and they stay ticked. */
  on: boolean;
  /** Where a range (Shift) starts from: the item picked last by itself. */
  from: string | null;
  /** What was picked before the range that starts there: the range is drawn anew, that stays. */
  base: ReadonlySet<string>;
  /** How many of the items last asked for at once were left out, as they are reviewed already. */
  left: number;
  /**
   * Where they were picked, to go on from there once they are marked: the
   * item of the list, or the overview of what is still open; null for
   * neither (a group, all of the list): after the first of them.
   */
  at: string | null;
}

/** Stands for the overview as `at`; no item has it as its id. */
export const OVERVIEW = 'overview';

export const NONE: Picked = { ids: new Set(), on: false, from: null, base: new Set(), left: 0, at: null };

/**
 * Of several items asked for at once (a range, a group, all), those still
 * open: a verdict given before is not given anew by the way. Where none is
 * open, all of them: then it is what they are asked for.
 */
export function openOf(items: readonly ChangeItem[]): readonly ChangeItem[] {
  const open = items.filter((item) => item.review.status === 'unreviewed');
  return open.length > 0 ? open : items;
}

const idsOf = (items: readonly ChangeItem[]) => items.map((item) => item.id);

/** One item more, or let go of again. */
export function toggle(picked: Picked, id: string): Picked {
  const ids = new Set(picked.ids);
  const gone = ids.delete(id);
  if (!gone) ids.add(id);
  return { ids, on: ids.size > 0, from: gone ? null : id, base: ids, left: 0, at: gone ? picked.at : id };
}

/** Several items more, with those picked before. */
export function pickAll(picked: Picked, items: readonly ChangeItem[], at: string | null = null): Picked {
  const open = openOf(items);
  const ids = new Set([...picked.ids, ...idsOf(open)]);
  return { ids, on: ids.size > 0, from: null, base: ids, left: items.length - open.length, at };
}

/** Several items, in place of those picked before. */
export const pickOnly = (items: readonly ChangeItem[], at: string | null = null): Picked => pickAll(NONE, items, at);

/** Just these, reviewed or not: those marked in one go, when that is taken back. */
export function pickAgain(list: readonly string[], at: string | null): Picked {
  const ids = new Set(list);
  return { ids, on: ids.size > 0, from: null, base: ids, left: 0, at };
}

/** Several items let go of. */
export function pickNoneOf(picked: Picked, items: readonly ChangeItem[]): Picked {
  const ids = new Set(picked.ids);
  for (const item of items) ids.delete(item.id);
  return { ids, on: ids.size > 0, from: null, base: ids, left: 0, at: picked.at };
}

/**
 * The items of the list from one to another, both with them: from where the
 * range pressed before started, in place of that one; else from the item
 * shown, or from the one pressed.
 */
export function rangeTo(picked: Picked, listed: readonly ChangeItem[], shown: string | null, to: string): Picked {
  const at = (id: string | null) => (id === null ? -1 : listed.findIndex((item) => item.id === id));
  const from = at(picked.from) >= 0 ? picked.from! : at(shown) >= 0 ? shown! : to;
  const base = from === picked.from ? picked.base : picked.ids;
  const [a, b] = [at(from), at(to)];
  if (b < 0) return picked;
  const range = listed.slice(Math.min(a, b), Math.max(a, b) + 1);
  const open = openOf(range);
  return { ids: new Set([...base, ...idsOf(open)]), on: true, from, base, left: range.length - open.length, at: to };
}

/** All there is to pick of these is picked. */
export const allPicked = (picked: Picked, items: readonly ChangeItem[]): boolean =>
  items.length > 0 && openOf(items).every((item) => picked.ids.has(item.id));

/** What is open of these is picked; with all of that picked already, they are let go of. */
export const toggleAll = (picked: Picked, items: readonly ChangeItem[]): Picked =>
  allPicked(picked, items) ? pickNoneOf(picked, items) : pickAll(picked, items);

/** Another item is looked at by itself: those picked wait, and a range starts from that item. */
export const setAside = (picked: Picked): Picked => ({ ...picked, on: false, from: null, base: picked.ids, left: 0 });

/** Back to those picked. */
export const takeUp = (picked: Picked): Picked => ({ ...picked, on: picked.ids.size > 0 });

/** One note for several items, as it is written. */
export interface SharedNote {
  /** What the box starts with: the note they all have, if it is the same one. */
  text: string;
  /** They have notes that differ, which stay: what is written goes after them. */
  after: boolean;
  /** The note each had. */
  had: ReadonlyMap<string, { note: string }>;
}

export function noteOf(items: readonly ChangeItem[]): SharedNote {
  const first = items[0]?.review.note ?? '';
  const same = items.every((item) => item.review.note === first);
  return {
    text: same ? first : '',
    after: !same,
    had: new Map(items.map((item) => [item.id, { note: item.review.note }])),
  };
}

/** What each of the items gets with this written for all of them: after the note it had, if that is its own. */
export function notesWith({ after, had }: SharedNote, text: string, separator: string): Map<string, { note: string }> {
  return new Map(
    [...had].map(([id, { note }]) => {
      const own = after ? note : '';
      return [id, { note: own !== '' && text !== '' ? own + separator + text : own + text }];
    }),
  );
}
