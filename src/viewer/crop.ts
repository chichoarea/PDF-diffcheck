import type { RenderRegion } from '../core/engine';
import { center, unionRect, type Rect, type Size } from '../core/geometry';
import { registerRect, unregisterRect } from '../core/registration';
import type { ChangeItem, PageReport, PageSpan } from '../core/report';

// Where the detail bar looks: a crop of the old page and one of the new page
// around the selected item. Pure; drawing them is the Crop component's part.

// Around the item: this share of its larger side, but at least this many points.
const CONTEXT_SHARE = 0.75;
const CONTEXT_MIN = 14;
// Small things are enlarged no further than this (CSS pixels per point).
const MAX_SCALE = 8;

/**
 * The regions of the old and the new page to show for an item, for a crop of
 * `pane` CSS pixels. `scale` is CSS pixels per point of that page. A side is
 * null when its file has no such page.
 */
export function cropRegions(
  item: ChangeItem,
  page: PageReport,
  pane: Size,
): { old: RenderRegion | null; new: RenderRegion | null } {
  const t = page.transform;
  const paired = page.old !== null && page.new !== null;
  // The item's place on each page; where it has none on one side, the place
  // of the other side carried over as the pages were compared.
  const r = page.registration;
  const oldBox = item.oldBox ?? (item.newBox && paired ? unregisterRect(r, item.newBox) : null);
  const newBox = item.newBox ?? (item.oldBox && paired ? registerRect(r, item.oldBox) : null);
  const oldRect = page.old !== null ? oldBox : null;
  const newRect = page.new !== null ? newBox : null;
  if (!oldRect && !newRect) return { old: null, new: null };

  // One scale for both, measured in the new page's points.
  const oldToNew = paired ? t.scale : 1;
  const width = Math.max(newRect?.width ?? 0, (oldRect?.width ?? 0) * oldToNew);
  const height = Math.max(newRect?.height ?? 0, (oldRect?.height ?? 0) * oldToNew);
  const context =
    item.target === 'page' ? 0 : Math.max(CONTEXT_MIN, CONTEXT_SHARE * Math.max(width, height));
  const scale = Math.min(
    pane.width / (width + 2 * context),
    pane.height / (height + 2 * context),
    item.target === 'page' ? Infinity : MAX_SCALE,
  );

  const around = (rect: Rect, pageIndex: number, pageScale: number): RenderRegion => {
    const c = center(rect);
    return {
      pageIndex,
      scale: pageScale,
      x: c.x - pane.width / 2 / pageScale,
      y: c.y - pane.height / 2 / pageScale,
    };
  };
  return {
    old: oldRect && around(oldRect, page.old!, scale * oldToNew),
    new: newRect && around(newRect, page.new!, scale),
  };
}

// Flowing text is there to be read: it is shown at between life size and
// twice that (CSS pixels per point), with this much of the page around it.
const TEXT_MIN_SCALE = 1;
const TEXT_MAX_SCALE = 2;
const TEXT_CONTEXT = 16;

/** An item's lines on the first page it is on in a file. */
function firstPage(spans: readonly PageSpan[] | undefined): { page: number; rect: Rect } | null {
  const first = spans?.[0];
  if (!first) return null;
  const rect = spans!
    .filter((span) => span.page === first.page)
    .reduce((all, span) => unionRect(all, span.box), first.box);
  return { page: first.page, rect };
}

/**
 * The same for an item of flowing text: where it is in each file, on the
 * first page it is on there; where a file has nothing of it, the place it
 * would stand at. Both at one scale. A passage that does not fit is shown
 * from its beginning.
 */
export function flowCropRegions(
  item: ChangeItem,
  pane: Size,
): { old: RenderRegion | null; new: RenderRegion | null } {
  const older = firstPage(item.oldSpans);
  const newer = firstPage(item.newSpans);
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
  const around = (at: { page: number; rect: Rect } | null): RenderRegion | null => {
    if (!at) return null;
    const { rect } = at;
    const c = center(rect);
    return {
      pageIndex: at.page,
      scale,
      x: rect.width + 2 * TEXT_CONTEXT <= shownWidth ? c.x - shownWidth / 2 : rect.x - TEXT_CONTEXT,
      y: rect.height + 2 * TEXT_CONTEXT <= shownHeight ? c.y - shownHeight / 2 : rect.y - TEXT_CONTEXT,
    };
  };
  return { old: around(older), new: around(newer) };
}
