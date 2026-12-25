import { REPORT_FORMAT, REPORT_VERSION, type ChangeItem, type CompareMode, type HistoryText, type Report } from './report';

// Going on with a review: the Report JSON exported last time is read back
// with the two files, and its review marks are put back on the same changes.
// Changes are found by what they are and where, not by their ids, so that a
// record still finds its changes where the order of the list is not the same.

type Review = ChangeItem['review'];

/** What is kept of a Report read back: the two files, how they were compared, and each item with its review. */
export interface SavedRecord {
  mode: CompareMode;
  files: { old: { name: string; sha256: string }; new: { name: string; sha256: string } };
  /** In the order of the Report; `key` says what the item is and where (see keyOf). */
  items: { key: string; review: Review; history?: HistoryText }[];
}

/** What a record says of a comparison (see matchRecord). */
export type Resumed =
  | {
      kind: 'applied';
      /** By the id of the item now: the review it gets back. */
      reviews: Map<string, Review>;
      /** …and what was written of it for the change history. */
      histories: Map<string, HistoryText>;
      /** Marks and texts of the record whose change is not there any more. */
      missing: number;
    }
  /** The record is of other files. */
  | { kind: 'otherFiles' }
  /** …of the same two files, the new one as the old and the old one as the new. */
  | { kind: 'reversed' }
  /** …of the same two files, compared the other way. */
  | { kind: 'otherMode'; mode: CompareMode };

const MODES: readonly unknown[] = ['fixed', 'flow'] satisfies CompareMode[];
const STATUSES: readonly unknown[] = ['unreviewed', 'approved', 'rejected', 'dismissed'] satisfies Review['status'][];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const WRITERS: readonly unknown[] = ['tool', 'ai', 'unsure', 'person'] satisfies HistoryText['by'][];

/** What a record has of the change history of an item, if it is what this tool writes. */
function historyOf(value: unknown): HistoryText | undefined {
  if (!isObject(value)) return undefined;
  const { what, before, after, by } = value;
  if (typeof what !== 'string' || typeof before !== 'string' || typeof after !== 'string' || !WRITERS.includes(by)) return undefined;
  return { what, before, after, by: by as HistoryText['by'] };
}

const isMarked = (review: Review) => review.status !== 'unreviewed' || review.note !== '';

/** A box to the nearest point: alike enough between two runs of the same comparison. */
const rounded = (box: unknown) =>
  isObject(box) ? [box.x, box.y, box.width, box.height].map((n) => (typeof n === 'number' ? Math.round(n) : null)) : null;

const firstPage = (spans: unknown) =>
  Array.isArray(spans) && isObject(spans[0]) && typeof spans[0].page === 'number' ? spans[0].page : null;

/** The page each file has for a pair of pages (by its index), or nulls. */
const pairAt = (pages: readonly unknown[], index: unknown) => {
  const pair = typeof index === 'number' ? pages[index] : undefined;
  return [isObject(pair) ? (pair.old ?? null) : null, isObject(pair) ? (pair.new ?? null) : null];
};

/**
 * What an item is and where, as a string: its kind and what it stands for,
 * its values, and its place in each file (page and box). Page by page, the
 * page of each file is that of the item's pair of pages, and for the same
 * change on several pages, those of the others too; in flowing text, that of
 * the first place the item is at.
 */
function keyOf(item: Record<string, unknown>, pages: readonly unknown[], mode: CompareMode): string {
  const where =
    mode === 'flow' ? [firstPage(item.oldSpans), firstPage(item.newSpans)] : pairAt(pages, item.page);
  const repeats = mode === 'fixed' && Array.isArray(item.repeats) ? item.repeats.map((index) => pairAt(pages, index)) : [];
  return JSON.stringify([
    // Whether text is read as a cell of a table is the tool's to say, and another version of it may say otherwise.
    (item.target === 'table' ? 'text' : item.target) ?? null,
    item.kind ?? null,
    item.oldValue ?? null,
    item.newValue ?? null,
    item.count ?? null,
    ...where,
    rounded(item.oldBox),
    rounded(item.newBox),
    // Not there for an item on one page, so that its key is what it was before there were any.
    ...(repeats.length > 0 ? [repeats] : []),
  ]);
}

const fileOf = (value: unknown) =>
  isObject(value) && typeof value.name === 'string' && typeof value.sha256 === 'string'
    ? { name: value.name, sha256: value.sha256 }
    : null;

/**
 * Reads the text of a file as a Report this tool exported: null where it is
 * not one, or is of another version of the format.
 */
export function readRecord(text: string): SavedRecord | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(data) || data.format !== REPORT_FORMAT || data.formatVersion !== REPORT_VERSION) return null;
  const { mode, files, pages, items } = data;
  if (!MODES.includes(mode) || !isObject(files) || !Array.isArray(pages) || !Array.isArray(items)) return null;
  const older = fileOf(files.old);
  const newer = fileOf(files.new);
  if (!older || !newer) return null;
  const read: SavedRecord['items'] = [];
  for (const item of items) {
    if (!isObject(item) || !isObject(item.review)) return null;
    const { status, note } = item.review;
    if (!STATUSES.includes(status) || typeof note !== 'string') return null;
    const history = historyOf(item.history);
    read.push({
      key: keyOf(item, pages, mode as CompareMode),
      review: { status: status as Review['status'], note },
      ...(history && { history }),
    });
  }
  return { mode: mode as CompareMode, files: { old: older, new: newer }, items: read };
}

/**
 * What the record says of the comparison `report`, once it is done: where
 * it is of the same two files compared the same way, which item of the
 * comparison gets which review, and which text for the change history. An
 * item that was marked, or written of, since is left as it is. Changes that are alike in every way are told apart by their order.
 */
export function matchRecord(report: Report, record: SavedRecord): Resumed {
  const { old: older, new: newer } = report.files;
  if (record.files.old.sha256 !== older.sha256 || record.files.new.sha256 !== newer.sha256) {
    return record.files.old.sha256 === newer.sha256 && record.files.new.sha256 === older.sha256
      ? { kind: 'reversed' }
      : { kind: 'otherFiles' };
  }
  if (record.mode !== report.mode) return { kind: 'otherMode', mode: record.mode };

  // The items of the comparison, by what they are, in their order.
  const waiting = new Map<string, ChangeItem[]>();
  for (const item of report.items) {
    const key = keyOf(item as unknown as Record<string, unknown>, report.pages, report.mode);
    const alike = waiting.get(key);
    if (alike) alike.push(item);
    else waiting.set(key, [item]);
  }
  const reviews = new Map<string, Review>();
  const histories = new Map<string, HistoryText>();
  let missing = 0;
  // Each item of the record takes the first one like it that is left,
  // marked or not: so the second of two alike stays the second.
  for (const { key, review, history } of record.items) {
    const item = waiting.get(key)?.shift();
    if (!isMarked(review) && !history) continue;
    if (!item) {
      missing++;
      continue;
    }
    if (isMarked(review) && !isMarked(item.review)) reviews.set(item.id, review);
    if (history && !item.history) histories.set(item.id, history);
  }
  return { kind: 'applied', reviews, histories, missing };
}
