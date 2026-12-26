import type { RenderRegion } from '../core/engine';
import { center, unionRect, type Point, type Rect, type Size } from '../core/geometry';
import { layerAt } from '../core/apart';
import { meanScale, registerRect, unregisterRect } from '../core/registration';
import { changesInMoved, type ChangeItem, type PageReport, type PageSpan } from '../core/report';
import { placeOn, standsAt } from './markers';
import { clampPan, panBy, zoomAt, type ViewTransform } from './viewMath';

// Where the detail bar looks: a crop of the old page and one of the new page
// around the selected item. Pure; drawing them is the Crop component's part.

// Around the item: this share of its larger side, but at least this many
// points; and at most so many. With the whole share of a long line of text
// over and under it, the line was drawn smaller than on the page beside it,
// too small to read.
const CONTEXT_SHARE = 0.75;
const CONTEXT_MIN = 14;
const CONTEXT_MAX = 40;
// Small things are enlarged no further than this (CSS pixels per point).
const MAX_SCALE = 8;
// A note is there to be read: its letters are drawn this high, up to twice as
// high (CSS pixels), though not all of it may have room then. No other text is
// drawn higher than that either: what a label is of stands beside it.
const LEGIBLE = 10;

/**
 * The regions of the old and the new page to show for an item, for a crop of
 * `pane` CSS pixels. `scale` is CSS pixels per point of that page. A side is
 * null when its file has no such page. Of a note that does not fit, what
 * changed first is shown, or how it begins.
 */
export function cropRegions(
  item: ChangeItem,
  page: PageReport,
  pane: Size,
): { old: RenderRegion | null; new: RenderRegion | null } {
  const t = page.transform;
  const paired = page.old !== null && page.new !== null;
  // The item's place on each page; where it has none on one side, where it
  // would stand there (a row of a table), or the place of the other side
  // carried over as the pages were compared.
  const r = item.newBox ? layerAt(page, 'new', item.newBox) : item.oldBox ? layerAt(page, 'old', item.oldBox) : page.registration;
  const oldBox = standsAt(item, 'old') ?? (item.oldBox || paired ? placeOn(item, page, 'old') : null);
  const newBox = standsAt(item, 'new') ?? (item.newBox || paired ? placeOn(item, page, 'new') : null);
  const oldRect = page.old !== null ? oldBox : null;
  const newRect = page.new !== null ? newBox : null;
  if (!oldRect && !newRect) return { old: null, new: null };

  // One scale for both, measured in the new page's points.
  const oldToNew = !paired ? 1 : r === page.registration ? t.scale : meanScale(r);
  const width = Math.max(newRect?.width ?? 0, (oldRect?.width ?? 0) * oldToNew);
  const height = Math.max(newRect?.height ?? 0, (oldRect?.height ?? 0) * oldToNew);
  const context =
    item.target === 'page' ? 0 : Math.min(CONTEXT_MAX, Math.max(CONTEXT_MIN, CONTEXT_SHARE * Math.max(width, height)));
  const fits = Math.min(
    pane.width / (width + 2 * context),
    pane.height / (height + 2 * context),
    item.target === 'page' ? Infinity : MAX_SCALE,
  );
  const size = item.newAttrs?.size ?? (item.oldAttrs?.size ?? 0) * oldToNew;
  /** Words in the lines of a note, or all of its lines. */
  const isNote =
    item.target === 'text' && size > 0 && (item.oldSpans !== undefined || item.newSpans !== undefined || Math.min(width, height) > 1.6 * size);
  const readable = item.target === 'text' && size > 0 ? 2 * (LEGIBLE / size) : Infinity;
  const scale = Math.min(readable, isNote ? Math.max(LEGIBLE / size, fits) : fits);
  // Of numbers that changed, the text they are of comes after them.
  const begins = isNote && (item.renumbered || (item.newValue !== null && item.context?.startsWith(item.newValue)));

  const around = (rect: Rect, spans: readonly PageSpan[] | undefined, pageIndex: number, pageScale: number): RenderRegion => {
    const [shownWidth, shownHeight] = [pane.width / pageScale, pane.height / pageScale];
    const first = (isNote && spans?.[0]?.box) || rect;
    return {
      pageIndex,
      scale: pageScale,
      x: begins ? rect.x - TEXT_CONTEXT : startOf([rect.x, rect.width], [first.x, first.width], shownWidth),
      y: startOf([rect.y, rect.height], [first.y, first.height], shownHeight),
    };
  };
  const [inMoved] = changesInMoved(item);
  const old = oldRect && around(oldRect, inMoved?.oldSpans ?? item.oldSpans, page.old!, scale * oldToNew);
  const now = newRect && around(newRect, inMoved?.newSpans ?? item.newSpans, page.new!, scale);
  if (isNote && old && now) {
    // Of words that are not there: the same part of the page as where they are.
    if (!item.newBox) now.x = near(registerRect(r, { ...oldRect, x: old.x }).x, newRect.x, pane.width / now.scale);
    if (!item.oldBox) old.x = near(unregisterRect(r, { ...newRect, x: now.x }).x, oldRect.x, pane.width / old.scale);
  }
  return { old, new: now };
}

/** The picture that begins at `from`, moved on only as far as it takes to have a place in it. */
function near(from: number, place: number, shown: number): number {
  return Math.min(place - TEXT_CONTEXT, Math.max(from, place + TEXT_CONTEXT - shown));
}

/**
 * From where a picture shows something, in one direction: all of it in the
 * middle; or where there is no room for that, its beginning, as far as `first`
 * is in the picture then.
 */
function startOf([start, length]: readonly [number, number], [from, reach]: readonly [number, number], shown: number): number {
  if (length <= shown) return start + length / 2 - shown / 2;
  const least = from + reach + TEXT_CONTEXT - shown;
  return Math.min(from - TEXT_CONTEXT, Math.max(start - TEXT_CONTEXT, least));
}

// Flowing text is there to be read: it is shown at between life size and
// twice that (CSS pixels per point), with this much of the page around it.
const TEXT_MIN_SCALE = 1;
const TEXT_MAX_SCALE = 2;
const TEXT_CONTEXT = 16;

/** What a crop shows once the picture it came up with, `first`, was zoomed and moved in its frame. */
export const regionSeen = (first: RenderRegion, { scale, tx, ty }: ViewTransform): RenderRegion => ({
  pageIndex: first.pageIndex,
  scale: first.scale * scale,
  x: first.x - tx / (first.scale * scale),
  y: first.y - ty / (first.scale * scale),
});

// From all of a large sheet to a hair line; no larger than that is of any use.
const LOOK_MAX_SCALE = 32;

/** What the reader does to a crop: larger or smaller by a factor about a point of it, or moved. */
export type Look = { at: Point; factor: number } | { dx: number; dy: number };

/**
 * A crop, seen in the way of `view` so far, zoomed or moved: smaller until all
 * of the sheet is in the frame (or as it came up, where that is smaller), and
 * moved as long as some of the sheet is in it.
 */
export function lookAt(view: ViewTransform, look: Look, first: RenderRegion, sheet: Size, pane: Size): ViewTransform {
  const extent = { x: -first.x * first.scale, y: -first.y * first.scale, width: sheet.width * first.scale, height: sheet.height * first.scale };
  if (!('at' in look)) return clampPan(panBy(view, look.dx, look.dy), extent, pane);
  const least = Math.min(1, pane.width / extent.width, pane.height / extent.height);
  const most = Math.max(1, LOOK_MAX_SCALE / first.scale);
  const scale = Math.min(Math.max(view.scale * look.factor, least), most);
  return clampPan(zoomAt(view, look.at, scale / view.scale), extent, pane);
}

/** An item's lines on one page of a file; of text that moved and changed, what changed first in it. */
interface OnPage {
  page: number;
  rect: Rect;
  changed: Rect | null;
}

/**
 * …on the first page it is on; of text that moved and changed, on the page
 * where `changed`, its first change, is.
 */
function firstPage(spans: readonly PageSpan[] | undefined, changed: PageSpan | undefined): OnPage | null {
  const first = changed ?? spans?.[0];
  if (!first) return null;
  const rect = (spans ?? [])
    .filter((span) => span.page === first.page)
    .reduce((all, span) => unionRect(all, span.box), first.box);
  return { page: first.page, rect, changed: changed?.box ?? null };
}

/**
 * The same for an item of flowing text: where it is in each file, on the
 * first page it is on there; where a file has nothing of it, the place it
 * would stand at. Both at one scale. A passage that does not fit is shown
 * from its beginning, or as far on as it takes to see where it changed.
 */
export function flowCropRegions(
  item: ChangeItem,
  pane: Size,
): { old: RenderRegion | null; new: RenderRegion | null } {
  const [inMoved] = changesInMoved(item);
  const older = firstPage(item.oldSpans, inMoved?.oldSpans[0]);
  const newer = firstPage(item.newSpans, inMoved?.newSpans[0]);
  const width = Math.max(older?.rect.width ?? 0, newer?.rect.width ?? 0);
  const height = Math.max(older?.rect.height ?? 0, newer?.rect.height ?? 0);
  const scale = Math.min(
    TEXT_MAX_SCALE,
    Math.max(
      TEXT_MIN_SCALE,
      Math.min(pane.width / (width + 2 * TEXT_CONTEXT), pane.height / (height + 2 * TEXT_CONTEXT)),
    ),
  );
  const shownWidth = pane.width / scale;
  const shownHeight = pane.height / scale;
  const around = (at: OnPage | null): RenderRegion | null => {
    if (!at) return null;
    const { rect, changed } = at;
    const c = center(rect);
    const beginning = (from: 'x' | 'y', along: 'width' | 'height', shown: number) =>
      changed ? startOf([rect[from], rect[along]], [changed[from], changed[along]], shown) : rect[from] - TEXT_CONTEXT;
    return {
      pageIndex: at.page,
      scale,
      x: rect.width + 2 * TEXT_CONTEXT <= shownWidth ? c.x - shownWidth / 2 : beginning('x', 'width', shownWidth),
      y: rect.height + 2 * TEXT_CONTEXT <= shownHeight ? c.y - shownHeight / 2 : beginning('y', 'height', shownHeight),
    };
  };
  return { old: around(older), new: around(newer) };
}
