import {
  applyToRect,
  center,
  containsPoint,
  type Point,
  type Rect,
} from '../core/geometry';
import { registerRect, unregisterRect } from '../core/registration';
import { isOnPage, type ChangeItem, type ChangeKind, type PageReport } from '../core/report';

// What to draw on a page for the items of the Report. Pure: the DOM part is
// MarkerLayer.

export interface Marker {
  /** The ChangeItem's id. */
  id: string;
  kind: ChangeKind;
  /** In the coordinates of the page it is drawn on. */
  box: Rect;
  /** Old value shown beside a changed item (new side only). */
  label: string | null;
  /** Moved items: a line from the old place to the new place… */
  link: { from: Point; to: Point } | null;
  /** …and the outline of the place on the other side. */
  ghost: Rect | null;
  /**
   * Flowing text: nothing of the item is on this page; the box has no width
   * and stands where the text would be. Drawn as a caret.
   */
  caret?: boolean;
  /** Flowing text: the box is filled lightly, like words marked with a highlighter. */
  tint?: boolean;
}

export type Side = 'old' | 'new';

/**
 * Markers for one side of one page pair. Every item is shown on both sides:
 * where an item has no box on this side (an addition seen on the old page, a
 * removal seen on the new page), the other side's box is carried over as the
 * pages were compared: by the registration, each direction scaled on its own.
 */
export function markersFor(
  items: readonly ChangeItem[],
  page: PageReport,
  side: Side,
  options: { showMoved: boolean },
): Marker[] {
  if ((side === 'old' ? page.old : page.new) === null) return [];
  // Brings a box from the other side's page onto this side's page.
  const carry = (box: Rect) =>
    side === 'new' ? registerRect(page.registration, box) : unregisterRect(page.registration, box);

  const markers: Marker[] = [];
  for (const item of items) {
    // The same change on several pages stands at the same place on each of them.
    if (!isOnPage(item, page.index)) continue;
    if (item.kind === 'moved' && !options.showMoved) continue;
    const own = side === 'new' ? item.newBox : item.oldBox;
    const other = side === 'new' ? item.oldBox : item.newBox;
    const carried = other ? carry(other) : null;
    const box = own ?? carried;
    if (!box) continue;

    const moved = item.kind === 'moved' && own && carried;
    markers.push({
      id: item.id,
      kind: item.kind,
      box,
      label:
        side === 'new' && item.kind === 'changed' && item.oldValue !== item.newValue
          ? item.oldValue
          : null,
      link: moved
        ? side === 'new'
          ? { from: center(carried), to: center(own) }
          : { from: center(own), to: center(carried) }
        : null,
      ghost: moved ? carried : null,
    });
  }
  return markers;
}

/**
 * Where an item is in the frame the viewer's panes share: the new page's
 * coordinates, or the old page's own when the new file has no such page.
 */
export function referenceBox(item: ChangeItem, page: PageReport): Rect | null {
  if (item.newBox) return item.newBox;
  if (!item.oldBox) return null;
  return page.new === null ? item.oldBox : applyToRect(page.transform, item.oldBox);
}

/** The marker at `point` (page coordinates); the smallest one if several. */
export function pickMarker(markers: readonly Marker[], point: Point, slop: number): string | null {
  let best: Marker | null = null;
  for (const marker of markers) {
    if (!containsPoint(marker.box, point, slop)) continue;
    if (!best || marker.box.width * marker.box.height < best.box.width * best.box.height) {
      best = marker;
    }
  }
  return best?.id ?? null;
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Replaces boxes that overlap by their common bounds, until none overlap.
 * Display only: it makes the cut-outs of the dimming veil disjoint.
 */
export function mergeOverlapping(boxes: readonly Rect[]): Rect[] {
  let current = boxes.map((b) => ({ ...b }));
  for (;;) {
    const out: Rect[] = [];
    let merged = false;
    for (const box of current) {
      const hit = out.findIndex((o) => overlaps(o, box));
      if (hit < 0) {
        out.push(box);
        continue;
      }
      const o = out[hit]!;
      const x = Math.min(o.x, box.x);
      const y = Math.min(o.y, box.y);
      out[hit] = {
        x,
        y,
        width: Math.max(o.x + o.width, box.x + box.width) - x,
        height: Math.max(o.y + o.height, box.y + box.height) - y,
      };
      merged = true;
    }
    if (!merged) return out;
    current = out;
  }
}
