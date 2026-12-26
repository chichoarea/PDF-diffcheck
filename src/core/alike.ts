import { isRestyled, styleChange, type ChangeItem, type ChangePart } from './report';

// What several items come to: a hundred of them are often a few changes over
// and over (a name replaced throughout, a page set in smaller type). Said so,
// the one figure that changed among them stands out.

const partKey = (part: Pick<ChangePart, 'oldValue' | 'newValue'>) => JSON.stringify([part.oldValue, part.newValue]);

/** The changes of an item, each once: a word replaced twice in a sentence is one change. */
export function distinctParts(item: { parts?: readonly ChangePart[] }): ChangePart[] {
  const seen = new Set<string>();
  return (item.parts ?? []).filter((part) => {
    const key = partKey(part);
    return !seen.has(key) && seen.add(key);
  });
}

/**
 * In how many of the items a change of a sentence is found, whether it is
 * the only one there or one of several: a name replaced throughout is in
 * most of them, and the figure that changed beside it in one.
 */
export function countParts(items: readonly ChangeItem[]): (part: ChangePart) => number {
  const counts = new Map<string, number>();
  for (const item of items) {
    const parts = distinctParts(item);
    for (const part of parts.length > 0 ? parts : [item]) {
      const key = partKey(part);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return (part) => counts.get(partKey(part)) ?? 0;
}

/** Lines, but for the marks a sheet explains, pages and what no rule explains have no words to tell them apart by. */
const isWordless = (item: ChangeItem) => item.kind === 'unexplained' || (item.target === 'stroke' && !item.known?.mark) || item.target === 'page';

/** What changed in an item, wherever it is: the same for two items that say the same change. */
function changeOf(item: ChangeItem): string {
  if (isWordless(item)) return `${item.figure ? 'figure' : item.target} ${item.kind}`;
  const { mark, turn, flipped } = item.known ?? {};
  if (mark && item.target === 'stroke') return JSON.stringify(['mark', item.kind, mark.old, mark.new, turn, flipped]);
  if (isRestyled(item)) return JSON.stringify(['look', styleChange(item)]);
  const parts = distinctParts(item);
  const moved = item.kind === 'moved';
  const of = item.table?.part;
  const line = of === 'row' || of === 'column' || of === 'table' ? of : null;
  return JSON.stringify([
    item.kind,
    item.renumbered === true,
    line,
    // Text that moved is told by its words; what changed in it on the way comes after.
    moved ? [item.oldValue, item.newValue, (item.relaid ?? item.table?.relaid) === true] : [],
    // The only change of its sentence has no parts: the values of the item are the change.
    (moved || parts.length > 0 ? parts : [item]).map((part) => [part.oldValue, part.newValue]),
    // A letter in a mark: what the mark was and is.
    ...(mark ? [mark.old, mark.new] : []),
  ]);
}

// Worked out once for each item: an item is never changed, a verdict puts another in its place.
const keys = new WeakMap<ChangeItem, string>();
function changeKey(item: ChangeItem): string {
  let key = keys.get(item);
  if (key === undefined) keys.set(item, (key = changeOf(item)));
  return key;
}

export interface ChangeTally {
  key: string;
  items: ChangeItem[];
}

/** The items by what changed in them: the most frequent change first, then as they come. */
export function tallyChanges(items: readonly ChangeItem[]): ChangeTally[] {
  const changes = new Map<string, ChangeTally>();
  for (const item of items) {
    const key = changeKey(item);
    const change = changes.get(key);
    if (change) change.items.push(item);
    else changes.set(key, { key, items: [item] });
  }
  return [...changes.values()].sort((a, b) => b.items.length - a.items.length);
}

/**
 * Whether the items of a change are only counted together, each a change of
 * its own: several lines, pages or unexplained places. To be said wherever
 * they are offered to be gone through at once.
 */
export function eachItsOwn(change: ChangeTally): boolean {
  return change.items.length > 1 && isWordless(change.items[0]!);
}

/**
 * Those of the items that say the same change as this one, it too. None
 * where there are no words to be the same by: two lines put in are two
 * changes, though they are counted together above.
 */
export function sameChange(item: ChangeItem, items: readonly ChangeItem[]): ChangeItem[] {
  if (isWordless(item)) return [];
  const key = changeKey(item);
  return items.filter((other) => changeKey(other) === key);
}
