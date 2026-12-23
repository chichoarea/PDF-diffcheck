import { describe, expect, it } from 'vitest';
import { colourDifference, labOf, sameColour } from './colour';
import { DEFAULT_PARAMS } from './params';

const TOLERANCE = DEFAULT_PARAMS.strokes.colorTolerance;

describe('colourDifference (CIEDE2000)', () => {
  // Pairs from Sharma, Wu and Dalal (2005), table 1, with the hue edge cases.
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, -0.001, 2.49], [50, 0.0009, -2.49], 4.8045],
    [[50, -0.001, 2.49], [50, 0.0011, -2.49], 4.7461],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
  ] as const)('gives the published difference of %j and %j', (a, b, expected) => {
    expect(colourDifference(a, b)).toBeCloseTo(expected, 4);
    expect(colourDifference(b, a)).toBeCloseTo(expected, 4);
  });

  it('reads #rrggbb in L*a*b*, and nothing else', () => {
    const [l, a, b] = labOf('#ffffff')!;
    expect([l, Math.abs(a), Math.abs(b)].map((v) => +v.toFixed(1))).toEqual([100, 0, 0]);
    expect(labOf('#000000')).toEqual([0, 0, 0]);
    expect(labOf('#FF0000')!.map((v) => Math.round(v))).toEqual([53, 80, 67]);
    expect(labOf('pattern')).toBeNull();
  });
});

describe('sameColour', () => {
  it('takes black put out as another near black for black', () => {
    expect(sameColour('#2c2e35', '#000000', TOLERANCE)).toBe(true);
    expect(sameColour('#333333', '#000000', TOLERANCE)).toBe(true);
  });

  it('tells a grey from a lighter grey, and black from a colour or a mid grey', () => {
    expect(sameColour('#808080', '#c0c0c0', TOLERANCE)).toBe(false);
    expect(sameColour('#000000', '#ff0000', TOLERANCE)).toBe(false);
    expect(sameColour('#000000', '#0000ff', TOLERANCE)).toBe(false);
    expect(sameColour('#000000', '#808080', TOLERANCE)).toBe(false);
  });

  it('takes anything that is not a colour as itself only', () => {
    expect(sameColour('pattern', 'pattern', TOLERANCE)).toBe(true);
    expect(sameColour('pattern', '#000000', TOLERANCE)).toBe(false);
  });
});
