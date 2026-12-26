import type { Rect, Similarity } from '../core/geometry';
import { composeView, inSight, scrollEnds, withinPage, type Size, type ViewTransform } from './viewMath';

// The pages of a document as they are scrolled through: one under the other,
// or one alone. Pure geometry, like viewMath.ts, which shows the whole of it
// as it shows a page.

/** The space between two pages, as a share of their width: larger with them, as if they lay on a table. */
const GAP = 1 / 70;

/** A page and where it is in the strip. */
export interface StripPage {
  /** 0-based. */
  page: number;
  /** In its own points. */
  size: Size;
  /** The page's own points → the strip's. */
  frame: Similarity;
  /** What it covers of the strip. */
  rect: Rect;
}

export interface Strip {
  /** In order, with none left out. */
  pages: readonly StripPage[];
  /** From the top of the first page to the bottom of the last. */
  extent: Rect;
}

/**
 * All pages, one under the other. Each is as wide as the others, as each is
 * that is read by itself: a wide table among upright pages is neither cut off
 * nor does it make all of them small.
 */
export function stripOf(sizes: readonly Size[]): Strip {
  const width = sizes[0]?.width ?? 1;
  let y = 0;
  const pages = sizes.map((size, page): StripPage => {
    const scale = width / size.width;
    const rect = { x: 0, y, width, height: size.height * scale };
    y += rect.height + width * GAP;
    return { page, size, frame: { scale, dx: 0, dy: rect.y }, rect };
  });
  const last = pages.at(-1)?.rect;
  return { pages, extent: { x: 0, y: 0, width, height: last ? last.y + last.height : 1 } };
}

/** One page alone, in its own points. */
export function singlePage(sizes: readonly Size[], page: number): Strip {
  const size = sizes[page]!;
  const rect = { x: 0, y: 0, width: size.width, height: size.height };
  return { pages: [{ page, size, frame: { scale: 1, dx: 0, dy: 0 }, rect }], extent: rect };
}

/** A page by its number; undefined where the strip does not have it. */
export const pageOf = (strip: Strip, page: number): StripPage | undefined => strip.pages[page - (strip.pages[0]?.page ?? 0)];

/** Where in the strip a height on one of its pages is. */
export function heightOf(strip: Strip, page: number, y: number): number {
  const { scale, dy } = pageOf(strip, page)!.frame;
  return y * scale + dy;
}

/** A height in the strip, in points from the top of a page: also of one it is not on. */
export const offTop = ({ frame }: StripPage, height: number): number => (height - frame.dy) / frame.scale;

/** The page at a height of the strip; between two of them the nearer one. */
export function nearestPage({ pages }: Strip, height: number): StripPage {
  let [low, high] = [0, pages.length - 1];
  while (low < high) {
    const at = (low + high) >> 1;
    const [here, next] = [pages[at]!.rect, pages[at + 1]!.rect];
    if (height > (here.y + here.height + next.y) / 2) low = at + 1;
    else high = at;
  }
  return pages[low]!;
}

/** A height of the strip on the paper that is there; between two pages, at the edge of the nearer one. */
export function onPaper(strip: Strip, height: number): { page: number; y: number } {
  const on = nearestPage(strip, height);
  return { page: on.page, y: Math.min(on.size.height, Math.max(0, offTop(on, height))) };
}

/** The pages any part of is between two heights. */
export function pagesIn(strip: Strip, from: number, to: number): StripPage[] {
  const found: StripPage[] = [];
  for (let n = strip.pages.indexOf(nearestPage(strip, from)); n < strip.pages.length; n++) {
    const on = strip.pages[n]!;
    if (on.rect.y >= to) break;
    if (on.rect.y + on.rect.height > from) found.push(on);
  }
  return found;
}

/** How a page is shown where the strip is shown so. */
export const viewOfPage = (view: ViewTransform, { frame }: StripPage): ViewTransform => composeView(view, frame);

/** …and the strip, where the page is. */
export function viewOfStrip(own: ViewTransform, { frame }: StripPage): ViewTransform {
  const scale = own.scale / frame.scale;
  return { scale, tx: own.tx - scale * frame.dx, ty: own.ty - scale * frame.dy };
}

/**
 * The view with a page at the top of the pane, or with its end at the bottom,
 * as large as it is in `view`; as far as the strip goes.
 */
export function arriveAtPage(view: ViewTransform, strip: Strip, page: number, pane: Size, at: 'start' | 'end', padding = 8): ViewTransform {
  const { rect } = pageOf(strip, page)!;
  const top = at === 'start' ? padding : pane.height - padding - rect.height * view.scale;
  return withinPage({ ...view, ty: top - rect.y * view.scale }, strip.extent, pane, padding);
}

/**
 * The view with all of a page in sight, moved no further than that takes; with
 * the page from its top, where there is no room for all of it.
 */
export function allOfPage(view: ViewTransform, { rect }: StripPage, pane: Size, padding = 8): ViewTransform {
  const top = rect.y * view.scale + view.ty;
  const lowest = pane.height - padding - rect.height * view.scale;
  return { ...view, ty: view.ty + Math.max(padding, Math.min(top, lowest)) - top };
}

/**
 * The page to name as the one shown: the one that was asked for (`asked`), as
 * long as any of it is there; else the one there is most of, for its size, and
 * of several the topmost. At the very end of the file it is the last one.
 */
export function pageInView(view: ViewTransform, strip: Strip, pane: Size, asked: number | null): number {
  const seen = inSight(view, strip.extent, pane);
  const there = seen ? pagesIn(strip, seen.from, seen.to) : [];
  if (!seen || there.length === 0) return nearestPage(strip, (pane.height / 2 - view.ty) / view.scale).page;
  if (asked !== null && there.some(({ page }) => page === asked)) return asked;
  const ends = scrollEnds(view, strip.extent, pane);
  if (ends.end && !ends.start) return there.at(-1)!.page;
  const share = ({ rect }: StripPage) => (Math.min(rect.y + rect.height, seen.to) - Math.max(rect.y, seen.from)) / rect.height;
  return there.reduce((most, on) => (share(on) > share(most) + 0.001 ? on : most)).page;
}

/**
 * In which order pages (`near`: of these) are drawn: those in sight, the one
 * there is most of first; then those that come next, the way it is scrolled
 * (`way`: 1 down, -1 up), and then those behind; from near to far.
 */
export function drawOrder(strip: Strip, seen: { from: number; to: number }, near: readonly number[], way: 1 | -1): number[] {
  const rank = (page: number): [group: number, far: number] => {
    const { rect } = pageOf(strip, page)!;
    const share = Math.min(rect.y + rect.height, seen.to) - Math.max(rect.y, seen.from);
    if (share > 0) return [0, -share];
    return [rect.y > seen.from === way > 0 ? 1 : 2, -share];
  };
  return near
    .map((page) => ({ page, rank: rank(page) }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1])
    .map(({ page }) => page);
}

/** The pages of which anything is in sight in a view, or no further than `beyond` pixels above or below. */
export const pagesNear = (strip: Strip, view: ViewTransform, pane: Size, beyond: number): StripPage[] =>
  pagesIn(strip, (-beyond - view.ty) / view.scale, (pane.height + beyond - view.ty) / view.scale);

/** The longer side of a page is drawn with no more pixels than this. */
const MOST_PX = 4096;

/**
 * How large a page is drawn, in device pixels per point: as large as it is
 * shown (`shown` pixels per point), so that it is sharp while it is scrolled;
 * but no larger than at the width of the pane (`fit`), and no smaller than at
 * half of it.
 */
export const drawScale = (size: Size, fit: number, shown: number, devicePixelRatio: number): number =>
  Math.min(Math.max(fit / 2, Math.min(fit, shown)) * devicePixelRatio, MOST_PX / Math.max(size.width, size.height));

/** Further than this at once, the eye loses its place. */
const SEEN_PX = 60;
/** …and past so many screens there is nothing to follow. */
const FAR_SCREENS = 2;

/** How the reader last moved a file. */
export interface Moved {
  /** So many pixels down the pane; none where it went to a page at once. */
  by: number;
  /** That is as far as the file goes. */
  toEnd: boolean;
}

/**
 * How a file that goes along with another one, which was moved, comes to its
 * new place, `way` pixels down the pane from where it is (up: less than 0).
 * Where it has further to go than the other one, past text only it has or to
 * another column, it is seen to go there. It never goes the other way than the
 * one the reader goes, for as little as part of a screen: it waits there until
 * the other has come up to it; unless that one is at its end.
 */
export function goesAlong(
  way: number,
  { by, toEnd }: Moved,
  height: number,
  { gliding, continuous }: { gliding: boolean; continuous: boolean },
): 'waits' | 'glides' | 'at once' {
  if (way * by < 0 && !toEnd && Math.abs(way) < height / 2) return 'waits';
  if (continuous && (by === 0 || Math.abs(way) > FAR_SCREENS * height)) return 'at once';
  return gliding || Math.abs(way - by) > SEEN_PX ? 'glides' : 'at once';
}
