import { movedAndChanged, type ChangeItem, type ChangeKind, type ReviewStatus } from '../core/report';

/** The kinds of thing that changed the list can be narrowed to: text in a table, other text, line segments, whole pages. */
export type TargetFilter = 'text' | 'table' | 'stroke' | 'page';
/** The states the list can be narrowed to: a verdict, or a note written. */
export type StatusFilter = ReviewStatus | 'noted';

/** What the list is narrowed to, by whoever reads it; null for all. */
export interface ListFilter {
  /** One kind of change. */
  kind: ChangeKind | null;
  /** Text, text in a table, line segments, or whole pages (see targetOf). */
  target: TargetFilter | null;
  /** Still open, given one of the verdicts, or with a note. */
  status: StatusFilter | null;
  /** Words the items have, as typed; '' for none. "#245" is the item numbered so. */
  query: string;
  /** Only the items where a number changed (see hasNumberChange). */
  numbers: boolean;
}

export const NO_FILTER: ListFilter = { kind: null, target: null, status: null, query: '', numbers: false };

/** From something to something, X2–X3, 5〜10, by whatever dash it is written; ー is one only between two of these, as a Japanese keyboard types it. */
const DASH = /[‐‑‒–—―−~〜]|(?<=[0-9a-z])ー(?=[0-9a-z])/gu;

/**
 * Text as a search compares it: full-width and half-width forms alike
 * (NFKC), capitals and small letters alike, every dash alike, and without
 * white space, which a PDF often puts between the letters of a word.
 */
export function searchKey(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '').replace(DASH, '-');
}

/** Something is left out of the list. */
export const isFiltered = (filter: ListFilter) =>
  filter.kind !== null ||
  filter.target !== null ||
  filter.status !== null ||
  searchKey(filter.query) !== '' ||
  filter.numbers;

/** Numbers in English words: contracts write "thirty (30) days", and at times the words alone. */
const NUMBER_WORDS =
  'zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|' +
  'seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion';
/**
 * A number: a sign that stands for one kept with it (「△13.1」 is another
 * number than 「13.1」), the separators inside it, not a full stop after it;
 * or a number in English words, whole (no "one" in "someone").
 */
const NUMBER_IN_TEXT = new RegExp(`[△▲▽▼+\\-−±]?\\d(?:[\\d,.]*\\d)?%?|\\b(?:${NUMBER_WORDS})\\b`, 'gu');
const numbersIn = (text: string | null | undefined) =>
  (text ?? '').normalize('NFKC').toLowerCase().match(NUMBER_IN_TEXT) ?? [];

/**
 * A number was put in, taken out or changed: the numbers of each place that
 * changed, old against new (of the whole, where the item has no places).
 * Not a list numbered anew: its numbers moved up or down with an item put in
 * or taken out, and nothing else changed.
 */
export function hasNumberChange(item: ChangeItem): boolean {
  if (item.renumbered) return false;
  const places = item.parts && item.parts.length > 0 ? item.parts : [{ oldValue: item.oldValue, newValue: item.newValue }];
  return places.some((place) => numbersIn(place.oldValue).join(' ') !== numbersIn(place.newValue).join(' '));
}

/** What a search looks in for an item. */
export interface Searchable {
  /** Its words, as searchKey writes them. */
  keyOf: (item: ChangeItem) => string;
  /** Its number (see itemNumbers); none until the comparison is done. */
  numberOf?: (item: ChangeItem) => number | undefined;
}

/** "#245", as searchKey writes it: the item numbered so. */
const NUMBER = /^#(\d+)$/;

/**
 * The item is of this kind, as the buttons of the list take kinds: text that
 * moved and was changed on the way is a change of its words as well as a move.
 */
const isOfKind = (item: ChangeItem, kind: ChangeKind) =>
  item.kind === kind || (kind === 'changed' && movedAndChanged(item));

const hasNote = (item: ChangeItem) => item.review.note.trim() !== '';

const hasStatus = (item: ChangeItem, status: StatusFilter) =>
  status === 'noted' ? hasNote(item) : item.review.status === status;

/** What an item is among the targets: a change in a table, whatever else it is; text, a header or a footer; line segments; a page. Null for 未説明. */
export function targetOf(item: ChangeItem): TargetFilter | null {
  if (item.table) return 'table';
  if (item.target === 'stroke' || item.target === 'page') return item.target;
  return item.target === 'region' ? null : 'text';
}

/** One test for each part of the filter; one where that part asks for nothing passes everything. */
function tests(filter: ListFilter, search: Searchable) {
  const query = searchKey(filter.query);
  const number = search.numberOf && NUMBER.exec(query);
  const { kind, target, status } = filter;
  return {
    query: (item: ChangeItem) =>
      query === '' ||
      search.keyOf(item).includes(query) ||
      (!!number && search.numberOf!(item) === Number(number[1])),
    kind: (item: ChangeItem) => kind === null || isOfKind(item, kind),
    target: (item: ChangeItem) => target === null || targetOf(item) === target,
    status: (item: ChangeItem) => status === null || hasStatus(item, status),
    numbers: (item: ChangeItem) => !filter.numbers || hasNumberChange(item),
  };
}

/**
 * The items the filter lets through, in their order; the same array where
 * it lets everything through. `staying`: those let through before and being
 * marked now. They stay, whatever the mark or the note makes of them: a list
 * of what is open would lose an item the moment it is found to need
 * something done, with the box that asks what.
 */
export function filterItems(
  items: readonly ChangeItem[],
  filter: ListFilter,
  search: Searchable,
  staying?: ReadonlySet<string> | null,
): readonly ChangeItem[] {
  if (!isFiltered(filter)) return items;
  const test = tests(filter, search);
  return items.filter(
    (item) =>
      staying?.has(item.id) ||
      (test.query(item) && test.kind(item) && test.target(item) && test.status(item) && test.numbers(item)),
  );
}

export interface FacetCounts {
  kind: Record<ChangeKind, number>;
  target: Record<TargetFilter, number>;
  status: Record<StatusFilter, number>;
  /** How many items the words searched for find, whatever else is asked for: all of them where none are. */
  found: number;
  /** How many items with a number changed the rest of the filter lets through. */
  numbers: number;
}

/**
 * How many items each button and each choice would show: each part of the
 * filter is counted among what the other parts let through, so that the
 * numbers say what pressing it gives.
 */
export function facetCounts(items: readonly ChangeItem[], filter: ListFilter, search: Searchable): FacetCounts {
  const counts: FacetCounts = {
    kind: { added: 0, removed: 0, changed: 0, moved: 0, unexplained: 0 },
    target: { text: 0, table: 0, stroke: 0, page: 0 },
    status: { unreviewed: 0, approved: 0, rejected: 0, dismissed: 0, noted: 0 },
    found: 0,
    numbers: 0,
  };
  const test = tests(filter, search);
  for (const item of items) {
    if (!test.query(item)) continue;
    counts.found++;
    const kind = test.kind(item);
    const target = test.target(item);
    const status = test.status(item);
    if (kind && target && status && hasNumberChange(item)) counts.numbers++;
    // Asked for, the numbers narrow what the other parts count.
    if (!test.numbers(item)) continue;
    if (target && status) {
      counts.kind[item.kind]++;
      if (movedAndChanged(item)) counts.kind.changed++;
    }
    const of = targetOf(item);
    if (kind && status && of !== null) counts.target[of]++;
    if (kind && target) {
      counts.status[item.review.status]++;
      if (hasNote(item)) counts.status.noted++;
    }
  }
  return counts;
}
