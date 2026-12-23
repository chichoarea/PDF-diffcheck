import {
  applyToRect,
  center,
  containsPoint,
  unionRect,
  type Point,
  type Rect,
} from '../core/geometry';
import { registerRect, unregisterRect } from '../core/registration';
import { isOnPage, type ChangeItem, type ChangeKind, type ChangePart, type PageReport } from '../core/report';
import type { Room } from '../core/room';
import { lineBlocks } from './lineBlocks';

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
  /** …and what of it is not in the new one, for where all of it has no room. */
  short?: string;
  /** Page by page: where the label can stand without covering anything (see labelSpots). */
  room?: Room;
  /** Moved items: a line from the old place to the new place… */
  link: { from: Point; to: Point } | null;
  /** …and the outline of the place on the other side. */
  ghost: Rect | null;
  /**
   * Nothing of the item is on this page; the box has no width and stands
   * where the text (flowing text, or a note), or a column of a table, would
   * be. Drawn as a caret.
   */
  caret?: boolean;
  /** Flowing text: the box is filled lightly, like words marked with a highlighter. */
  tint?: boolean;
  /** The box is a cell of a table, with another cell right above it, not the text itself. */
  cell?: boolean;
}

/** An item that marks cells of a table that changed, one by one. */
export const isOfCells = (item: ChangeItem): boolean => item.target === 'table' && (item.table?.part === 'cell' || item.table?.part === 'head');

export type Side = 'old' | 'new';

export const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Where the line from the middle of a box to a point leaves the box. */
function edgeTowards(box: Rect, { x, y }: Point): Point {
  const middle = center(box);
  const [dx, dy] = [x - middle.x, y - middle.y];
  const part = Math.min(1, dx === 0 ? 1 : box.width / 2 / Math.abs(dx), dy === 0 ? 1 : box.height / 2 / Math.abs(dy));
  return { x: middle.x + dx * part, y: middle.y + dy * part };
}

/** The line from one box to another, from edge to edge; none between two that overlap, whose outlines say it all. */
const linkBetween = (from: Rect, to: Rect) =>
  overlaps(from, to) ? null : { from: edgeTowards(from, center(to)), to: edgeTowards(to, center(from)) };

/**
 * Where a row or a column of a table, or a sentence of a note, would stand on
 * the side that has none of it: the line it would be at, between those that
 * are there. Null for anything else: that has a box of its own there, or its
 * place is where the other side has it.
 */
export function standsAt(item: ChangeItem, side: Side): Rect | null {
  const [own, spans] = side === 'new' ? [item.newBox, item.newSpans] : [item.oldBox, item.oldSpans];
  if (own || !spans || spans.length === 0) return null;
  return spans.map((span) => span.box).reduce(unionRect);
}

/** Where the box that an item has on the other side is on this one, as the pages were compared. */
function carriedTo(side: Side, item: ChangeItem, { registration }: PageReport): Rect | null {
  if (side === 'new') return item.oldBox && registerRect(registration, item.oldBox);
  return item.newBox && unregisterRect(registration, item.newBox);
}

/**
 * Where an item is on one side; where it has no box there, the other side's,
 * carried over. Lines that changed are at one place, with those they took the
 * place of: a mark a little further along its wall is seen to be that only
 * where both sides show the same piece of it.
 */
export function placeOn(item: ChangeItem, page: PageReport, side: Side): Rect | null {
  const own = side === 'new' ? item.newBox : item.oldBox;
  const carried = carriedTo(side, item, page);
  if (own && carried && item.target === 'stroke' && item.kind === 'changed') return unionRect(own, carried);
  return own ?? carried;
}

interface Place {
  box: Rect;
  /** What changed here, for what was there before; null where a change only goes on. */
  change: Pick<ChangePart, 'oldValue' | 'newValue'> | null;
  /** Which of the spans of the item it begins with. */
  at: number;
}

/**
 * The places of an item one by one, as they are framed: each cell of a table;
 * of a note, the words of each change, which over several lines are as few
 * frames as there can be. Each change of a note says where on the new page it
 * begins; on the old one that is known where each has one place.
 */
function placesOf(item: ChangeItem, spans: readonly { box: Rect }[], side: Side): Place[] {
  const parts = item.parts ?? [];
  if (item.target === 'table') return spans.map(({ box }, at) => ({ box, change: parts[at] ?? item, at }));
  const boxes = spans.map(({ box }) => box);
  if (parts.length === 0) return lineBlocks(boxes, true).map(({ box, first }, n) => ({ box, change: n === 0 ? item : null, at: first }));
  const begins = new Map<number, ChangePart>();
  if (side === 'new') for (const part of parts) if (part.span !== undefined && !begins.has(part.span)) begins.set(part.span, part);
  if (side === 'old' && spans.length === parts.length) parts.forEach((part, n) => begins.set(n, part));
  const starts = [...new Set([0, ...begins.keys()])].sort((a, b) => a - b);
  return starts.flatMap((start, n) =>
    lineBlocks(boxes.slice(start, starts[n + 1]), true).map(({ box, first }) => ({
      box,
      change: (first === 0 && begins.get(start)) || null,
      at: start + first,
    })),
  );
}

/**
 * Markers for one side of one page pair. Every item is shown on both sides:
 * where an item has no box on this side (an addition seen on the old page, a
 * removal seen on the new page), the other side's box is carried over as the
 * pages were compared: by the registration, each direction scaled on its own.
 * A change in a table is marked cell by cell, one in a note word by word;
 * what the other side has none of, where it would stand (see standsAt). `part`
 * gives what of an old value is not in the new one, where that is less than
 * all of it.
 */
export function markersFor(
  items: readonly ChangeItem[],
  page: PageReport,
  side: Side,
  options: { showMoved: boolean; part?: (oldValue: string, newValue: string) => string | null },
): Marker[] {
  if ((side === 'old' ? page.old : page.new) === null) return [];
  /** The old value of a change, and where on the new page there is room for it. */
  const labelOf = ({ oldValue, newValue }: Pick<ChangePart, 'oldValue' | 'newValue'>, room: Room | undefined) => {
    if (oldValue === null || oldValue === newValue) return { label: null };
    const short = newValue === null ? null : options.part?.(oldValue, newValue);
    return { label: oldValue, ...(short ? { short } : {}), ...(room ? { room } : {}) };
  };

  const markers: Marker[] = [];
  for (const item of items) {
    // The same change on several pages stands at the same place on each of them.
    if (!isOnPage(item, page.index)) continue;
    if (item.kind === 'moved' && !options.showMoved) continue;
    const spans = side === 'new' ? item.newSpans : item.oldSpans;
    if (spans && spans.length > 0) {
      for (const { box, change, at } of placesOf(item, spans, side)) {
        const label = side === 'new' && item.kind === 'changed' && change ? labelOf(change, item.room?.[at]) : { label: null };
        const shape = box.width === 0 ? { caret: true } : isOfCells(item) ? { cell: true } : {};
        markers.push({ id: item.id, kind: item.kind, box, ...label, link: null, ghost: null, ...shape });
      }
      continue;
    }
    const box = placeOn(item, page, side);
    if (!box) continue;

    const other = item.kind === 'moved' && item.oldBox && item.newBox ? carriedTo(side, item, page) : null;
    markers.push({
      id: item.id,
      kind: item.kind,
      box,
      ...(side === 'new' && item.kind === 'changed' ? labelOf(item, item.room?.[0]) : { label: null }),
      // A table or a note laid out otherwise did not go from one place to the other.
      link: other && !item.table?.relaid && !item.relaid ? (side === 'new' ? linkBetween(other, box) : linkBetween(box, other)) : null,
      ghost: other,
    });
  }
  return markers;
}

/**
 * What is marked in the bar's picture of an item, on one side: of a table,
 * the cells that changed, or where a row or a column would stand; of a note,
 * the words, or where they would be; a label, where it is; the place of
 * lines, among all the others around them. Anything else fills its picture
 * and needs no mark there.
 */
export function cropMarks(item: ChangeItem, page: PageReport, side: Side): Marker[] {
  const isLabel = item.target === 'text' && (side === 'new' ? item.newBox : item.oldBox) !== null;
  const isParted = item.table?.part !== 'table' && (item.oldSpans || item.newSpans);
  return isParted || isLabel || item.target === 'stroke' ? markersFor([item], page, side, { showMoved: true }) : [];
}

/**
 * Where an item is in the frame the viewer's panes share: the new page's
 * coordinates, or the old page's own when the new file has no such page.
 */
export function referenceBox(item: ChangeItem, page: PageReport): Rect | null {
  const there = item.newBox ? placeOn(item, page, 'new') : page.new === null ? null : standsAt(item, 'new');
  if (there) return there;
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
