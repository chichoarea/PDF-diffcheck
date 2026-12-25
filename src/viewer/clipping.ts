import type { RenderRegion } from '../core/engine';
import type { Rect, Size } from '../core/geometry';
import type { ChangeItem, PageReport } from '../core/report';
import { cropRegions } from './crop';
import { placeOn } from './markers';

// The picture of a change that an AI service is shown: the same place in both
// files, side by side. It is like the two pictures of the detail bar, but for
// someone who has not the drawing beside it: more of the sheet round a small
// change, and a frame that says which of all these lines is meant.

/** Each half, in pixels: the two together are as wide as most models look at without making them smaller. */
export const CLIPPING: Size = { width: 760, height: 570 };
/**
 * Small things are enlarged no further than this (pixels per point). The
 * picture is then 190 points wide, 67 mm of paper: a column with the walls
 * that meet it, a dimension with what it measures.
 */
const MOST_SCALE = 4;
/** Between the change and its frame, in pixels. */
const FRAME_ROOM = 6;

export interface Half {
  region: RenderRegion;
  /** Round the change, in pixels of the picture; `absent`: there is nothing of it on this side, and this is where it would be. Null for a whole page. */
  frame: (Rect & { absent: boolean }) | null;
}

/** What of each page to draw, and where the frame goes; null for a file that has no such page. */
export function clippingOf(item: ChangeItem, page: PageReport): { old: Half | null; new: Half | null } {
  const regions = cropRegions(item, page, CLIPPING);
  // Both are drawn at one scale, whatever the scale of each page.
  const less = Math.min(1, MOST_SCALE / Math.max(regions.old?.scale ?? 0, regions.new?.scale ?? 0));
  const wider = (region: RenderRegion | null): RenderRegion | null => {
    if (!region) return null;
    const scale = region.scale * less;
    const more = (length: number) => (length / scale - length / region.scale) / 2;
    return { ...region, scale, x: region.x - more(CLIPPING.width), y: region.y - more(CLIPPING.height) };
  };
  const [old, now] = [wider(regions.old), wider(regions.new)];
  const framed = (region: RenderRegion | null, side: 'old' | 'new'): Rect | null => {
    const box = item.target === 'page' || !region ? null : side === 'old' ? item.oldBox && placeOn(item, page, 'old') : item.newBox && placeOn(item, page, 'new');
    if (!box || !region) return null;
    return {
      x: (box.x - region.x) * region.scale - FRAME_ROOM,
      y: (box.y - region.y) * region.scale - FRAME_ROOM,
      width: box.width * region.scale + 2 * FRAME_ROOM,
      height: box.height * region.scale + 2 * FRAME_ROOM,
    };
  };
  const frames = { old: framed(old, 'old'), new: framed(now, 'new') };
  const half = (region: RenderRegion | null, own: Rect | null, other: Rect | null): Half | null => {
    // Both halves look at the same place: where one has nothing, it would be where the other has it.
    const at = own ?? other;
    return region && { region, frame: at && { ...at, absent: own === null } };
  };
  return { old: half(old, frames.old, frames.new), new: half(now, frames.new, frames.old) };
}
