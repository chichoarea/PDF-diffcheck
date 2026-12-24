import type { Rect } from '../core/geometry';
import { changesInMoved, type ChangeItem, type ChangeKind, type PageSpan } from '../core/report';
import { lineBlocks } from './lineBlocks';
import { isAlone, isOfCells, kindOfPart, type Marker, type Side } from './markers';

// What to draw on the pages of each file for the items of a flowing-text
// Report. Pure, like markers.ts; the two files have no pages in common, so
// every file gets its own markers, page by page.

/**
 * The markers of one file, by page (0-based). On the old pages the words
 * that were taken out are framed as removed, on the new pages the words that
 * were put in as added; moved text is marked as moved on both, and what
 * changed in it on the way like any other change, inside that. Words that
 * only one file has, and no others in their place, are `alone`. Where a file
 * has nothing of an item, a caret stands at the place: on an old page for
 * something put in there, on a new page for something taken out.
 *
 * `labels`: write the old value beside a change on the new pages, for a view
 * that does not show the old page next to it.
 */
export function flowMarkers(
  items: readonly ChangeItem[],
  side: Side,
  options: { labels: boolean },
): Map<number, Marker[]> {
  const pages = new Map<number, Marker[]>();
  for (const item of items) {
    // What was there before, at the first place: of a sentence given whole,
    // or of a list numbered anew, what its first change was.
    const before = item.sentence || item.renumbered ? (item.parts?.[0]?.oldValue ?? null) : item.oldValue;
    mark(item, item.kind, (side === 'old' ? item.oldSpans : item.newSpans) ?? [], before);
    for (const part of changesInMoved(item)) mark(item, kindOfPart(part), side === 'old' ? part.oldSpans : part.newSpans, part.oldValue);
  }
  return pages;

  /** One change, or all of a text that moved: `before` is what was there. */
  function mark(item: ChangeItem, of: ChangeKind, spans: readonly PageSpan[], before: string | null): void {
    const byPage = new Map<number, Rect[]>();
    for (const span of spans) {
      const lines = byPage.get(span.page);
      if (lines) lines.push(span.box);
      else byPage.set(span.page, [span.box]);
    }
    let labelled = !(options.labels && side === 'new' && of === 'changed');
    for (const [page, lines] of byPage) {
      let markers = pages.get(page);
      if (!markers) pages.set(page, (markers = []));
      for (const { box } of lineBlocks(lines)) {
        const base = { id: item.id, box, label: null, link: null, ghost: null };
        if (box.width === 0) {
          markers.push({ ...base, kind: side === 'old' ? 'added' : 'removed', caret: true });
          continue;
        }
        const kind = of === 'moved' ? 'moved' : side === 'old' ? 'removed' : of === 'changed' ? 'changed' : 'added';
        markers.push({
          ...base,
          kind,
          label: labelled ? null : before,
          flowing: true,
          ...(isAlone(of, side) ? { alone: true } : {}),
          ...(isOfCells(item) ? { cell: true } : {}),
        });
        labelled = true;
      }
    }
  }
}

/**
 * Where to go to see an item: its first place in each file, if it has one
 * there; of text that moved and changed, where it changed first.
 */
export function flowFocus(item: ChangeItem): { old: PageSpan | null; new: PageSpan | null } {
  const [first] = changesInMoved(item);
  return { old: first?.oldSpans[0] ?? item.oldSpans?.[0] ?? null, new: first?.newSpans[0] ?? item.newSpans?.[0] ?? null };
}
