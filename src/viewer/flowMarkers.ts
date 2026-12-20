import type { Rect } from '../core/geometry';
import type { ChangeItem, PageSpan } from '../core/report';
import type { Marker, Side } from './markers';

// What to draw on the pages of each file for the items of a flowing-text
// Report. Pure, like markers.ts; the two files have no pages in common, so
// every file gets its own markers, page by page.

// Lines that begin this close to each other (points) begin at the same margin.
const EDGE = 2;
// Lines set ragged right end within this share of their width of each other.
const RAGGED = 0.15;

/**
 * `next` is the line right under the block `last`: it begins at the same
 * margin and ends about where the block does. A line that ends well short
 * of it (the last of a paragraph, a few words in the next line) is not, or
 * the box would take in words that are no part of the item.
 */
const continues = (last: Rect, next: Rect) =>
  Math.abs(next.x - last.x) <= EDGE &&
  Math.abs(next.x + next.width - (last.x + last.width)) <=
    Math.max(EDGE, RAGGED * Math.max(last.width, next.width)) &&
  next.y >= last.y &&
  next.y - (last.y + last.height) < next.height;

/**
 * The boxes to draw for an item's lines on one page: full lines that follow
 * each other are one box, so a paragraph is not a pile of frames.
 */
function blocks(lines: readonly Rect[]): Rect[] {
  const out: Rect[] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (last && last.width > 0 && line.width > 0 && continues(last, line)) {
      const x = Math.min(last.x, line.x);
      const right = Math.max(last.x + last.width, line.x + line.width);
      out[out.length - 1] = { x, y: last.y, width: right - x, height: line.y + line.height - last.y };
    } else {
      out.push({ ...line });
    }
  }
  return out;
}

/**
 * The markers of one file, by page (0-based). On the old pages the words
 * that were taken out are framed as removed, on the new pages the words that
 * were put in as added; moved text is marked as moved on both. Where a file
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
    const spans = (side === 'old' ? item.oldSpans : item.newSpans) ?? [];
    const byPage = new Map<number, Rect[]>();
    for (const span of spans) {
      const lines = byPage.get(span.page);
      if (lines) lines.push(span.box);
      else byPage.set(span.page, [span.box]);
    }
    let labelled = !(options.labels && side === 'new' && item.kind === 'changed');
    // What was there before, at the first place: of a sentence given whole,
    // or of a list numbered anew, what its first change was.
    const before = item.sentence || item.renumbered ? (item.parts?.[0]?.oldValue ?? null) : item.oldValue;
    for (const [page, lines] of byPage) {
      let markers = pages.get(page);
      if (!markers) pages.set(page, (markers = []));
      for (const box of blocks(lines)) {
        const base = { id: item.id, box, label: null, link: null, ghost: null };
        if (box.width === 0) {
          markers.push({ ...base, kind: side === 'old' ? 'added' : 'removed', caret: true });
          continue;
        }
        const kind =
          item.kind === 'moved' ? 'moved' : side === 'old' ? 'removed' : item.kind === 'changed' ? 'changed' : 'added';
        markers.push({ ...base, kind, label: labelled ? null : before, tint: true });
        labelled = true;
      }
    }
  }
  return pages;
}

/** Where to go to see an item: its first place in each file, if it has one there. */
export function flowFocus(item: ChangeItem): { old: PageSpan | null; new: PageSpan | null } {
  return { old: item.oldSpans?.[0] ?? null, new: item.newSpans?.[0] ?? null };
}
