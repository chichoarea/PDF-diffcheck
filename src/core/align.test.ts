import { describe, expect, it } from 'vitest';
import { alignTexts, pairPages } from './align';
import { DEFAULT_PARAMS } from './params';
import type { TextEntity } from './normalize';

const text = (value: string, x: number, y: number, size = 10): TextEntity => ({
  text: value,
  x,
  y,
  bbox: { x, y: y - 8, width: value.length * 6, height: 10 },
  angle: 0,
  size,
});

const sheet = (): TextEntity[] => [
  text('X1', 100, 700),
  text('X2', 200, 700),
  text('X3', 300, 700),
  text('Y1', 50, 600),
  text('Y2', 50, 500),
  text('S-101', 900, 780),
  text('1F FRAMING PLAN', 800, 760),
];

const moved = (items: TextEntity[], scale: number, dx: number, dy: number): TextEntity[] =>
  items.map((t) => text(t.text, t.x * scale + dx, t.y * scale + dy));

const P = DEFAULT_PARAMS.align;

describe('alignTexts', () => {
  it('is the identity for identical pages', () => {
    const a = alignTexts(sheet(), sheet(), P);
    expect(a.transform).toEqual({ scale: 1, dx: 0, dy: 0 });
    expect(a.method).toBe('identity');
  });

  it('stays the identity when a few labels have moved', () => {
    const neu = sheet();
    neu[0] = text('X1', 140, 650);
    neu[5] = text('S-101', 500, 100);
    const a = alignTexts(sheet(), neu, P);
    expect(a.transform).toEqual({ scale: 1, dx: 0, dy: 0 });
  });

  it('finds a whole-sheet translation', () => {
    const a = alignTexts(sheet(), moved(sheet(), 1, 12.5, -7.25), P);
    expect(a.method).toBe('text-anchors');
    expect(a.transform.scale).toBe(1);
    expect(a.transform.dx).toBeCloseTo(12.5, 3);
    expect(a.transform.dy).toBeCloseTo(-7.25, 3);
  });

  it('finds a translation even when some labels moved on their own', () => {
    const neu = moved(sheet(), 1, 30, 40);
    neu[1] = text('X2', 999, 5);
    neu[3] = text('Y1', 3, 3);
    const a = alignTexts(sheet(), neu, P);
    expect(a.transform.dx).toBeCloseTo(30, 3);
    expect(a.transform.dy).toBeCloseTo(40, 3);
  });

  it('finds a uniform scale with translation (the sheet was re-plotted larger)', () => {
    const a = alignTexts(sheet(), moved(sheet(), 2, 5, 9), P);
    expect(a.transform.scale).toBeCloseTo(2, 5);
    expect(a.transform.dx).toBeCloseTo(5, 2);
    expect(a.transform.dy).toBeCloseTo(9, 2);
  });

  it('ignores labels that are not unique on both pages', () => {
    const old = [...sheet(), text('1820', 10, 10), text('1820', 20, 10)];
    const neu = [...moved(sheet(), 1, 8, 0), text('1820', 400, 400), text('1820', 600, 600)];
    const a = alignTexts(old, neu, P);
    expect(a.anchors).toBe(7);
    expect(a.transform.dx).toBeCloseTo(8, 3);
  });

  it('does not guess from too few anchors', () => {
    const old = [text('A', 0, 0), text('B', 100, 0)];
    const a = alignTexts(old, moved(old, 1, 50, 50), P);
    expect(a.transform).toEqual({ scale: 1, dx: 0, dy: 0 });
    expect(a.method).toBe('none');
  });

  it('falls back to the identity when no single transform explains the anchors', () => {
    const old = sheet();
    // Every label goes somewhere unrelated.
    const neu = old.map((t, i) => text(t.text, (i * 7919) % 1000, (i * 104729) % 800));
    const a = alignTexts(old, neu, P);
    expect(a.transform).toEqual({ scale: 1, dx: 0, dy: 0 });
    expect(a.method).toBe('none');
  });

  it('says how many of the anchors the transform explains', () => {
    const neu = moved(sheet(), 1, 30, 40);
    neu[1] = text('X2', 999, 5);
    const a = alignTexts(sheet(), neu, P);
    expect(a.anchors).toBe(7);
    expect(a.inliers).toBe(6);
    expect(alignTexts(sheet(), sheet(), P).inliers).toBe(7);
  });

  // A table that gained a row: what is above it keeps together, everything
  // below is pushed down, each block by its own amount.
  const table = (): TextEntity[] =>
    Array.from({ length: 12 }, (_, i) => text(`cell ${i}`, 60 + (i % 3) * 150, 100 + Math.floor(i / 3) * 40));

  it('aligns on the largest part that kept together when the rest was pushed apart', () => {
    const neu = table().map((t, i) =>
      i < 5 ? text(t.text, t.x + 12, t.y - 6) : text(t.text, t.x + 12 + i * 7, t.y + 30 + i * 13),
    );
    const a = alignTexts(table(), neu, P);
    expect(a.method).toBe('text-anchors');
    expect(a.transform).toEqual({ scale: 1, dx: 12, dy: -6 });
    expect(a.inliers).toBe(5);
  });

  it('finds the scale from the text size where the positions alone do not agree', () => {
    // Redrawn at 95 %, and again only the top keeps together.
    const neu = table().map((t, i) =>
      i < 5
        ? text(t.text, t.x * 0.95 + 11, t.y * 0.95 + 6, 9.5)
        : text(t.text, t.x * 0.95 + 11 + i * 5, t.y * 0.95 + 40 + i * 9, 9.5),
    );
    const a = alignTexts(table(), neu, P);
    expect(a.method).toBe('text-anchors');
    expect(a.transform.scale).toBeCloseTo(0.95, 4);
    expect(a.transform.dx).toBeCloseTo(11, 2);
    expect(a.transform.dy).toBeCloseTo(6, 2);
    expect(a.inliers).toBe(5);
  });

  it('keeps the identity when more of the sheet stayed than moved together', () => {
    const neu = table().map((t, i) =>
      i < 5 ? text(t.text, t.x, t.y) : i < 9 ? text(t.text, t.x + 20, t.y + 20) : text(t.text, t.x + i * 9, t.y + i * 17),
    );
    const a = alignTexts(table(), neu, P);
    expect(a.transform).toEqual({ scale: 1, dx: 0, dy: 0 });
    expect(a.method).toBe('identity');
    expect(a.inliers).toBe(5);
  });

  it('handles pages without any text', () => {
    expect(alignTexts([], [], P).transform).toEqual({ scale: 1, dx: 0, dy: 0 });
  });
});

describe('pairPages', () => {
  it('pairs by page number', () => {
    expect(pairPages(2, 2)).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: 1 },
    ]);
  });

  it('marks surplus pages of the new file as having no old page', () => {
    expect(pairPages(1, 3)).toEqual([
      { old: 0, new: 0 },
      { old: null, new: 1 },
      { old: null, new: 2 },
    ]);
  });

  it('marks surplus pages of the old file as having no new page', () => {
    expect(pairPages(2, 1)).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: null },
    ]);
  });
});
