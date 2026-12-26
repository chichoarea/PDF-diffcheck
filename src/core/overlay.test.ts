import { describe, expect, it } from 'vitest';
import { OVERLAY_COLORS, PALETTES, composeOverlay, differenceMasks } from './overlay';
import { DEFAULT_PARAMS } from './params';

const W = 12;
const H = 12;

/** A white image with black pixels where `ink(x, y)` says so. */
const image = (ink: (x: number, y: number) => boolean) => {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (ink(x, y)) data.fill(0, (y * W + x) * 4, (y * W + x) * 4 + 3);
    }
  }
  return data;
};
const at = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
const compose = (older: Uint8ClampedArray, newer: Uint8ClampedArray) =>
  composeOverlay(older, newer, W, H, DEFAULT_PARAMS.pixel, 'usual');

describe('composeOverlay', () => {
  // Old: a vertical bar at x = 2..3 and a common one at x = 6..7.
  // New: the common bar and a new one at x = 9..10.
  const older = image((x) => x === 2 || x === 3 || x === 6 || x === 7);
  const newer = image((x) => x === 6 || x === 7 || x === 9 || x === 10);
  const { pixels, differing } = compose(older, newer);

  it('paints what only the old version has in red', () => {
    expect(at(pixels, 2, 5)).toEqual([...OVERLAY_COLORS.usual.oldOnly, 255]);
  });

  it('paints what only the new version has in green', () => {
    expect(at(pixels, 9, 5)).toEqual([...OVERLAY_COLORS.usual.newOnly, 255]);
    const [r, g, b] = OVERLAY_COLORS.usual.newOnly;
    expect(g).toBeGreaterThan(Math.max(r, b));
  });

  it('paints it in blue for eyes that are weak in red and green, and the rest as before', () => {
    const other = composeOverlay(older, newer, W, H, DEFAULT_PARAMS.pixel, 'support');
    expect(at(other.pixels, 9, 5)).toEqual([...OVERLAY_COLORS.support.newOnly, 255]);
    const [r, g, b] = OVERLAY_COLORS.support.newOnly;
    expect(b).toBeGreaterThan(Math.max(r, g));
    expect(at(other.pixels, 2, 5)).toEqual([...OVERLAY_COLORS.support.oldOnly, 255]);
    expect(at(other.pixels, 6, 5)).toEqual(at(pixels, 6, 5));
    expect(other.differing).toBe(differing);
  });

  it('paints what both have in gray, and leaves the paper white', () => {
    const [r, g, b, a] = at(pixels, 6, 5);
    expect(r).toBe(g);
    expect(g).toBe(b);
    expect(r).toBeGreaterThan(90);
    expect(r).toBeLessThan(170);
    expect(a).toBe(255);
    expect(at(pixels, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it('counts the pixels that differ', () => {
    expect(differing).toBe(4 * H);
    expect(compose(older, older).differing).toBe(0);
  });

  it('reads see-through pixels as paper: the part of a page that is not there', () => {
    const blank = new Uint8ClampedArray(W * H * 4); // fully transparent
    const result = compose(blank, image(() => false));
    expect(result.differing).toBe(0);
    expect(at(result.pixels, 4, 4)).toEqual([255, 255, 255, 255]);
  });

  it('refuses images of different sizes', () => {
    expect(() => composeOverlay(older, new Uint8ClampedArray(16), W, H, DEFAULT_PARAMS.pixel, 'usual')).toThrow();
  });
});

describe('differenceMasks', () => {
  // Old: bars at x = 2..3 and 6..7; new: 6..7 and 9..10.
  const older = image((x) => x === 2 || x === 3 || x === 6 || x === 7);
  const newer = image((x) => x === 6 || x === 7 || x === 9 || x === 10);
  const whole = { x0: 0, y0: 0, x1: W, y1: H };

  it('marks in red on the old picture what only it has, and in green on the new one', () => {
    const masks = differenceMasks(older, newer, W, H, DEFAULT_PARAMS.pixel, 'usual', whole);
    expect(at(masks.old, 2, 5)).toEqual([...OVERLAY_COLORS.usual.oldOnly, 255]);
    expect(at(masks.new, 9, 5)).toEqual([...OVERLAY_COLORS.usual.newOnly, 255]);
    // Each mark on its own side only.
    expect(at(masks.new, 2, 5)[3]).toBe(0);
    expect(at(masks.old, 9, 5)[3]).toBe(0);
  });

  it('takes the colours of the set that is asked for', () => {
    for (const palette of PALETTES) {
      const masks = differenceMasks(older, newer, W, H, DEFAULT_PARAMS.pixel, palette, whole);
      expect(at(masks.old, 2, 5)).toEqual([...OVERLAY_COLORS[palette].oldOnly, 255]);
      expect(at(masks.new, 9, 5)).toEqual([...OVERLAY_COLORS[palette].newOnly, 255]);
    }
  });

  it('leaves what both have, and the paper, see-through', () => {
    const masks = differenceMasks(older, newer, W, H, DEFAULT_PARAMS.pixel, 'usual', whole);
    expect(at(masks.old, 6, 5)[3]).toBe(0);
    expect(at(masks.new, 6, 5)[3]).toBe(0);
    expect(at(masks.old, 0, 0)[3]).toBe(0);
  });

  it('marks only within the box of the item', () => {
    const masks = differenceMasks(older, newer, W, H, DEFAULT_PARAMS.pixel, 'usual', { x0: 0, y0: 0, x1: 5, y1: H });
    expect(at(masks.old, 2, 5)).toEqual([...OVERLAY_COLORS.usual.oldOnly, 255]);
    expect(at(masks.new, 9, 5)[3]).toBe(0);
  });
});
