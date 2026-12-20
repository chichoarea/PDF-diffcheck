import pixelmatch from 'pixelmatch';
import type { PixelParams } from './params';

// The 重ね (overlay) picture: both versions of a page on one sheet. What only
// the old version has is red, what only the new one has is blue, what they
// share is gray. Which pixels count as different is pixelmatch's judgement,
// with the same parameters the pixel residual uses.

type Rgb = [number, number, number];

export const OVERLAY_COLORS: { oldOnly: Rgb; newOnly: Rgb; edge: Rgb } = {
  /** Same hues as the "removed" and "added" markers. */
  oldOnly: [209, 54, 43],
  newOnly: [26, 99, 209],
  /** Differences that are only anti-aliasing: neither red nor blue. */
  edge: [170, 170, 170],
};

// How dark shared ink is drawn: black lines come out mid-gray.
const COMMON_INK = 0.5;

export interface Overlay {
  /** RGBA, the size of the inputs. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** How many pixels differ (anti-aliasing excluded, unless params say so). */
  differing: number;
}

/**
 * @param older RGBA pixels of the old page, already placed on the new page's
 *   pixel grid. Transparent pixels are read as blank paper.
 * @param newer RGBA pixels of the new page, same size.
 */
export function composeOverlay(
  older: Uint8ClampedArray,
  newer: Uint8ClampedArray,
  width: number,
  height: number,
  params: PixelParams,
): Overlay {
  const pixels = new Uint8ClampedArray(width * height * 4);
  // pixelmatch paints a difference in `diffColorAlt` where the second image
  // is the darker one — ink that only the new version has — and in
  // `diffColor` otherwise. Drawings are dark ink on light paper.
  const differing = pixelmatch(older, newer, pixels, width, height, {
    threshold: params.threshold,
    includeAA: params.includeAA,
    alpha: COMMON_INK,
    diffColor: OVERLAY_COLORS.oldOnly,
    diffColorAlt: OVERLAY_COLORS.newOnly,
    aaColor: OVERLAY_COLORS.edge,
    checkerboard: false,
  });
  return { pixels, differing };
}

/** A box of pixels: columns x0 ≤ x < x1, rows y0 ≤ y < y1. */
export interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// What pixelmatch is told to paint, to tell the two kinds apart afterwards.
const OLD_MARK: Rgb = [255, 0, 0];
const NEW_MARK: Rgb = [0, 0, 255];

/**
 * The pixels that differ within `within`, as two see-through pictures to
 * lay over the two crops of an item: on the old one, in red, the ink only
 * the old version has; on the new one, in blue, the ink only the new one
 * has. The colours and the judgement of 重ね, so that one reads like the
 * other.
 */
export function differenceMasks(
  older: Uint8ClampedArray,
  newer: Uint8ClampedArray,
  width: number,
  height: number,
  params: PixelParams,
  within: PixelBox,
): { old: Uint8ClampedArray<ArrayBuffer>; new: Uint8ClampedArray<ArrayBuffer> } {
  const ignore = new Uint8Array(width * height).fill(1);
  const [x0, x1] = [Math.max(0, Math.floor(within.x0)), Math.min(width, Math.ceil(within.x1))];
  const [y0, y1] = [Math.max(0, Math.floor(within.y0)), Math.min(height, Math.ceil(within.y1))];
  for (let y = y0; y < y1; y++) ignore.fill(0, y * width + x0, y * width + Math.max(x0, x1));
  const marks = new Uint8ClampedArray(width * height * 4);
  pixelmatch(older, newer, marks, width, height, {
    threshold: params.threshold,
    includeAA: params.includeAA,
    diffColor: OLD_MARK,
    diffColorAlt: NEW_MARK,
    diffMask: true,
    checkerboard: false,
    ignoreMask: ignore,
  });
  const old = new Uint8ClampedArray(width * height * 4);
  const now = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < marks.length; at += 4) {
    if (marks[at + 3] === 0) continue;
    const [target, colour] = marks[at] === OLD_MARK[0] ? [old, OVERLAY_COLORS.oldOnly] : [now, OVERLAY_COLORS.newOnly];
    target.set([...colour, 255], at);
  }
  return { old, new: now };
}
