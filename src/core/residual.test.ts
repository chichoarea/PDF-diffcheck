import pixelmatch from 'pixelmatch';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from './params';
import { differingPixels, findResidual, rasterGrid, setOff, type Explained } from './residual';

const P = { pixel: DEFAULT_PARAMS.pixel, residual: DEFAULT_PARAMS.residual };
const NOTHING: Explained = { rects: [], strokes: [] };

/** A white canvas to draw black rectangles on (pixel coordinates). */
class Canvas {
  readonly data: Uint8ClampedArray;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4).fill(255);
  }
  fill(x: number, y: number, w: number, h: number, value = 0): this {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) this.data.fill(value, (yy * this.width + xx) * 4, (yy * this.width + xx) * 4 + 3);
    }
    return this;
  }
}
const W = 200;
const H = 120;
const canvas = () => new Canvas(W, H);
// Two pixels per point, like the default: a pixel at (x, y) is the point (x/2, y/2).
const run = (older: Canvas, newer: Canvas, explained = NOTHING, params = P) =>
  findResidual(older.data, newer.data, { width: W, height: H, scale: 2 }, explained, params);

describe('differingPixels', () => {
  it('marks exactly the pixels pixelmatch counts, band by band', () => {
    // Noise everywhere, so every band edge has something to get wrong.
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const w = 64;
    const h = 150;
    const a = new Uint8ClampedArray(w * h * 4);
    const b = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const va = rnd() < 0.5 ? 255 : Math.floor(rnd() * 256);
      const vb = rnd() < 0.7 ? va : Math.floor(rnd() * 256);
      a.set([va, va, va, 255], i * 4);
      b.set([vb, vb, vb, 255], i * 4);
    }
    const whole = new Uint8ClampedArray(w * h * 4);
    const count = pixelmatch(a, b, whole, w, h, { ...P.pixel, diffMask: true, checkerboard: false });
    const mask = differingPixels(a, b, w, h, P.pixel, 16);
    let marked = 0;
    for (let i = 0; i < w * h; i++) {
      expect(mask[i] !== 0).toBe(whole[i * 4 + 3] === 255);
      if (mask[i]) marked++;
    }
    expect(marked).toBe(count);
    expect(count).toBeGreaterThan(500);
  });
});

describe('findResidual', () => {
  it('finds nothing in identical pictures', () => {
    const picture = canvas().fill(20, 20, 60, 2);
    expect(run(picture, picture)).toEqual({ regions: [], differing: 0, unexplained: 0 });
  });

  it('reports a difference no rule accounts for, with its place in points', () => {
    const out = run(canvas(), canvas().fill(40, 30, 20, 10));
    expect(out.regions).toHaveLength(1);
    expect(out.regions[0]).toEqual({ box: { x: 20, y: 15, width: 10, height: 5 }, pixels: 200 });
    expect(out.differing).toBe(200);
    expect(out.unexplained).toBe(200);
  });

  it('lets go of a difference inside the box of a reported text change', () => {
    const explained = { rects: [{ x: 20, y: 15, width: 10, height: 5 }], strokes: [] };
    const out = run(canvas(), canvas().fill(40, 30, 20, 10), explained);
    expect(out.regions).toEqual([]);
    expect(out.differing).toBe(200);
  });

  it('lets go of a difference along a reported stroke, as wide as the stroke plus the margin', () => {
    // A line 2 px (1 pt) thick from (10, 20) pt to (90, 20) pt.
    const line = canvas().fill(20, 39, 160, 2);
    const stroke = { pts: [10, 20, 90, 20], width: 1 };
    expect(run(canvas(), line, { rects: [], strokes: [stroke] }).regions).toEqual([]);
    // Only half of it was reported: the rest is unexplained.
    const half = { pts: [10, 20, 50, 20], width: 1 };
    const out = run(canvas(), line, { rects: [], strokes: [half] });
    expect(out.regions).toHaveLength(1);
    expect(out.regions[0]!.box.x).toBeGreaterThan(50);
    expect(out.regions[0]!.box.x + out.regions[0]!.box.width).toBeCloseTo(90, 5);
  });

  it('lets go of no more beside a stroke than it is given with', () => {
    // Two pixels above the stroke at 20 pt, and one below it.
    const beside = canvas().fill(20, 37, 160, 2).fill(20, 40, 160, 1);
    const stroke = { pts: [10, 20, 90, 20], width: 0 };
    expect(run(canvas(), beside, { rects: [], strokes: [stroke] }).regions).toEqual([]);
    const out = run(canvas(), beside, { rects: [], strokes: [{ ...stroke, margin: 0.5 }] });
    expect(out.regions).toHaveLength(1);
    expect(out.regions[0]!.box).toEqual({ x: 10, y: 18.5, width: 80, height: 1 });
  });

  it('follows a slanted stroke and a curve', () => {
    const slanted = canvas();
    for (let i = 0; i < 80; i++) slanted.fill(20 + i, 20 + i, 2, 2);
    expect(
      run(canvas(), slanted, { rects: [], strokes: [{ pts: [10, 10, 50, 50], width: 1 }] }).regions,
    ).toEqual([]);
    // Far from the line the same ink is not explained.
    expect(
      run(canvas(), slanted, { rects: [], strokes: [{ pts: [10, 50, 50, 50], width: 1 }] }).regions,
    ).not.toEqual([]);
    // A curve is followed along its length: this one passes through (30, 25),
    // which its chord misses by far.
    const dot = canvas().fill(58, 48, 4, 4);
    const curve = { pts: [10, 40, 20, 20, 40, 20, 50, 40], width: 1 };
    const chord = { pts: [10, 40, 50, 40], width: 1 };
    expect(run(canvas(), dot, { rects: [], strokes: [curve] }).regions).toEqual([]);
    expect(run(canvas(), dot, { rects: [], strokes: [chord] }).regions).toHaveLength(1);
  });

  it('does not let a large change hide a different one next to it', () => {
    const explained = { rects: [{ x: 20, y: 15, width: 10, height: 5 }], strokes: [] };
    const newer = canvas().fill(40, 30, 20, 10).fill(100, 80, 10, 10);
    const out = run(canvas(), newer, explained);
    expect(out.regions.map((r) => r.box)).toEqual([{ x: 50, y: 40, width: 5, height: 5 }]);
  });

  it('keeps differences that are apart as separate regions, and joins those close together', () => {
    const apart = run(canvas(), canvas().fill(10, 10, 6, 6).fill(150, 90, 6, 6));
    expect(apart.regions).toHaveLength(2);
    const close = run(canvas(), canvas().fill(10, 10, 6, 6).fill(22, 10, 6, 6));
    expect(close.regions).toHaveLength(1);
    expect(close.regions[0]!.box).toEqual({ x: 5, y: 5, width: 9, height: 3 });
  });

  it('takes a place that lies within the box of another as part of it', () => {
    // An L, and a dot inside the box of the L that does not touch it.
    const newer = canvas().fill(10, 10, 150, 4).fill(10, 10, 4, 100).fill(100, 80, 4, 4);
    const out = run(canvas(), newer);
    expect(out.regions).toHaveLength(1);
    expect(out.regions[0]!.box).toEqual({ x: 5, y: 5, width: 75, height: 50 });
    expect(out.regions[0]!.pixels).toBe(600 + 400 - 16 + 16);
  });

  it('joins the nearest places into areas where a page has more than it lists', () => {
    // Twelve dots, each far enough from the next to be a place of its own.
    const dots = canvas();
    for (let row = 0; row < 3; row++) for (let column = 0; column < 4; column++) dots.fill(10 + column * 45, 10 + row * 40, 4, 4);
    const each = run(canvas(), dots, NOTHING, { ...P, residual: { ...P.residual, maxRegions: 12 } });
    expect(each.regions).toHaveLength(12);
    const joined = run(canvas(), dots, NOTHING, { ...P, residual: { ...P.residual, maxRegions: 10 } });
    expect(joined.regions.length).toBeLessThanOrEqual(10);
    expect(joined.regions.length).toBeGreaterThan(1);
    // Nothing is lost: every dot is in one of the areas.
    expect(joined.unexplained).toBe(12 * 16);
    // However many there are, there is at least one area.
    const one = run(canvas(), dots, NOTHING, { ...P, residual: { ...P.residual, maxRegions: 1 } });
    expect(one.regions.map((r) => r.box)).toEqual([{ x: 5, y: 5, width: 69.5, height: 42 }]);
  });

  it('orders regions top to bottom, left to right', () => {
    const out = run(canvas(), canvas().fill(150, 90, 6, 6).fill(150, 10, 6, 6).fill(10, 10, 6, 6));
    expect(out.regions.map((r) => [r.box.x, r.box.y])).toEqual([
      [5, 5],
      [75, 5],
      [75, 45],
    ]);
  });

  it('drops specks smaller than the noise floor', () => {
    expect(run(canvas(), canvas().fill(50, 50, 1, 2)).regions).toEqual([]);
    expect(run(canvas(), canvas().fill(50, 50, 2, 2)).regions).toHaveLength(1);
  });

  it('lets go of the same line drawn one pixel away', () => {
    const out = run(canvas().fill(20, 40, 100, 1), canvas().fill(20, 41, 100, 1));
    expect(out.regions).toEqual([]);
    expect(out.differing).toBeGreaterThan(0);
  });

  it('still reports a line that sits three pixels away', () => {
    const out = run(canvas().fill(20, 40, 100, 1), canvas().fill(20, 43, 100, 1));
    expect(out.regions).toHaveLength(1);
  });

  it('lets go of a line that falls between two pixel rows', () => {
    // The same line half a pixel lower: two gray rows instead of one black row.
    const between = canvas().fill(20, 40, 100, 2, 128);
    expect(run(canvas().fill(20, 40, 100, 1), between).regions).toEqual([]);
    expect(run(between, canvas().fill(20, 41, 100, 1)).regions).toEqual([]);
  });

  it('reports a line that became twice as thick', () => {
    const out = run(canvas().fill(20, 40, 100, 1), canvas().fill(20, 40, 100, 2));
    expect(out.regions).toHaveLength(1);
  });

  it('reports a change of colour in place', () => {
    const red = canvas();
    const green = canvas();
    for (let y = 40; y < 44; y++) {
      for (let x = 20; x < 120; x++) {
        red.data.set([200, 0, 0], (y * W + x) * 4);
        green.data.set([0, 110, 0], (y * W + x) * 4);
      }
    }
    expect(run(red, green).regions).toHaveLength(1);
  });

  describe('text set a little otherwise', () => {
    // A word of eight letters; its box, in points, with room for it three pixels lower.
    const word = (c: Canvas, dy: number, rgb: [number, number, number] = [0, 0, 0]) => {
      for (let k = 0; k < 8; k++) {
        for (let y = 40 + dy; y < 46 + dy; y++) {
          for (let x = 20 + k * 6; x < 23 + k * 6; x++) c.data.set(rgb, (y * W + x) * 4);
        }
      }
      return c;
    };
    const shifted = [{ box: { x: 9, y: 19, width: 30, height: 6 }, reach: 4 }];

    it('lets go of it within its box, as far as it was set off', () => {
      expect(run(word(canvas(), 0), word(canvas(), 3)).regions).toHaveLength(1);
      expect(run(word(canvas(), 0), word(canvas(), 3), { ...NOTHING, shifted }).regions).toEqual([]);
    });

    it('still reports it in another colour', () => {
      expect(run(word(canvas(), 0), word(canvas(), 1, [220, 0, 0]), { ...NOTHING, shifted }).regions).toHaveLength(1);
    });

    it('lets go of it as far as its box is set off, and further where its letters are smaller or larger', () => {
      const box = { x: 77, y: 703, width: 334, height: 11 };
      expect(setOff(box, box, 2, P.residual)).toBe(P.residual.shiftTolerance);
      // Another font's widths: the line is a point and a half longer.
      expect(setOff(box, { ...box, width: 335.5 }, 2, P.residual)).toBe(P.residual.shiftTolerance + 3);
      expect(setOff(box, { ...box, width: 360 }, 2, P.residual)).toBe(P.residual.setOffReach);
      // As long as before, of letters half a point smaller: those in the middle stand further off than its ends.
      expect(setOff(box, { ...box, y: 703.2, height: 10.5 }, 2, P.residual)).toBe(P.residual.setOffReach);
      // Turned by 90 degrees, its letters are as large as the box is wide.
      const turned = { x: 50, y: 100, width: 11, height: 334 };
      expect(setOff(turned, { ...turned, height: 335.5 }, 2, P.residual)).toBe(P.residual.shiftTolerance + 3);
    });

    it('lets go of nothing more outside the box', () => {
      const mark = (c: Canvas, dy: number) => c.fill(150, 40 + dy, 3, 6);
      expect(run(mark(canvas(), 0), mark(canvas(), 3), { ...NOTHING, shifted }).regions).toHaveLength(1);
    });
  });

  it('reads transparent pixels as blank paper', () => {
    const blank = new Canvas(W, H);
    blank.data.fill(0);
    expect(run(blank, canvas()).regions).toEqual([]);
    expect(run(blank, canvas().fill(40, 30, 20, 10)).regions).toHaveLength(1);
  });

  it('places regions by the origin of the raster', () => {
    const out = findResidual(
      canvas().data,
      canvas().fill(40, 30, 20, 10).data,
      { width: W, height: H, scale: 2, x: 100, y: -50 },
      NOTHING,
      P,
    );
    expect(out.regions[0]!.box).toEqual({ x: 120, y: -35, width: 10, height: 5 });
  });
});

describe('rasterGrid', () => {
  it('uses the configured scale for an ordinary page', () => {
    expect(rasterGrid({ width: 1190.55, height: 841.89 }, P.residual)).toEqual({
      scale: 2,
      width: 2382,
      height: 1684,
    });
  });
  it('lowers the scale for a page that would be too large', () => {
    const grid = rasterGrid({ width: 3370.39, height: 4767.87 }, P.residual); // A0
    expect(grid.scale).toBeLessThan(2);
    expect(grid.width * grid.height).toBeLessThanOrEqual(P.residual.maxPixels);
    expect(grid.width * grid.height).toBeGreaterThan(P.residual.maxPixels * 0.98);
  });
});
