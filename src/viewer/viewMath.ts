// Pure view geometry. No DOM here, so it is tested in Node.
//
// A view maps page points (pt, origin top-left) to pane pixels (CSS px):
//   screen = page * scale + (tx, ty)

import type { Point, Rect, Similarity, Size } from '../core/geometry';
import type { Registration } from '../core/registration';

export type { Point, Size };

export interface ViewTransform {
  /** CSS pixels per PDF point. */
  scale: number;
  tx: number;
  ty: number;
}

/** Fixed limits (no settings page). 48 px/pt is 3600 % at 96 dpi. */
export const MIN_SCALE = 0.02;
export const MAX_SCALE = 48;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The view that shows all of `extent` (reference-frame points) centred in the pane. */
export function fitTransform(extent: Rect, pane: Size, padding = 16): ViewTransform {
  const availableWidth = Math.max(1, pane.width - 2 * padding);
  const availableHeight = Math.max(1, pane.height - 2 * padding);
  const scale = clamp(
    Math.min(availableWidth / extent.width, availableHeight / extent.height),
    MIN_SCALE,
    MAX_SCALE,
  );
  return {
    scale,
    tx: (pane.width - extent.width * scale) / 2 - extent.x * scale,
    ty: (pane.height - extent.height * scale) / 2 - extent.y * scale,
  };
}

/**
 * The view that shows `extent` as wide as the pane, from its top: how a
 * document is read. What does not fit in the height is below.
 */
export function fitWidthTransform(extent: Rect, pane: Size, padding = 8): ViewTransform {
  const scale = clamp(Math.max(1, pane.width - 2 * padding) / extent.width, MIN_SCALE, MAX_SCALE);
  return {
    scale,
    tx: (pane.width - extent.width * scale) / 2 - extent.x * scale,
    // From the top; a page that is shorter than the pane sits in the middle.
    ty: Math.max(padding, (pane.height - extent.height * scale) / 2) - extent.y * scale,
  };
}

/** Zooms by `factor`, keeping the page point under `focus` (pane px) in place. */
export function zoomAt(view: ViewTransform, focus: Point, factor: number): ViewTransform {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  if (scale === view.scale) return view;
  const k = scale / view.scale;
  return {
    scale,
    tx: focus.x - (focus.x - view.tx) * k,
    ty: focus.y - (focus.y - view.ty) * k,
  };
}

export function panBy(view: ViewTransform, dx: number, dy: number): ViewTransform {
  return { scale: view.scale, tx: view.tx + dx, ty: view.ty + dy };
}

/**
 * Two fingers moved: how far what is between them went (`dx`, `dy`), and how
 * much larger it is about the point between them now.
 */
export function pinchBetween(
  before: readonly [Point, Point],
  now: readonly [Point, Point],
): { dx: number; dy: number; at: Point; factor: number } {
  const middle = ([a, b]: readonly [Point, Point]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const apart = ([a, b]: readonly [Point, Point]) => Math.hypot(a.x - b.x, a.y - b.y);
  const [from, at] = [middle(before), middle(now)];
  const [was, is] = [apart(before), apart(now)];
  return { dx: at.x - from.x, dy: at.y - from.y, at, factor: was > 0 && is > 0 ? is / was : 1 };
}

/** Keeps at least `keep` px of `extent` inside the pane so it cannot be lost. */
export function clampPan(view: ViewTransform, extent: Rect, pane: Size, keep = 64): ViewTransform {
  const left = extent.x * view.scale;
  const top = extent.y * view.scale;
  const width = extent.width * view.scale;
  const height = extent.height * view.scale;
  const keepX = Math.min(keep, width, pane.width);
  const keepY = Math.min(keep, height, pane.height);
  const tx = clamp(view.tx, keepX - width - left, pane.width - keepX - left);
  const ty = clamp(view.ty, keepY - height - top, pane.height - keepY - top);
  return tx === view.tx && ty === view.ty ? view : { scale: view.scale, tx, ty };
}

/**
 * The view of one layer, given the shared view of the reference frame and the
 * layer's own placement in that frame (old pages sit in the new page's frame
 * through the alignment transform).
 */
export function composeView(view: ViewTransform, frame: Similarity): ViewTransform {
  return {
    scale: view.scale * frame.scale,
    tx: view.tx + view.scale * frame.dx,
    ty: view.ty + view.scale * frame.dy,
  };
}

/**
 * The view moved by less than a pixel, onto whole pixels of the screen: what
 * was drawn at its size covers them one to one there, and is as sharp while it
 * is moved as when it stands.
 */
export const onPixels = ({ scale, tx, ty }: ViewTransform, devicePixelRatio: number): ViewTransform => ({
  scale,
  tx: Math.round(tx * devicePixelRatio) / devicePixelRatio,
  ty: Math.round(ty * devicePixelRatio) / devicePixelRatio,
});

/** Pane pixels → points in the frame that `view` maps from. */
export function toPagePoint(view: ViewTransform, p: Point): Point {
  return { x: (p.x - view.tx) / view.scale, y: (p.y - view.ty) / view.scale };
}

/** What is at the middle of the pane, and at what scale. */
export interface ViewCenter {
  x: number;
  y: number;
  scale: number;
}

export function centerOf(view: ViewTransform, pane: Size): ViewCenter {
  const c = toPagePoint(view, { x: pane.width / 2, y: pane.height / 2 });
  return { x: c.x, y: c.y, scale: view.scale };
}

export function viewFromCenter(c: ViewCenter, pane: Size): ViewTransform {
  const scale = clamp(c.scale, MIN_SCALE, MAX_SCALE);
  return { scale, tx: pane.width / 2 - c.x * scale, ty: pane.height / 2 - c.y * scale };
}

/** A point on the way from one view to another; t in [0, 1]. Zoom is geometric. */
export function interpolateView(from: ViewCenter, to: ViewCenter, t: number): ViewCenter {
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    scale: from.scale * (to.scale / from.scale) ** t,
  };
}

// Jumping to a change: show it with this much of its surroundings, never
// closer than FOCUS_MAX_SCALE and never further out than the fitted page.
// Nor closer than FOCUS_MAX_ZOOM times the fitted page: a third of the page
// stays in sight, so that it shows where on the page the change is. The bar
// below the page shows the change itself up close.
const FOCUS_CONTEXT = 4;
const FOCUS_MIN_REGION = 160;
const FOCUS_MAX_SCALE = 6;
const FOCUS_MAX_ZOOM = 3;

/** The view that brings `target` to the middle of the pane with context around it. */
export function focusCenter(target: Rect, pane: Size, fitScale: number): ViewCenter {
  const regionWidth = Math.max(target.width * FOCUS_CONTEXT, FOCUS_MIN_REGION);
  const regionHeight = Math.max(target.height * FOCUS_CONTEXT, FOCUS_MIN_REGION);
  const wanted = Math.min(pane.width / regionWidth, pane.height / regionHeight);
  return {
    x: target.x + target.width / 2,
    y: target.y + target.height / 2,
    scale: Math.max(Math.min(wanted, FOCUS_MAX_SCALE, fitScale * FOCUS_MAX_ZOOM), fitScale),
  };
}

/**
 * The view that brings a line of text (`target`) of a page (`extent`) into
 * the middle of the pane at `scale`. Across, the page stays where it is as
 * long as it fits; only a page wider than the pane is moved to the line.
 */
export function lineCenter(target: Rect, extent: Rect, pane: Size, scale: number): ViewCenter {
  const fits = extent.width * scale <= pane.width;
  const middle = target.x + target.width / 2;
  // Wider than the pane: the line's middle, but never past the page's edge.
  const half = pane.width / 2 / scale;
  const x = fits
    ? extent.x + extent.width / 2
    : clamp(middle, extent.x + half, extent.x + extent.width - half);
  return { x, y: target.y + target.height / 2, scale };
}

const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 800;
const MAX_STEP = 4;

// Below this many pixels, a Ctrl + wheel event is a step of a pinch, not a notch.
const PINCH_STEP_PX = 50;

/** Zoom factor for one wheel event. A mouse-wheel notch (100 px) is about ×1.2. */
export function wheelFactor(event: {
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}): number {
  const unit = event.deltaMode === 1 ? LINE_HEIGHT_PX : event.deltaMode === 2 ? PAGE_HEIGHT_PX : 1;
  // A trackpad pinch arrives as Ctrl + wheel in steps of a few pixels, so
  // those zoom faster. A mouse wheel turned with Ctrl held zooms as without.
  const pinch = event.ctrlKey && event.deltaMode === 0 && Math.abs(event.deltaY) < PINCH_STEP_PX;
  const sensitivity = pinch ? 0.01 : 0.0018;
  return clamp(Math.exp(-event.deltaY * unit * sensitivity), 1 / MAX_STEP, MAX_STEP);
}

// A document (read at the width of its page) scrolls with the wheel instead,
// and turns the page when the wheel is turned on at its top or bottom.

/** How far one wheel event scrolls a document, in pane pixels: positive is down and right. */
export function wheelDelta(
  event: { deltaX: number; deltaY: number; deltaMode: number; shiftKey: boolean },
  pane: Size,
): Point {
  const unit = event.deltaMode === 1 ? LINE_HEIGHT_PX : event.deltaMode === 2 ? pane.height : 1;
  // Shift turns a plain wheel sideways; a trackpad already says which way.
  if (event.shiftKey && event.deltaX === 0) return { x: event.deltaY * unit, y: 0 };
  return { x: event.deltaX * unit, y: event.deltaY * unit };
}

/** The range of one axis of a view that keeps the page's edges at the padding, or null if it all fits. */
function scrollRange(start: number, length: number, scale: number, size: number, padding: number) {
  const first = padding - start * scale;
  const last = size - padding - (start + length) * scale;
  return last < first ? { first, last } : null;
}

/** Moves `offset` by `delta` within the range; an offset already past an end is not pulled back. */
function scrollAxis(offset: number, delta: number, range: { first: number; last: number } | null): number {
  if (!range || delta === 0) return offset;
  const next = offset - delta;
  return delta > 0 ? Math.max(next, Math.min(offset, range.last)) : Math.min(next, Math.max(offset, range.first));
}

/**
 * Scrolls a document's view by `delta` pane pixels, as far as the page goes:
 * its bottom stops at the bottom of the pane and its top at the top, with
 * the padding of fitWidthTransform. A page that fits does not move.
 */
export function scrollWithin(view: ViewTransform, extent: Rect, pane: Size, delta: Point, padding = 8): ViewTransform {
  const tx = scrollAxis(view.tx, delta.x, scrollRange(extent.x, extent.width, view.scale, pane.width, padding));
  const ty = scrollAxis(view.ty, delta.y, scrollRange(extent.y, extent.height, view.scale, pane.height, padding));
  return tx === view.tx && ty === view.ty ? view : { scale: view.scale, tx, ty };
}

/**
 * A document's view moved no more than it takes to leave no gap above or
 * below its page, nor beside it; a page that fits is in the middle.
 */
export function withinPage(view: ViewTransform, extent: Rect, pane: Size, padding = 8): ViewTransform {
  const axis = (offset: number, start: number, length: number, size: number) => {
    const range = scrollRange(start, length, view.scale, size, padding);
    return range ? clamp(offset, range.last, range.first) : (size - length * view.scale) / 2 - start * view.scale;
  };
  return {
    scale: view.scale,
    tx: axis(view.tx, extent.x, extent.width, pane.width),
    ty: axis(view.ty, extent.y, extent.height, pane.height),
  };
}

/** Whether the view is at the top and at the bottom of the page. */
export interface PageEnds {
  start: boolean;
  end: boolean;
}

/** Where the view is: a page that fits in the height is at both ends. */
export function scrollEnds(view: ViewTransform, extent: Rect, pane: Size, padding = 8): PageEnds {
  const range = scrollRange(extent.y, extent.height, view.scale, pane.height, padding);
  if (!range) return { start: true, end: true };
  return { start: view.ty >= range.first - 0.5, end: view.ty <= range.last + 0.5 };
}

/**
 * The view of another page of a document at the zoom of `view`: from its
 * top, or from its bottom when turned back to. Across, where the last page
 * was, within the edges of the new one. A page that fits in the pane, either
 * way, is in the middle of it, as fitWidthTransform puts it.
 */
export function arriveAt(view: ViewTransform, extent: Rect, pane: Size, at: 'start' | 'end', padding = 8): ViewTransform {
  const { scale } = view;
  const across = scrollRange(extent.x, extent.width, scale, pane.width, padding);
  const down = scrollRange(extent.y, extent.height, scale, pane.height, padding);
  const tx = across
    ? clamp(view.tx, across.last, across.first)
    : (pane.width - extent.width * scale) / 2 - extent.x * scale;
  const ty = down
    ? at === 'start'
      ? down.first
      : down.last
    : (pane.height - extent.height * scale) / 2 - extent.y * scale;
  return { scale, tx, ty };
}

/**
 * Where a document is being read: a line of the page, how far down the pane
 * it is, what part of the page's width is in the middle, and how large it is
 * (1: the page as wide as the pane). Of use for another page, and in a pane
 * of another size, to go on at the same place.
 */
export interface PagePlace {
  /** Points from the top of the page; before its top or past its end, where the pane shows more than the page. */
  y: number;
  /** Pixels from the top of the pane. */
  down: number;
  across: number;
  zoom: number;
}

/** The place at `down` pixels from the top of the pane. */
export function placeAt(view: ViewTransform, extent: Rect, pane: Size, down: number): PagePlace {
  const { x, y } = toPagePoint(view, { x: pane.width / 2, y: down });
  return {
    y: y - extent.y,
    down,
    across: (x - extent.x) / extent.width,
    zoom: view.scale / fitWidthTransform(extent, pane).scale,
  };
}

/** The view of a page that has a place where it says. */
export function viewOfPlace(place: PagePlace, extent: Rect, pane: Size): ViewTransform {
  const scale = clamp(place.zoom * fitWidthTransform(extent, pane).scale, MIN_SCALE, MAX_SCALE);
  return {
    scale,
    tx: pane.width / 2 - (extent.x + place.across * extent.width) * scale,
    ty: place.down - (extent.y + place.y) * scale,
  };
}

/** The part of a page in sight, from its top; null where none of it is. */
export function inSight(view: ViewTransform, extent: Rect, pane: Size): { from: number; to: number } | null {
  const from = Math.max(0, -view.ty / view.scale - extent.y);
  const to = Math.min(extent.height, (pane.height - view.ty) / view.scale - extent.y);
  return to > from ? { from, to } : null;
}

// Wheel events no further apart than this are one turn of the wheel, the
// momentum of a flick on a trackpad included.
const GESTURE_GAP_MS = 200;
// How far a turn of the wheel must go at an end of the page to turn it: a
// notch of a mouse wheel does, a finger resting on a trackpad does not.
const TURN_PX = 50;

/** One turn of the wheel so far. */
export interface WheelGesture {
  /** When its last event came. */
  at: number;
  /** The ends of the page the view was at when it began, while it goes on towards them. */
  ends: PageEnds;
  /** Pixels turned towards those ends. */
  travel: number;
  /** It has turned the page: the rest of it does nothing. */
  turned: boolean;
}

export type WheelAction = 'scroll' | 'next' | 'previous' | 'none';

/**
 * What one wheel event does to a document: scroll it, turn the page, or
 * nothing. A turn of the wheel that began at the bottom of the page and goes
 * on down turns to the next page, one that began at the top and goes on up to
 * the page before. The turn that scrolls to the bottom stops there: the page
 * turns only when the wheel is turned again. The rest of the turn that turned
 * the page does nothing, so a flick turns one page, not several.
 */
export function documentWheel(
  previous: WheelGesture | null,
  now: number,
  dy: number,
  ends: PageEnds,
): { gesture: WheelGesture; action: WheelAction } {
  const gesture: WheelGesture =
    !previous || now - previous.at > GESTURE_GAP_MS
      ? { at: now, ends, travel: 0, turned: false }
      : { ...previous, at: now };
  if (gesture.turned) return { gesture, action: 'none' };
  const step = dy > 0 && gesture.ends.end && ends.end ? 1 : dy < 0 && gesture.ends.start && ends.start ? -1 : 0;
  if (step === 0) {
    // Going away from the end it began at: this turn can no longer turn the page.
    const away = dy === 0 ? gesture : { ...gesture, ends: { start: false, end: false }, travel: 0 };
    return { gesture: away, action: 'scroll' };
  }
  const travel = gesture.travel + Math.abs(dy);
  if (travel < TURN_PX) return { gesture: { ...gesture, travel }, action: 'none' };
  return { gesture: { ...gesture, travel, turned: true }, action: step > 0 ? 'next' : 'previous' };
}

export interface DetailRegion {
  /** Canvas size in device pixels. */
  pxWidth: number;
  pxHeight: number;
  /** Device pixels per PDF point. */
  scale: number;
  /** The region in page points; may overshoot the page by under a pixel. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The part of the page visible in the pane, snapped outward to whole device
 * pixels, so a canvas rendered for it maps 1:1 onto the screen (sharp lines).
 */
export function detailRegion(
  view: ViewTransform,
  page: Size,
  pane: Size,
  devicePixelRatio: number,
): DetailRegion | null {
  const left = Math.max(view.tx, 0);
  const top = Math.max(view.ty, 0);
  const right = Math.min(view.tx + page.width * view.scale, pane.width);
  const bottom = Math.min(view.ty + page.height * view.scale, pane.height);
  if (right <= left || bottom <= top) return null;

  const x0 = Math.floor(left * devicePixelRatio);
  const y0 = Math.floor(top * devicePixelRatio);
  const pxWidth = Math.ceil(right * devicePixelRatio) - x0;
  const pxHeight = Math.ceil(bottom * devicePixelRatio) - y0;
  const scale = view.scale * devicePixelRatio;
  return {
    pxWidth,
    pxHeight,
    scale,
    x: (x0 - view.tx * devicePixelRatio) / scale,
    y: (y0 - view.ty * devicePixelRatio) / scale,
    width: pxWidth / scale,
    height: pxHeight / scale,
  };
}

/** What to render: `scale` device pixels per point, starting at (x, y). */
export interface RenderWindow {
  scale: number;
  x: number;
  y: number;
  /** Device pixels per point downwards, where that differs from `scale`. */
  scaleY?: number;
}

/**
 * A render window given in the shared frame, expressed for a page that
 * `frame` places in it — so that page, rendered with the result, lands on the
 * same pixels as everything else rendered for the window.
 */
export function regionOnPage(window: RenderWindow, frame: Similarity): RenderWindow {
  return {
    scale: window.scale * frame.scale,
    x: (window.x - frame.dx) / frame.scale,
    y: (window.y - frame.dy) / frame.scale,
  };
}

/**
 * As regionOnPage, for a page placed by a registration, which scales each
 * direction on its own: the old page of 重ね, drawn as it was compared.
 */
export function registeredRegionOnPage(window: RenderWindow, r: Registration): RenderWindow {
  return {
    scale: window.scale * r.scaleX,
    scaleY: window.scale * r.scaleY,
    x: (window.x - r.dx) / r.scaleX,
    y: (window.y - r.dy) / r.scaleY,
  };
}
