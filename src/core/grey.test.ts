import { describe, expect, it } from 'vitest';
import { hasColour, takeColours } from './grey';

type Rgb = readonly [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** A picture of `width` × `height`, each pixel as `at` says. */
function picture(width: number, height: number, at: (x: number, y: number) => Rgb): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixels.set([...at(x, y), 255], (y * width + x) * 4);
  }
  return pixels;
}

/** The grey one colour becomes. */
function grey(colour: Rgb): number {
  const pixels = picture(1, 1, () => colour);
  takeColours(pixels);
  expect(pixels[1]).toBe(pixels[0]);
  expect(pixels[2]).toBe(pixels[0]);
  expect(pixels[3]).toBe(255);
  return pixels[0]!;
}

/** WCAG contrast of two greys. */
function contrast(a: number, b: number): number {
  const light = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

describe('takeColours', () => {
  it('leaves what is black, white or grey as it is', () => {
    for (const v of [0, 1, 77, 128, 200, 254, 255]) expect(grey([v, v, v])).toBe(v);
  });

  it('keeps paper light and ink dark', () => {
    expect(grey([255, 251, 235])).toBeGreaterThan(240);
    expect(grey([10, 10, 90])).toBeLessThan(50);
  });

  it('keeps a yellow line in sight on a pale fill, where its brightness alone would lose it', () => {
    const fills: Rgb[] = [[255, 224, 230], [220, 240, 255], [226, 245, 224], WHITE];
    for (const line of [[255, 230, 0], [255, 255, 0], [0, 255, 255]] as Rgb[]) {
      for (const fill of fills) expect(contrast(grey(line), grey(fill))).toBeGreaterThan(1.2);
    }
  });

  it('leaves words on a bright yellow fill readable', () => {
    for (const ink of [BLACK, [200, 0, 0], [0, 0, 200]] as Rgb[]) {
      expect(contrast(grey(ink), grey([255, 255, 0]))).toBeGreaterThan(3);
    }
  });
});

describe('hasColour', () => {
  const at = (width: number, height: number, colour: (x: number, y: number) => Rgb) =>
    hasColour(picture(width, height, colour), width, height);

  it('says no of a drawing in black and grey', () => {
    expect(at(200, 100, (x) => (x % 10 === 0 ? BLACK : x % 7 === 0 ? [180, 180, 180] : WHITE))).toBe(false);
  });

  it('says yes of a fill, however pale', () => {
    expect(at(200, 100, (x) => (x < 40 ? [255, 236, 236] : WHITE))).toBe(true);
  });

  it('says yes of one thin line, across or down', () => {
    expect(at(200, 100, (_, y) => (y === 50 ? [255, 0, 0] : WHITE))).toBe(true);
    expect(at(200, 100, (x) => (x === 50 ? [255, 0, 0] : WHITE))).toBe(true);
    // Seen from far off: half as wide as a pixel.
    expect(at(200, 100, (_, y) => (y === 50 ? [255, 128, 128] : WHITE))).toBe(true);
  });

  it('says yes of a red mark as small as a word', () => {
    expect(at(2000, 100, (x, y) => (x > 1000 && x < 1020 && y > 40 && y < 48 && x % 3 === 0 ? [220, 0, 0] : WHITE))).toBe(true);
  });

  it('says yes where the colours of a drawing make up for each other', () => {
    const pens: Rgb[] = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
    expect(at(210, 90, (_, y) => (y % 10 === 0 ? pens[(y / 10) % 3]! : WHITE))).toBe(true);
  });

  it('says no of near-black ink and of paper that is a little off white', () => {
    expect(at(200, 100, (x) => (x % 10 === 0 ? [44, 46, 53] : [252, 250, 244]))).toBe(false);
  });

  // Some screens draw the edges of black letters in colour, red to the left
  // of a stem and blue to the right: that is no colour of the drawing.
  it('says no of the coloured edges of black letters', () => {
    /** How much of the third of a pixel at `x` (in pixels) a stem of 1.4 px covers, softened over five thirds. */
    const covered = (x: number, stem: number) => {
      let sum = 0;
      for (const [k, w] of [[-2, 1], [-1, 2], [0, 3], [1, 2], [2, 1]] as const) {
        const third = x + k / 3;
        sum += (w / 9) * Math.max(0, Math.min(third + 1 / 6, stem + 1.4) - Math.max(third - 1 / 6, stem)) * 3;
      }
      return Math.round(255 * (1 - sum));
    };
    const line = (x: number): Rgb => {
      // Stems of letters, each at another place within its pixel.
      const letter = Math.floor(x / 6);
      const stem = letter * 6 + 2 + ((letter * 37) % 100) / 100;
      return [covered(x + 1 / 6, stem), covered(x + 1 / 2, stem), covered(x + 5 / 6, stem)];
    };
    const seen = line(2 + 6 * 3);
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(30);
    expect(at(300, 60, (x, y) => (y % 14 < 9 && x > 20 && x < 280 ? line(x) : WHITE))).toBe(false);
  });

  it('says no of the few off colours a scan in black and white is saved with', () => {
    let seed = 1;
    const noise = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed % 21) - 10;
    };
    expect(at(400, 200, (x) => {
      const v = x % 9 === 0 ? 40 : 240;
      return [v + noise(), v + noise(), v + noise()];
    })).toBe(false);
  });
});
