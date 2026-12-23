import { describe, expect, it } from 'vitest';
import { standsOf, textsOfGap, type TextBox } from './textStands';

const text = (x: number, y: number, width = 12, height = 6, size = 6): TextBox => ({ bbox: { x, y, width, height }, size });
const round = (v: number) => +v.toFixed(2);

describe('standsOf', () => {
  it('finds the text a line passes, whether through it or right beside it', () => {
    const stands = standsOf([text(40, 47), text(40, 80)], 0.5);
    // Level, through the middle of the first.
    const [stand, ...others] = stands({ x: 0, y: 50 }, { x: 100, y: 50 });
    expect(others).toEqual([]);
    expect(stand).toEqual({ box: [40, 52], clear: [37, 55], around: 3, size: 6 });
    // The other way round, from the first point on.
    expect(stands({ x: 100, y: 50 }, { x: 0, y: 50 })[0]!.box).toEqual([48, 60]);
    // Two points above it: it passes by, within half its size.
    expect(stands({ x: 0, y: 45 }, { x: 100, y: 45 })).toEqual([{ box: null, clear: [37, 55], around: 3, size: 6 }]);
    expect(stands({ x: 0, y: 43 }, { x: 100, y: 43 })).toEqual([]);
  });

  it('goes along a slanted line, in points along it', () => {
    const [stand] = standsOf([text(40, 47, 6)], 0.5)({ x: 0, y: 0 }, { x: 60, y: 60 });
    expect(stand!.box).toBeNull();
    expect(stand!.clear.map(round)).toEqual([round(44 * Math.SQRT2), round(49 * Math.SQRT2)]);
  });

  it('goes on to the texts next to it on the line, and no further', () => {
    const stands = standsOf([text(40, 47), text(56, 47), text(80, 47)], 0.5);
    const found = stands({ x: 42, y: 50 }, { x: 44, y: 50 });
    expect(found.map(({ box }) => box!.map(round))).toEqual([[-2, 10], [14, 26]]);
  });

  it('has none for a point, nor where no text is', () => {
    const stands = standsOf([text(40, 47)], 0.5);
    expect(stands({ x: 42, y: 50 }, { x: 42, y: 50 })).toEqual([]);
    expect(stands({ x: 0, y: 50 }, { x: 20, y: 50 })).toEqual([]);
  });
});

describe('textsOfGap', () => {
  const stands = standsOf([text(40, 47, 20), text(63, 47, 10)], 0.5)({ x: 0, y: 50 }, { x: 100, y: 50 });
  const one = stands.slice(0, 1);

  it('takes a gap as long as the text, give or take what it is kept clear of', () => {
    expect(textsOfGap([38, 62], one, 0.25)).toEqual(one);
    expect(textsOfGap([43, 57], one, 0.25)).toEqual(one);
    expect(textsOfGap([36.8, 63.2], one, 0.25)).toEqual(one);
  });

  it('takes one that goes over two texts side by side', () => {
    expect(textsOfGap([38, 75], stands, 0.25)).toEqual(stands);
  });

  it('does not take one that is longer, or within the text, or where there is none', () => {
    expect(textsOfGap([30, 62], one, 0.25)).toEqual([]);
    expect(textsOfGap([38, 70], one, 0.25)).toEqual([]);
    expect(textsOfGap([48, 53], one, 0.25)).toEqual([]);
    expect(textsOfGap([0, 10], one, 0.25)).toEqual([]);
    expect(textsOfGap([38, 62], [], 0.25)).toEqual([]);
  });
});
