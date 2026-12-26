import { describe, expect, it } from 'vitest';
import { unionRect } from '../core/geometry';
import {
  arriveAt,
  centerOf,
  clampPan,
  composeView,
  detailRegion,
  documentWheel,
  fitTransform,
  fitWidthTransform,
  inSight,
  focusCenter,
  interpolateView,
  lineCenter,
  MAX_SCALE,
  MIN_SCALE,
  onPixels,
  panBy,
  pinchBetween,
  placeAt,
  regionOnPage,
  registeredRegionOnPage,
  scrollEnds,
  scrollWithin,
  toPagePoint,
  viewFromCenter,
  viewOfPlace,
  wheelDelta,
  wheelFactor,
  withinPage,
  zoomAt,
  type PageEnds,
  type ViewTransform,
  type WheelAction,
  type WheelGesture,
} from './viewMath';

const A3 = { x: 0, y: 0, width: 1190.55, height: 841.89 };
const pane = { width: 640, height: 800 };

/** Page point (pt) → pane point (CSS px). */
const toScreen = (v: ViewTransform, x: number, y: number) => ({
  x: x * v.scale + v.tx,
  y: y * v.scale + v.ty,
});

describe('fitTransform', () => {
  it('fits the whole page inside the pane, centred, with padding', () => {
    const v = fitTransform(A3, pane, 16);
    const topLeft = toScreen(v, 0, 0);
    const bottomRight = toScreen(v, A3.width, A3.height);
    expect(topLeft.x).toBeCloseTo(16);
    expect(bottomRight.x).toBeCloseTo(pane.width - 16);
    expect(topLeft.y).toBeGreaterThan(16);
    expect(topLeft.y).toBeCloseTo(pane.height - bottomRight.y);
  });

  it('is limited by height for a tall page', () => {
    const v = fitTransform({ x: 0, y: 0, width: 100, height: 1000 }, pane, 0);
    expect(v.scale).toBeCloseTo(0.8);
    expect(v.ty).toBeCloseTo(0);
    expect(v.tx).toBeCloseTo((640 - 80) / 2);
  });

  it('survives a pane smaller than the padding', () => {
    const v = fitTransform(A3, { width: 10, height: 10 }, 16);
    expect(v.scale).toBeGreaterThanOrEqual(MIN_SCALE);
    expect(Number.isFinite(v.tx)).toBe(true);
  });
});

describe('zoomAt', () => {
  it('keeps the page point under the cursor where it is', () => {
    const v0 = fitTransform(A3, pane);
    const focus = { x: 400, y: 300 };
    const pagePoint = { x: (focus.x - v0.tx) / v0.scale, y: (focus.y - v0.ty) / v0.scale };
    const v1 = zoomAt(v0, focus, 2.5);
    expect(v1.scale).toBeCloseTo(v0.scale * 2.5);
    const after = toScreen(v1, pagePoint.x, pagePoint.y);
    expect(after.x).toBeCloseTo(focus.x);
    expect(after.y).toBeCloseTo(focus.y);
  });

  it('stops at the scale limits without drifting', () => {
    const v0: ViewTransform = { scale: MAX_SCALE, tx: -1000, ty: -2000 };
    expect(zoomAt(v0, { x: 10, y: 10 }, 3)).toEqual(v0);
    const v1 = zoomAt({ scale: MIN_SCALE * 1.5, tx: 5, ty: 5 }, { x: 5, y: 5 }, 0.01);
    expect(v1.scale).toBe(MIN_SCALE);
    expect(v1.tx).toBeCloseTo(5);
  });

  it('round-trips: zoom in then out by the same factor', () => {
    const v0 = fitTransform(A3, pane);
    const focus = { x: 123, y: 456 };
    const v2 = zoomAt(zoomAt(v0, focus, 4), focus, 1 / 4);
    expect(v2.scale).toBeCloseTo(v0.scale);
    expect(v2.tx).toBeCloseTo(v0.tx);
    expect(v2.ty).toBeCloseTo(v0.ty);
  });
});

describe('panBy / clampPan', () => {
  it('moves the content by the drag distance', () => {
    expect(panBy({ scale: 2, tx: 10, ty: 20 }, 5, -7)).toEqual({ scale: 2, tx: 15, ty: 13 });
  });

  it('never lets the page leave the pane completely', () => {
    const v = clampPan({ scale: 1, tx: 5000, ty: -5000 }, A3, pane, 64);
    expect(v.tx).toBe(pane.width - 64);
    expect(v.ty).toBe(64 - A3.height);
    expect(v.scale).toBe(1);
  });

  it('leaves a view alone when the page is well inside', () => {
    const v = fitTransform(A3, pane);
    expect(clampPan(v, A3, pane, 64)).toEqual(v);
  });
});

describe('pinchBetween: two fingers', () => {
  it('drawn apart make it larger about the point between them', () => {
    const { dx, dy, at, factor } = pinchBetween([{ x: 100, y: 100 }, { x: 200, y: 100 }], [{ x: 50, y: 100 }, { x: 250, y: 100 }]);
    expect({ dx, dy, at, factor }).toEqual({ dx: 0, dy: 0, at: { x: 150, y: 100 }, factor: 2 });
  });

  it('moved alike only move it', () => {
    const { dx, dy, factor } = pinchBetween([{ x: 0, y: 0 }, { x: 30, y: 40 }], [{ x: 10, y: 5 }, { x: 40, y: 45 }]);
    expect([dx, dy]).toEqual([10, 5]);
    expect(factor).toBeCloseTo(1);
  });

  it('in one place do nothing', () => {
    expect(pinchBetween([{ x: 5, y: 5 }, { x: 5, y: 5 }], [{ x: 5, y: 5 }, { x: 9, y: 5 }]).factor).toBe(1);
  });
});

describe('wheelFactor', () => {
  it('zooms in when scrolling up and out when scrolling down', () => {
    expect(wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false })).toBeGreaterThan(1);
    expect(wheelFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false })).toBeLessThan(1);
  });

  it('is symmetric, so a notch up and a notch down cancel', () => {
    const up = wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false });
    const down = wheelFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false });
    expect(up * down).toBeCloseTo(1);
  });

  it('zooms by a notch of a mouse wheel with Ctrl held as much as without it', () => {
    const plain = wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false });
    expect(wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: true })).toBeCloseTo(plain);
    const line = wheelFactor({ deltaY: -3, deltaMode: 1, ctrlKey: false });
    expect(wheelFactor({ deltaY: -3, deltaMode: 1, ctrlKey: true })).toBeCloseTo(line);
  });

  it('zooms faster for the small steps of a pinch, which arrives as Ctrl + wheel', () => {
    const pinch = wheelFactor({ deltaY: -5, deltaMode: 0, ctrlKey: true });
    expect(pinch).toBeGreaterThan(wheelFactor({ deltaY: -5, deltaMode: 0, ctrlKey: false }));
    expect(pinch).toBeCloseTo(Math.exp(0.05));
  });

  it('treats line-mode deltas as larger steps than pixel-mode ones', () => {
    const px = wheelFactor({ deltaY: -3, deltaMode: 0, ctrlKey: false });
    const line = wheelFactor({ deltaY: -3, deltaMode: 1, ctrlKey: false });
    expect(line).toBeGreaterThan(px);
  });

  it('caps a single event so one flick cannot jump across the whole range', () => {
    expect(wheelFactor({ deltaY: -100000, deltaMode: 0, ctrlKey: false })).toBeLessThanOrEqual(4);
    expect(wheelFactor({ deltaY: 100000, deltaMode: 0, ctrlKey: false })).toBeGreaterThanOrEqual(0.25);
  });
});

describe('detailRegion', () => {
  it('covers exactly the pane, in device pixels, when zoomed far in', () => {
    const v: ViewTransform = { scale: 8, tx: -3000.3, ty: -2000.7 };
    const r = detailRegion(v, A3, pane, 2);
    expect(r).not.toBeNull();
    expect(r!.pxWidth).toBe(1280);
    expect(r!.pxHeight).toBe(1600);
    expect(r!.scale).toBe(16);
    // The region's top-left must land on the pane's top-left device pixel.
    expect(toScreen(v, r!.x, r!.y).x).toBeCloseTo(0);
    expect(toScreen(v, r!.x, r!.y).y).toBeCloseTo(0);
    // One canvas pixel is exactly one device pixel.
    expect(r!.width * r!.scale).toBeCloseTo(r!.pxWidth);
    expect(r!.height * r!.scale).toBeCloseTo(r!.pxHeight);
  });

  it('covers only the page when the page is smaller than the pane', () => {
    const v = fitTransform(A3, pane, 16);
    const r = detailRegion(v, A3, pane, 1)!;
    expect(r.pxWidth).toBeLessThanOrEqual(pane.width - 32 + 1);
    expect(r.pxWidth).toBeGreaterThanOrEqual(pane.width - 32);
    expect(r.x).toBeLessThanOrEqual(0);
    expect(r.x + r.width).toBeGreaterThanOrEqual(A3.width);
  });

  it('snaps to whole device pixels at fractional device pixel ratios', () => {
    const v: ViewTransform = { scale: 1.37, tx: 10.4, ty: 3.3 };
    const dpr = 1.5;
    const r = detailRegion(v, A3, pane, dpr)!;
    const leftDevicePx = toScreen(v, r.x, r.y).x * dpr;
    const topDevicePx = toScreen(v, r.x, r.y).y * dpr;
    expect(leftDevicePx).toBeCloseTo(Math.round(leftDevicePx));
    expect(topDevicePx).toBeCloseTo(Math.round(topDevicePx));
    expect(Number.isInteger(r.pxWidth)).toBe(true);
  });

  it('returns null when the page is out of sight', () => {
    expect(detailRegion({ scale: 1, tx: 700, ty: 0 }, A3, pane, 1)).toBeNull();
    expect(detailRegion({ scale: 1, tx: 0, ty: -900 }, A3, pane, 1)).toBeNull();
  });
});

describe('extents that do not start at the origin', () => {
  const extent = { x: -40, y: 25, width: 1000, height: 500 };

  it('fits and centres them', () => {
    const v = fitTransform(extent, pane, 0);
    expect(toScreen(v, extent.x, extent.y).x).toBeCloseTo(0);
    expect(toScreen(v, extent.x + extent.width, 0).x).toBeCloseTo(pane.width);
    const top = toScreen(v, 0, extent.y).y;
    const bottom = toScreen(v, 0, extent.y + extent.height).y;
    expect(top).toBeCloseTo(pane.height - bottom);
  });

  it('clamps panning against them', () => {
    const v = clampPan({ scale: 1, tx: 9999, ty: 0 }, extent, pane, 64);
    expect(toScreen(v, extent.x, 0).x).toBeCloseTo(pane.width - 64);
  });
});

describe('composeView', () => {
  it('is the shared view itself for a layer placed by the identity', () => {
    const v = { scale: 2, tx: 30, ty: -10 };
    expect(composeView(v, { scale: 1, dx: 0, dy: 0 })).toEqual(v);
  });

  it('places a layer point where its reference-frame position is', () => {
    const view = { scale: 2, tx: 30, ty: -10 };
    const frame = { scale: 1.5, dx: 20, dy: 5 };
    const layerView = composeView(view, frame);
    const p = { x: 100, y: 40 };
    const inReference = { x: p.x * frame.scale + frame.dx, y: p.y * frame.scale + frame.dy };
    expect(toScreen(layerView, p.x, p.y).x).toBeCloseTo(toScreen(view, inReference.x, inReference.y).x);
    expect(toScreen(layerView, p.x, p.y).y).toBeCloseTo(toScreen(view, inReference.x, inReference.y).y);
  });
});

describe('centre-based views', () => {
  it('round-trips through centerOf / viewFromCenter', () => {
    const v = { scale: 3.5, tx: -420, ty: 77 };
    const back = viewFromCenter(centerOf(v, pane), pane);
    expect(back.scale).toBeCloseTo(v.scale);
    expect(back.tx).toBeCloseTo(v.tx);
    expect(back.ty).toBeCloseTo(v.ty);
  });

  it('keeps the same page point centred when the pane changes size', () => {
    const v = { scale: 2, tx: -100, ty: -50 };
    const c = centerOf(v, pane);
    const wide = { width: 1280, height: 800 };
    const moved = viewFromCenter(c, wide);
    expect(toPagePoint(moved, { x: 640, y: 400 })).toEqual({ x: c.x, y: c.y });
  });

  it('interpolates position linearly and zoom geometrically', () => {
    const a = { x: 0, y: 0, scale: 1 };
    const b = { x: 100, y: 50, scale: 4 };
    expect(interpolateView(a, b, 0)).toEqual(a);
    expect(interpolateView(a, b, 1)).toEqual(b);
    expect(interpolateView(a, b, 0.5)).toEqual({ x: 50, y: 25, scale: 2 });
  });
});

describe('focusCenter', () => {
  const fit = 0.5;

  it('centres on the target', () => {
    const c = focusCenter({ x: 300, y: 200, width: 20, height: 8 }, pane, fit);
    expect(c.x).toBe(310);
    expect(c.y).toBe(204);
  });

  it('zooms in on a small target but leaves context around it', () => {
    const c = focusCenter({ x: 300, y: 200, width: 20, height: 8 }, pane, fit);
    expect(c.scale).toBeGreaterThan(fit);
    expect(20 * c.scale).toBeLessThan(pane.width / 3);
  });

  it('keeps a third of the page in sight: never closer than three times the whole page', () => {
    // The bar below shows the item up close; the page shows where it is.
    expect(focusCenter({ x: 300, y: 200, width: 20, height: 8 }, pane, 0.2).scale).toBeCloseTo(0.6, 6);
  });

  it('never zooms in beyond a readable limit for a tiny target', () => {
    expect(focusCenter({ x: 0, y: 0, width: 0.5, height: 0.5 }, pane, fit).scale).toBeLessThanOrEqual(6);
  });

  it('never zooms out beyond the fitted page for a huge target', () => {
    expect(focusCenter({ x: 0, y: 0, width: 5000, height: 5000 }, pane, fit).scale).toBe(fit);
  });
});

describe('a document read at the width of its page', () => {
  const A4 = { x: 0, y: 0, width: 595, height: 842 };
  const half = { width: 500, height: 600 };

  it('fits the width and starts at the top', () => {
    const view = fitWidthTransform(A4, half);
    expect(view.scale).toBeCloseTo(484 / 595);
    expect(toScreen(view, 0, 0)).toEqual({ x: 8, y: 8 });
    expect(toScreen(view, 595, 0).x).toBeCloseTo(492);
  });

  it('puts a page that is shorter than the pane in the middle', () => {
    const slide = { x: 0, y: 0, width: 960, height: 540 };
    const view = fitWidthTransform(slide, { width: 976, height: 800 });
    expect(view.scale).toBe(1);
    expect(toScreen(view, 0, 0)).toEqual({ x: 8, y: 130 });
  });

  it('goes to a line without moving the page sideways', () => {
    const line = { x: 300, y: 500, width: 80, height: 10 };
    expect(lineCenter(line, A4, half, 0.8)).toEqual({ x: 297.5, y: 505, scale: 0.8 });
  });

  it('follows the line across only where the page is wider than the pane', () => {
    const line = { x: 400, y: 500, width: 80, height: 10 };
    // At twice the size 250 pt fit across: the line's middle is at 440.
    expect(lineCenter(line, A4, half, 2)).toEqual({ x: 440, y: 505, scale: 2 });
    // A line at the right margin does not pull the view off the page.
    expect(lineCenter({ ...line, x: 540, width: 40 }, A4, half, 2).x).toBe(470);
  });
});

describe('scrolling a document with the wheel', () => {
  const A4 = { x: 0, y: 0, width: 595, height: 842 };
  const half = { width: 500, height: 600 };
  // 484 px wide, so 685 px tall: 101 px more than fits between the paddings.
  const top = fitWidthTransform(A4, half);
  const slide = { x: 0, y: 0, width: 960, height: 540 };
  const wide = { width: 976, height: 800 };

  it('turns a notch, lines or a page of the wheel into pixels', () => {
    const wheel = (deltaY: number, deltaMode: number) =>
      wheelDelta({ deltaX: 0, deltaY, deltaMode, shiftKey: false }, half);
    expect(wheel(100, 0)).toEqual({ x: 0, y: 100 });
    expect(wheel(3, 1)).toEqual({ x: 0, y: 48 });
    expect(wheel(-1, 2)).toEqual({ x: 0, y: -600 });
  });

  it('scrolls sideways with Shift, unless the wheel already goes sideways', () => {
    expect(wheelDelta({ deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: true }, half)).toEqual({ x: 100, y: 0 });
    expect(wheelDelta({ deltaX: 30, deltaY: 2, deltaMode: 0, shiftKey: true }, half)).toEqual({ x: 30, y: 2 });
  });

  it('moves the page up as the wheel turns down', () => {
    const view = scrollWithin(top, A4, half, { x: 0, y: 40 });
    expect(view.ty).toBeCloseTo(top.ty - 40);
    expect(view.tx).toBe(top.tx);
    expect(view.scale).toBe(top.scale);
  });

  it('stops where the bottom of the page reaches the bottom of the pane, and the top the top', () => {
    const end = scrollWithin(top, A4, half, { x: 0, y: 10_000 });
    expect(toScreen(end, 0, 842).y).toBeCloseTo(592);
    const back = scrollWithin(end, A4, half, { x: 0, y: -10_000 });
    expect(toScreen(back, 0, 0).y).toBeCloseTo(8);
  });

  it('does not move a page that fits in the pane', () => {
    const view = fitWidthTransform(slide, wide);
    expect(scrollWithin(view, slide, wide, { x: 50, y: 100 })).toEqual(view);
  });

  it('does not pull back a page dragged past its end, but scrolls it back towards it', () => {
    const dragged = { ...top, ty: top.ty - 500 };
    expect(scrollWithin(dragged, A4, half, { x: 0, y: 100 })).toEqual(dragged);
    expect(scrollWithin(dragged, A4, half, { x: 0, y: -100 }).ty).toBeCloseTo(dragged.ty + 100);
  });

  it('scrolls sideways only as far as the edges of a page zoomed wider than the pane', () => {
    const zoomed = { scale: 2, tx: 8, ty: 8 };
    const right = scrollWithin(zoomed, A4, half, { x: 10_000, y: 0 });
    expect(toScreen(right, 595, 0).x).toBeCloseTo(492);
    expect(right.ty).toBe(8);
  });

  it('knows whether the view is at the top or the bottom of the page', () => {
    expect(scrollEnds(top, A4, half)).toEqual({ start: true, end: false });
    expect(scrollEnds(scrollWithin(top, A4, half, { x: 0, y: 30 }), A4, half)).toEqual({ start: false, end: false });
    expect(scrollEnds(scrollWithin(top, A4, half, { x: 0, y: 10_000 }), A4, half)).toEqual({ start: false, end: true });
  });

  it('counts a page that fits in the pane as being at both ends', () => {
    expect(scrollEnds(fitWidthTransform(slide, wide), slide, wide)).toEqual({ start: true, end: true });
  });
});

describe('arriving at another page of a document', () => {
  const A4 = { x: 0, y: 0, width: 595, height: 842 };
  const half = { width: 500, height: 600 };

  it('keeps the zoom, and starts at the top, or at the bottom when turned back to', () => {
    const zoomed = { scale: 1.5, tx: -100, ty: -700 };
    const top = arriveAt(zoomed, A4, half, 'start');
    expect(top.scale).toBe(1.5);
    expect(toScreen(top, 0, 0).y).toBe(8);
    const bottom = arriveAt(zoomed, A4, half, 'end');
    expect(toScreen(bottom, 0, 842).y).toBeCloseTo(592);
  });

  it('stays at the same place across a page wider than the pane, inside its edges', () => {
    const zoomed = { scale: 1.5, tx: -100, ty: -700 };
    expect(arriveAt(zoomed, A4, half, 'start').tx).toBe(-100);
    // Further right than the page reaches: its right edge stops at the padding.
    const right = arriveAt({ ...zoomed, tx: -2000 }, A4, half, 'start');
    expect(toScreen(right, 595, 0).x).toBeCloseTo(492);
  });

  it('puts a page that is narrower or shorter than the pane in the middle', () => {
    const small = { scale: 0.5, tx: 30, ty: -50 };
    const view = arriveAt(small, A4, half, 'end');
    expect(toScreen(view, 0, 0).x).toBeCloseTo((500 - 297.5) / 2);
    expect(toScreen(view, 0, 0).y).toBeCloseTo((600 - 421) / 2);
  });
});

describe('where a document is being read', () => {
  const A4 = { x: 0, y: 0, width: 595, height: 842 };
  const wide = { width: 1130, height: 600 };
  const half = { width: 560, height: 600 };
  const fitted = fitWidthTransform(A4, wide);

  it('is the line at a height of the pane, and comes back as the same view', () => {
    const view = { ...fitted, ty: -500 };
    const place = placeAt(view, A4, wide, 300);
    expect(place.zoom).toBeCloseTo(1);
    expect(place.y).toBeCloseTo(800 / view.scale);
    const back = viewOfPlace(place, A4, wide);
    expect(back.scale).toBeCloseTo(view.scale);
    expect(back.tx).toBeCloseTo(view.tx);
    expect(back.ty).toBeCloseTo(view.ty);
  });

  it('keeps the line at its height, and the page as wide as the pane, in a pane of another width', () => {
    const place = placeAt({ ...fitted, ty: -500 }, A4, wide, 300);
    const view = viewOfPlace(place, A4, half);
    expect(view.scale).toBeCloseTo(fitWidthTransform(A4, half).scale);
    expect(toScreen(view, 0, place.y).y).toBeCloseTo(300);
    expect(toScreen(view, A4.width / 2, 0).x).toBeCloseTo(half.width / 2);
  });

  it('enlarged, keeps to the part of the line that was in the middle', () => {
    const view = zoomAt({ ...fitted, ty: -500 }, { x: 900, y: 200 }, 2);
    const place = placeAt(view, A4, wide, 200);
    expect(place.zoom).toBeCloseTo(2);
    const other = viewOfPlace(place, A4, half);
    expect(toPagePoint(other, { x: half.width / 2, y: 200 }).x).toBeCloseTo(toPagePoint(view, { x: wide.width / 2, y: 200 }).x);
    expect(toPagePoint(other, { x: 0, y: 200 }).y).toBeCloseTo(place.y);
  });

  it('knows what of the page is in sight', () => {
    expect(inSight(fitted, A4, wide)!.from).toBe(0);
    expect(inSight(fitted, A4, wide)!.to).toBeCloseTo((600 - 8) / fitted.scale);
    expect(inSight({ ...fitted, ty: 400 - A4.height * fitted.scale }, A4, wide)!.to).toBeCloseTo(842);
    expect(inSight({ ...fitted, ty: 700 }, A4, wide)).toBeNull();
  });

  it('is moved back to the page only where there would be a gap', () => {
    const middle = { ...fitted, ty: -500 };
    expect(withinPage(middle, A4, wide)).toEqual(middle);
    expect(withinPage({ ...fitted, ty: 200 }, A4, wide).ty).toBeCloseTo(8);
    expect(withinPage({ ...fitted, ty: -5000 }, A4, wide).ty).toBeCloseTo(600 - 8 - A4.height * fitted.scale);
    // A page that fits in the pane is in the middle of it.
    const small = withinPage({ scale: 0.5, tx: 0, ty: 0 }, A4, wide);
    expect([small.tx, small.ty]).toEqual([(1130 - 297.5) / 2, (600 - 421) / 2]);
  });

  it('is in the middle of a page of another size', () => {
    const letter = { x: 0, y: 0, width: 612, height: 792 };
    const view = viewOfPlace(placeAt({ ...fitted, ty: -500 }, A4, wide, 300), letter, wide);
    expect(view.scale).toBeCloseTo(fitWidthTransform(letter, wide).scale);
    expect(toScreen(view, letter.width / 2, 0).x).toBeCloseTo(wide.width / 2);
  });
});

describe('turning the page with the wheel', () => {
  const none: PageEnds = { start: false, end: false };
  const atEnd: PageEnds = { start: false, end: true };
  const atStart: PageEnds = { start: true, end: false };
  const both: PageEnds = { start: true, end: true };

  /** Wheel events as [time in ms, pixels down, where the view is then]: what each one does. */
  const play = (events: [number, number, PageEnds][]): WheelAction[] => {
    let gesture: WheelGesture | null = null;
    return events.map(([time, dy, ends]) => {
      const result = documentWheel(gesture, time, dy, ends);
      gesture = result.gesture;
      return result.action;
    });
  };

  it('scrolls while there is page left', () => {
    expect(play([[0, 100, none], [30, 100, none]])).toEqual(['scroll', 'scroll']);
  });

  it('does not turn the page with the turn of the wheel that reached its end', () => {
    expect(play([[0, 100, none], [30, 100, atEnd], [60, 100, atEnd], [90, 100, atEnd]])).not.toContain('next');
  });

  it('turns to the next page when the wheel is turned again at the end', () => {
    expect(play([[0, 100, none], [30, 100, atEnd], [400, 100, atEnd]])).toEqual(['scroll', 'scroll', 'next']);
  });

  it('turns back to the page before at the top', () => {
    expect(play([[0, -100, atStart]])).toEqual(['previous']);
  });

  it('turns a page that fits in the pane either way', () => {
    expect(play([[0, 100, both]])).toEqual(['next']);
    expect(play([[0, -100, both]])).toEqual(['previous']);
  });

  it('wants a deliberate turn: a resting finger does not turn the page', () => {
    expect(play([[0, 4, atEnd], [16, 4, atEnd], [32, 4, atEnd]])).toEqual(['none', 'none', 'none']);
    expect(play([[0, 20, atEnd], [16, 20, atEnd], [32, 20, atEnd]])).toEqual(['none', 'none', 'next']);
  });

  it('turns one page for one turn of the wheel: the rest of a flick is not scrolled on the new page', () => {
    expect(play([[0, 100, atEnd], [16, 80, atStart], [32, 60, atStart], [48, 40, atStart]])).toEqual([
      'next',
      'none',
      'none',
      'none',
    ]);
    // After a pause the wheel scrolls the new page.
    expect(play([[0, 100, atEnd], [16, 80, atStart], [400, 100, atStart]])).toEqual(['next', 'none', 'scroll']);
  });

  it('does not turn the page going away from the end it is at, nor coming back in the same turn', () => {
    expect(play([[0, -100, atEnd]])).toEqual(['scroll']);
    expect(play([[0, -100, atEnd], [30, 100, none], [60, 100, atEnd]])).toEqual(['scroll', 'scroll', 'scroll']);
  });

  it('scrolls sideways at an end without turning the page', () => {
    expect(play([[0, 0, atEnd]])).toEqual(['scroll']);
  });
});

describe('regionOnPage', () => {
  it('is the same region for a page that is the frame itself', () => {
    expect(regionOnPage({ scale: 2, x: 10, y: 20 }, { scale: 1, dx: 0, dy: 0 })).toEqual({
      scale: 2,
      x: 10,
      y: 20,
    });
  });

  it('undoes the shift of a page placed elsewhere in the frame', () => {
    // The page sits 30 right and 20 up: frame point (40, 0) is page point (10, 20).
    expect(regionOnPage({ scale: 2, x: 40, y: 0 }, { scale: 1, dx: 30, dy: -20 })).toEqual({
      scale: 2,
      x: 10,
      y: 20,
    });
  });

  it('renders a page registered with a scale for each direction so that its pixels line up in both', () => {
    const r = { scaleX: 1.01, scaleY: 0.98, dx: -5, dy: 8 };
    const region = registeredRegionOnPage({ scale: 3, x: 100, y: 50 }, r);
    const page = { x: 200, y: 140 };
    expect((page.x - region.x) * region.scale).toBeCloseTo((page.x * r.scaleX + r.dx - 100) * 3, 9);
    expect((page.y - region.y) * region.scaleY!).toBeCloseTo((page.y * r.scaleY + r.dy - 50) * 3, 9);
  });

  it('is regionOnPage when both directions are scaled alike', () => {
    const frame = { scale: 0.5, dx: 10, dy: -4 };
    const window = { scale: 3, x: 100, y: 50 };
    const { scaleY, ...region } = registeredRegionOnPage(window, { scaleX: 0.5, scaleY: 0.5, dx: 10, dy: -4 });
    expect(region).toEqual(regionOnPage(window, frame));
    expect(scaleY).toBe(region.scale);
  });

  it('renders a scaled page at the scale that makes its pixels line up', () => {
    // The page is shown at half size: one frame point is two page points.
    const region = regionOnPage({ scale: 3, x: 100, y: 50 }, { scale: 0.5, dx: 10, dy: 0 });
    expect(region).toEqual({ scale: 1.5, x: 180, y: 100 });
    // A page point lands on the same pixel either way.
    const page = { x: 200, y: 140 };
    const viaFrame = (page.x * 0.5 + 10 - 100) * 3;
    expect((page.x - region.x) * region.scale).toBeCloseTo(viaFrame, 9);
  });
});

describe('unionRect', () => {
  it('covers both', () => {
    expect(
      unionRect({ x: 0, y: 0, width: 100, height: 80 }, { x: 30, y: -20, width: 100, height: 80 }),
    ).toEqual({ x: 0, y: -20, width: 130, height: 100 });
  });
});

describe('onPixels', () => {
  it('puts a view onto whole pixels of the screen, as large as it is', () => {
    expect(onPixels({ scale: 1.3, tx: 8.4, ty: -120.6 }, 1)).toEqual({ scale: 1.3, tx: 8, ty: -121 });
    expect(onPixels({ scale: 1.3, tx: 8.4, ty: -120.6 }, 2)).toEqual({ scale: 1.3, tx: 8.5, ty: -120.5 });
  });
});
