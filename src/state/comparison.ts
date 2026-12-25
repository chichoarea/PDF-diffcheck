import type { PagePair } from '../core/align';
import type { FileDates } from '../core/engine';
import { isOnPage, pagesOf, type ChangeItem, type HistoryText, type PageReport, type Recognized, type Report } from '../core/report';
import type { PipelineEvent } from '../worker/protocol';

/**
 * What the result page shows. While the pipeline runs this is the Report as
 * far as it has got (same page and item objects); once it is done, it is the
 * Report itself.
 */
export interface Comparison {
  /** When each file says it was made and last changed; null until both are open. */
  dates: { old: FileDates; new: FileDates } | null;
  /**
   * Where the tool finds out itself how to compare the files: what it took
   * them for; null until it has, and where it was told how.
   */
  recognized: Recognized | null;
  /** The tool could not tell how to compare the files, and waits to be told. */
  asking: boolean;
  /** Which page goes with which, in order; null until the pipeline has paired them. */
  pairs: readonly PagePair[] | null;
  /** Finished pages, in order. */
  pages: readonly PageReport[];
  items: readonly ChangeItem[];
  /**
   * The items on each pair of pages, by its index: an item on several pages
   * (see ChangeItem.repeats) is on the list of each, first, and is the same
   * object as in `items`. An array keeps its identity while its items do.
   */
  itemsByPage: readonly (readonly ChangeItem[])[];
  /** Flowing text: how many pages of the two files together have been read. */
  reading: { done: number; total: number } | null;
  report: Report | null;
  failed: boolean;
  /** It failed because the two texts could not be compared in the time allowed. */
  timedOut: boolean;
  /** Something was marked (status or note), or written for the change history, since the last export. */
  unsaved: boolean;
  /** The Report has been exported at least once. */
  exported: boolean;
}

export const EMPTY_COMPARISON: Comparison = {
  dates: null,
  recognized: null,
  asking: false,
  pairs: null,
  pages: [],
  items: [],
  itemsByPage: [],
  reading: null,
  report: null,
  failed: false,
  timedOut: false,
  unsaved: false,
  exported: false,
};

export function applyEvent(state: Comparison, event: PipelineEvent): Comparison {
  switch (event.type) {
    case 'opened':
      return { ...state, dates: event.dates };
    case 'kind':
      return { ...state, recognized: event.recognized };
    case 'ask':
      return { ...state, asking: true };
    case 'reading':
      return { ...state, reading: { done: event.done, total: event.total } };
    case 'started':
      return { ...state, pairs: event.pairs };
    case 'page': {
      const { repeated, absorbed } = event;
      if (repeated.length === 0 && absorbed.length === 0) {
        return {
          ...state,
          pages: [...state.pages, event.page],
          items: [...state.items, ...event.items],
          itemsByPage: [...state.itemsByPage, event.items],
        };
      }
      const byId = new Map(state.items.map((item) => [item.id, item]));
      const changed = new Map<string, ChangeItem>();
      const now = (id: string) => changed.get(id) ?? byId.get(id);
      // Items of the pages before that are from now on part of another one:
      // that one is on their pages, and keeps a mark made on one of them
      // where it has none of its own.
      const gone = new Set<string>();
      const touched = new Set<number>();
      for (const { id, into } of absorbed) {
        const item = byId.get(id);
        const group = now(into);
        if (!item || !group) continue;
        gone.add(id);
        touched.add(item.page);
        changed.set(into, {
          ...group,
          repeats: [...(group.repeats ?? []), item.page],
          review: isMarked(group.review) ? group.review : item.review,
        });
      }
      // Items of the pages before that are on this one too: they get the page.
      const here = new Set(repeated);
      for (const id of repeated) {
        const group = now(id);
        if (group) changed.set(id, { ...group, repeats: [...(group.repeats ?? []), event.page.index] });
      }
      const put = (item: ChangeItem) => changed.get(item.id) ?? item;
      const items = state.items.filter((item) => !gone.has(item.id)).map(put);
      const itemsByPage = state.itemsByPage.map((list, page) =>
        touched.has(page)
          ? items.filter((item) => isOnPage(item, page))
          : list.some((item) => changed.has(item.id))
            ? list.map(put)
            : list,
      );
      return {
        ...state,
        pages: [...state.pages, event.page],
        items: [...items, ...event.items],
        itemsByPage: [...itemsByPage, [...items.filter((item) => here.has(item.id)), ...event.items]],
      };
    }
    case 'done': {
      const { report } = event;
      if (report.mode === 'flow') {
        // No pairs of pages, and nothing was shown before: the items as they are.
        return {
          ...state,
          pairs: [],
          pages: [],
          items: report.items,
          itemsByPage: [],
          report,
          failed: false,
        };
      }
      // From here on the Report is the only source. Items and per-page arrays
      // that did not change keep their identity, so nothing on screen is
      // rebuilt. Reviews made while it was still running are kept: they go
      // into the Report, which from now on holds them.
      const before = new Map(state.items.map((item) => [item.id, item]));
      const samePages = (a: ChangeItem, b: ChangeItem) =>
        a.page === b.page && (a.repeats ?? []).join() === (b.repeats ?? []).join();
      const items = report.items.map((item) => {
        const was = before.get(item.id);
        if (was && samePages(was, item)) return was;
        return was && isMarked(was.review) ? { ...item, review: was.review } : item;
      });
      const lists = report.pages.map((): ChangeItem[] => []);
      for (const item of items) for (const page of pagesOf(item)) lists[page]?.push(item);
      const itemsByPage = lists.map((list, page) => {
        const was = state.itemsByPage[page];
        return was?.length === list.length && was.every((item, i) => item === list[i]) ? was : list;
      });
      return {
        ...state,
        pairs: report.pages.map((page) => ({ old: page.old, new: page.new })),
        pages: report.pages,
        items,
        itemsByPage,
        report: { ...report, items },
        failed: false,
      };
    }
    case 'error':
      return { ...state, failed: true, timedOut: event.reason === 'timeout' };
  }
}

type Review = ChangeItem['review'];

const isMarked = (review: Review) => review.status !== 'unreviewed' || review.note !== '';
/** There is something of the item that would be lost with the page. */
const isWorkedOn = (item: ChangeItem) => isMarked(item.review) || item.history !== undefined;

/**
 * Sets an item's review status and/or note. The Report (once there is one)
 * is replaced by a copy that holds the change; nothing else stores it.
 */
export function setReview(state: Comparison, id: string, patch: Partial<Review>): Comparison {
  return setReviews(state, new Map([[id, patch]]));
}

/** As setReview, for several items in one go: what is set of each, by its id. */
export function setReviews(state: Comparison, patches: ReadonlyMap<string, Partial<Review>>): Comparison {
  const changed = new Map<string, ChangeItem>();
  for (const item of state.items) {
    const patch = patches.get(item.id);
    if (!patch) continue;
    const review = { ...item.review, ...patch };
    if (review.status === item.review.status && review.note === item.review.note) continue;
    changed.set(item.id, { ...item, review });
  }
  if (changed.size === 0) return state;
  const next = withItems(state, changed);
  return { ...next, unsaved: state.exported || next.items.some(isWorkedOn) };
}

/**
 * What an AI service wrote for the change history, by the id of each item.
 * `asked`: the items as they were when it was asked. What a person wrote of
 * one meanwhile stays.
 */
export function takeHistory(state: Comparison, texts: ReadonlyMap<string, HistoryText>, asked: readonly ChangeItem[]): Comparison {
  const then = new Map(asked.map((item) => [item.id, item.history]));
  const changed = new Map<string, ChangeItem>();
  for (const item of state.items) {
    const history = texts.get(item.id);
    if (history && item.history === then.get(item.id)) changed.set(item.id, { ...item, history });
  }
  return changed.size === 0 ? state : { ...withItems(state, changed), unsaved: true };
}

/** What a person writes for the change history of an item, or changes in what is there; with all three empty there is none. */
export function writeHistory(state: Comparison, id: string, patch: Partial<Omit<HistoryText, 'by'>>): Comparison {
  const item = state.items.find((one) => one.id === id);
  if (!item) return state;
  const { history: before, ...bare } = item;
  const history: HistoryText = { what: '', before: '', after: '', ...before, ...patch, by: 'person' };
  const isEmpty = [history.what, history.before, history.after].every((text) => text.trim() === '');
  const next = withItems(state, new Map([[id, isEmpty ? bare : { ...item, history }]]));
  return { ...next, unsaved: state.exported || next.items.some(isWorkedOn) };
}

/** The state with other versions of some of its items; lists none of them is in stay the same objects. */
function withItems(state: Comparison, changed: ReadonlyMap<string, ChangeItem>): Comparison {
  const put = (item: ChangeItem) => changed.get(item.id) ?? item;
  const items = state.items.map(put);
  return {
    ...state,
    items,
    itemsByPage: state.itemsByPage.map((list) => (list.some((item) => changed.has(item.id)) ? list.map(put) : list)),
    report: state.report && { ...state.report, items },
  };
}

/**
 * Puts back the marks of a record of an earlier review (see matchRecord), by
 * the id of each item, and what it has of the change history. They are in a
 * file already, so they count as exported; what was marked or written before
 * the record was read, and is not in it, is not.
 */
export function restoreReviews(
  state: Comparison,
  reviews: ReadonlyMap<string, Review>,
  histories: ReadonlyMap<string, HistoryText> = new Map(),
): Comparison {
  const changed = new Map<string, ChangeItem>();
  for (const item of state.items) {
    const review = reviews.get(item.id);
    const history = histories.get(item.id);
    if (review || history) changed.set(item.id, { ...item, ...(review && { review }), ...(history && { history }) });
  }
  const next = withItems(state, changed);
  return {
    ...next,
    exported: true,
    unsaved: state.items.some((item) => (!reviews.has(item.id) && isMarked(item.review)) || (!histories.has(item.id) && item.history !== undefined)),
  };
}

/** The Report as it is now has been exported. */
export function markExported(state: Comparison): Comparison {
  return { ...state, unsaved: false, exported: true };
}

/** How many items have a verdict or a note. */
export const markedCount = (state: Comparison): number => state.items.filter((item) => isMarked(item.review)).length;

/**
 * The same comparison, left before it was done and run again: the marks it
 * had are put back on their items (by id) as they come in. `before`: the
 * state before the event that brought them, whose items are left as they are
 * (a mark taken back since is not given again). An item marked again
 * meanwhile keeps that mark. Whether they were saved goes with them.
 */
export function carryReviews(state: Comparison, left: Comparison, before?: Comparison): Comparison {
  if (before && state.items === before.items) return state;
  const marks = new Map<string, Review>();
  for (const item of left.items) if (isMarked(item.review)) marks.set(item.id, item.review);
  if (marks.size === 0) return state;
  const had = before ? new Set(before.items.map((item) => item.id)) : null;
  const changed = new Map<string, ChangeItem>();
  for (const item of state.items) {
    const review = marks.get(item.id);
    if (review && !had?.has(item.id) && !isMarked(item.review)) changed.set(item.id, { ...item, review });
  }
  if (changed.size === 0) return state;
  const put = (item: ChangeItem) => changed.get(item.id) ?? item;
  const items = state.items.map(put);
  const itemsByPage = state.itemsByPage.map((list) => (list.some((item) => changed.has(item.id)) ? list.map(put) : list));
  return {
    ...state,
    items,
    itemsByPage,
    report: state.report && { ...state.report, items },
    exported: state.exported || left.exported,
    unsaved: state.unsaved || left.unsaved,
  };
}
