import { describe, expect, it } from 'vitest';
import { toRawText, type PdfjsTextItem } from './pdfjsText';

const style = { ascent: 0.8, descent: -0.2, vertical: false };
// pdf.js viewport transforms at scale 1 for a 1000 × 800 pt page.
const upright = [1, 0, 0, -1, 0, 800];
const rotated90 = [0, 1, 1, 0, 0, 0]; // /Rotate 90: page becomes 800 × 1000

const item = (transform: number[], width = 30, height = 10): PdfjsTextItem => ({
  str: 'abc',
  transform,
  width,
  height,
  fontName: 'f',
});

describe('toRawText', () => {
  it('flips y so the origin is the top-left of the page', () => {
    const t = toRawText(item([10, 0, 0, 10, 100, 700]), style, upright);
    expect(t.x).toBeCloseTo(100);
    expect(t.y).toBeCloseTo(100);
    expect(t.angle).toBeCloseTo(0);
    expect(t.size).toBeCloseTo(10);
  });

  it('builds the box from the advance, ascent and descent', () => {
    const t = toRawText(item([10, 0, 0, 10, 100, 700]), style, upright);
    expect(t.bbox.x).toBeCloseTo(100);
    expect(t.bbox.width).toBeCloseTo(30);
    expect(t.bbox.y).toBeCloseTo(100 - 8); // ascent above the baseline
    expect(t.bbox.height).toBeCloseTo(10); // 0.8 up + 0.2 down
  });

  it('tells how far the text runs along its baseline, whichever way it goes', () => {
    expect(toRawText(item([10, 0, 0, 10, 100, 700]), style, upright).length).toBeCloseTo(30);
    expect(toRawText(item([6, 8, -8, 6, 100, 700]), style, upright).length).toBeCloseTo(30);
    expect(toRawText(item([10, 0, 0, 10, 100, 700], 10, 30), { ...style, vertical: true }, [0, 2, 2, 0, 0, 0]).length).toBeCloseTo(60);
  });

  it('handles text drawn rotated: reading upwards is -90° on screen', () => {
    const t = toRawText(item([0, 10, -10, 0, 400, 500]), style, upright);
    expect(t.x).toBeCloseTo(400);
    expect(t.y).toBeCloseTo(300);
    expect(t.angle).toBeCloseTo(-90);
    // The run now extends upwards on the page.
    expect(t.bbox.height).toBeCloseTo(30);
    expect(t.bbox.width).toBeCloseTo(10);
    expect(t.bbox.y).toBeCloseTo(300 - 30);
  });

  it('applies the page rotation', () => {
    const t = toRawText(item([10, 0, 0, 10, 100, 700]), style, rotated90);
    expect(t.x).toBeCloseTo(700);
    expect(t.y).toBeCloseTo(100);
    expect(t.angle).toBeCloseTo(90);
    expect(t.size).toBeCloseTo(10);
  });

  it('applies /UserUnit scaling to position, box and size', () => {
    const t = toRawText(item([10, 0, 0, 10, 100, 700]), style, [2, 0, 0, -2, 0, 1600]);
    expect(t.x).toBeCloseTo(200);
    expect(t.y).toBeCloseTo(200);
    expect(t.size).toBeCloseTo(20);
    expect(t.bbox.width).toBeCloseTo(60);
  });

  it('falls back to a plausible box when the font reports no metrics', () => {
    const t = toRawText(item([10, 0, 0, 10, 0, 100]), undefined, upright);
    expect(t.bbox.height).toBeCloseTo(10);
  });

  it('boxes vertical writing as a column running down from the origin', () => {
    // Of vertical writing pdf.js says its size as the width and how far it runs as the height.
    const t = toRawText(item([10, 0, 0, 10, 100, 700], 10, 30), { ...style, vertical: true }, upright);
    expect(t.bbox.x).toBeCloseTo(95);
    expect(t.bbox.width).toBeCloseTo(10);
    expect(t.bbox.y).toBeCloseTo(100);
    expect(t.bbox.height).toBeCloseTo(30);
    expect(t.size).toBeCloseTo(10);
    expect(t.angle).toBeCloseTo(90); // reads down the page
  });

  it('boxes vertical writing on a turned page: down the sheet as it is drawn, across it as it is shown', () => {
    const t = toRawText(item([10, 0, 0, 10, 100, 700], 10, 30), { ...style, vertical: true }, rotated90);
    expect(t.bbox.width).toBeCloseTo(30);
    expect(t.bbox.height).toBeCloseTo(10);
    expect(Math.abs(t.angle)).toBeCloseTo(180); // reads to the left
    expect(t.size).toBeCloseTo(10);
  });

  it('survives a degenerate text matrix', () => {
    const t = toRawText(item([0, 0, 0, 0, 5, 5], 0, 0), style, upright);
    expect(Number.isFinite(t.angle)).toBe(true);
    expect(t.bbox.width).toBe(0);
  });
});
