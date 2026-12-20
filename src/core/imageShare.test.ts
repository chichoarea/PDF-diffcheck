import { describe, expect, it } from 'vitest';
import { imageShare } from './imageShare';

const page = { width: 600, height: 800 };

describe('imageShare', () => {
  it('is the share of the page that pictures cover', () => {
    expect(imageShare([{ x: 0, y: 0, width: 600, height: 800 }], page)).toBe(1);
    expect(imageShare([{ x: 0, y: 0, width: 300, height: 800 }], page)).toBeCloseTo(0.5, 2);
    expect(imageShare([], page)).toBe(0);
  });

  it('counts where pictures overlap once', () => {
    const two = [
      { x: 0, y: 0, width: 300, height: 400 },
      { x: 0, y: 0, width: 300, height: 400 },
      { x: 150, y: 0, width: 300, height: 400 },
    ];
    expect(imageShare(two, page)).toBeCloseTo(0.375, 2);
  });

  it('counts only what is on the page', () => {
    expect(imageShare([{ x: -600, y: -800, width: 1800, height: 2400 }], page)).toBe(1);
    expect(imageShare([{ x: 600, y: 0, width: 100, height: 100 }], page)).toBe(0);
  });

  it('is nothing for a page without size', () => {
    expect(imageShare([{ x: 0, y: 0, width: 10, height: 10 }], { width: 0, height: 0 })).toBe(0);
  });
});
