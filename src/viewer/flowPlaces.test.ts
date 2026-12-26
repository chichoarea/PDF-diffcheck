import { describe, expect, it } from 'vitest';
import type { SharedStretch } from '../core/report';
import { atEnds, besideItem, besideText, onText, pagesOfStretches, type Reading } from './flowPlaces';

type Row = [oldPage: number, oldFrom: number, oldTo: number, page: number, from: number, to: number];
const stretches = (...rows: Row[]): SharedStretch[] =>
  rows.map(([oldPage, oldFrom, oldTo, page, from, to]) => ({
    old: { page: oldPage, from: oldFrom, to: oldTo },
    new: { page, from, to },
  }));
const HEIGHTS = { old: Array.from({ length: 10 }, () => 842), new: Array.from({ length: 12 }, () => 842) };

/** A pane of 600 px at 2 px a point, with `y` of the page at its middle. */
const reading = (page: number, y: number, part: Partial<Reading> = {}): Reading => ({
  page,
  from: Math.max(0, y - 150),
  to: Math.min(842, y + 150),
  scale: 2,
  place: { y, down: 300, across: 0.5, zoom: 1 },
  ...part,
});
const beside = (rows: Row[], from: 'old' | 'new', at: Reading) => {
  const there = besideText(pagesOfStretches(stretches(...rows)), from, at, HEIGHTS);
  return there && [there.page, there.place.y];
};

describe('besideText: the place in the other file of what is on screen', () => {
  it('is the same line, at the same height of the screen and as large', () => {
    const there = besideText(pagesOfStretches(stretches([4, 100, 700, 6, 200, 800])), 'new', reading(6, 500), HEIGHTS);
    expect(there).toEqual({ page: 4, place: { y: 400, down: 300, across: 0.5, zoom: 1 } });
  });

  it('goes the other way too', () => {
    expect(beside([[4, 100, 700, 6, 200, 800]], 'old', reading(4, 400))).toEqual([6, 500]);
  });

  it('keeps step with lines set closer together', () => {
    expect(beside([[0, 100, 500, 0, 100, 300]], 'new', reading(0, 200))).toEqual([0, 300]);
  });

  it('beside the text of a page, goes on as far as the text does', () => {
    // A title page: nothing at the middle of the screen, a line below it.
    expect(beside([[0, 500, 520, 0, 500, 520]], 'new', reading(0, 400))).toEqual([0, 400]);
    expect(beside([[0, 500, 520, 0, 500, 520]], 'new', reading(0, 600))).toEqual([0, 600]);
    // …but not off the page.
    expect(beside([[0, 80, 90, 0, 400, 410]], 'new', reading(0, 300))).toEqual([0, 0]);
    expect(beside([[0, 800, 810, 0, 400, 410]], 'new', reading(0, 500))).toEqual([0, 842]);
  });

  it('in text only this file has, stays where it was put in; in text only the other has, goes through it', () => {
    const rows: Row[] = [
      [0, 100, 300, 0, 100, 300],
      [0, 304, 500, 0, 604, 800],
    ];
    // Read on from one end of it to the other, the other file moves on by a line, and never back.
    const there = [310, 400, 560, 603].map((y) => beside(rows, 'new', reading(0, y))![1]!);
    expect(there.every((y, i) => y >= (there[i - 1] ?? 300) && y <= 304)).toBe(true);
    expect(beside(rows, 'old', reading(0, 302))).toEqual([0, 452]);
  });

  it('of two columns, goes on with the one the other file is beside', () => {
    // The left one is further up in the old file, the right one is on the page after.
    const rows: Row[] = [
      [0, 50, 350, 0, 100, 400],
      [0, 354, 650, 0, 404, 700],
      [1, 100, 400, 0, 100, 400],
      [1, 410, 700, 0, 410, 700],
    ];
    const along = (y: number, now?: { page: number; y: number }) => {
      const there = besideText(pagesOfStretches(stretches(...rows)), 'new', reading(0, y), HEIGHTS, now)!;
      return [there.page, there.place.y];
    };
    expect(along(300)).toEqual([0, 250]);
    expect(along(300, { page: 1, y: 290 })).toEqual([1, 300]);
    // Also between two stretches of it, where the other column has a line.
    expect(along(405, { page: 1, y: 395 })).toEqual([1, 405]);
    expect(along(402, { page: 0, y: 340 })).toEqual([0, 352]);
  });

  it('on a page only this file has, is the end of what comes before', () => {
    const rows: Row[] = [
      [3, 100, 700, 3, 100, 700],
      [4, 100, 700, 5, 100, 700],
    ];
    expect(beside(rows, 'new', reading(4, 400))).toEqual([3, 700]);
  });

  it('on a page without text in both files, counts the pages on', () => {
    const rows: Row[] = [
      [2, 100, 700, 3, 100, 700],
      [5, 100, 700, 6, 100, 700],
    ];
    expect(beside(rows, 'new', reading(4, 400))).toEqual([3, 400]);
    expect(beside(rows, 'new', reading(5, 200))).toEqual([4, 200]);
  });

  it('before the first text shared, and after the last', () => {
    const rows: Row[] = [[2, 100, 700, 3, 100, 700]];
    expect(beside(rows, 'new', reading(2, 400))).toEqual([1, 400]);
    expect(beside(rows, 'new', reading(0, 400))).toEqual([0, 400]);
    expect(beside(rows, 'new', reading(4, 300))).toEqual([3, 300]);
    expect(beside(rows, 'new', reading(11, 300))).toEqual([9, 300]);
  });

  it('is not led away by a sentence that moved, among text that did not', () => {
    const rows: Row[] = [
      [4, 100, 390, 5, 100, 390],
      [9, 600, 620, 5, 394, 414],
      [4, 394, 700, 5, 418, 724],
    ];
    expect(beside(rows, 'new', reading(5, 404))![0]).toBe(4);
    // All of what is on screen moved: there it was.
    expect(beside([[9, 100, 700, 5, 100, 700]], 'new', reading(5, 404))).toEqual([9, 404]);
  });

  it('knows of no place where nothing is known of the text', () => {
    expect(beside([], 'new', reading(5, 404))).toBeNull();
  });
});

describe('onText: a line to go by, where the page is shown larger or smaller', () => {
  const pages = pagesOfStretches(stretches([0, 60, 110, 2, 60, 110], [1, 60, 700, 3, 60, 700]));

  it('is the middle of the screen where there is text', () => {
    expect(onText(pages, 'new', reading(3, 400))).toEqual({ page: 3, place: reading(3, 400).place });
  });

  it('is the last line in sight above an empty part of the page', () => {
    expect(onText(pages, 'new', reading(2, 240))).toEqual({
      page: 2,
      place: { y: 110, down: 40, across: 0.5, zoom: 1 },
    });
  });

  it('is the middle of the screen where no text is in sight', () => {
    expect(onText(pages, 'new', reading(2, 600))).toEqual({ page: 2, place: reading(2, 600).place });
    expect(onText(pages, 'new', reading(7, 600))).toEqual({ page: 7, place: reading(7, 600).place });
  });
});

describe('besideItem: the place of the item selected, while it is in sight', () => {
  const box = (y: number) => ({ x: 60, y, width: 100, height: 12 });

  it('puts it at the same height of the screen', () => {
    const item = { old: { page: 2, box: box(700) }, new: { page: 5, box: box(420) } };
    expect(besideItem(item, 'new', reading(5, 400))).toEqual({
      page: 2,
      place: { y: 700, down: 340, across: 0.5, zoom: 1 },
    });
  });

  it('says nothing of one on another page, or scrolled out of sight', () => {
    const item = { old: { page: 2, box: box(700) }, new: { page: 5, box: box(420) } };
    expect(besideItem(item, 'new', reading(6, 400))).toBeNull();
    expect(besideItem(item, 'new', reading(5, 600))).toBeNull();
    expect(besideItem({ old: null, new: item.new }, 'new', reading(5, 400))).toBeNull();
  });
});

describe('atEnds: both files at their beginning, or their end, together', () => {
  const there = (page: number, y: number) => ({ page, place: { y, down: 300, across: 0.5, zoom: 1 } });
  /** Where the top of the page is in the pane, in pixels. */
  const top = ({ place }: { place: { y: number; down: number } }) => place.down - place.y * 2;

  it('is the top of the first page where the other file is there', () => {
    // The page begins 300 - 140 * 2 = 20 pixels down the pane.
    expect(atEnds(there(0, 180), 'old', reading(0, 140, { from: 0 }), HEIGHTS)).toEqual({ page: 0, place: { y: 0, down: 20, across: 0.5, zoom: 1 } });
  });

  it('is the end of the last page where the other file is there', () => {
    expect(atEnds(there(11, 670), 'old', reading(9, 700, { to: 842 }), HEIGHTS)).toEqual({ page: 11, place: { y: 842, down: 584, across: 0.5, zoom: 1 } });
  });

  it('comes level with the text again on the way, without a jump', () => {
    // 40 points apart: level after 120.
    const tops = Array.from({ length: 16 }, (_, n) => n * 10).map((gone) => top(atEnds(there(0, 190 + gone), 'old', reading(0, 150 + gone, { from: gone }), HEIGHTS)));
    expect(tops[0]).toBe(0);
    expect(tops[12]).toBe(300 - 2 * 310);
    // It goes the way of the other, no less than half as fast and no more than half as fast again.
    for (let n = 1; n < tops.length; n++) {
      expect(tops[n - 1]! - tops[n]!).toBeGreaterThan(10);
      expect(tops[n - 1]! - tops[n]!).toBeLessThan(30);
    }
  });

  it('leaves alone what is further in, or far apart, and what belongs to another page', () => {
    expect(atEnds(there(0, 480), 'old', reading(0, 440), HEIGHTS)).toEqual(there(0, 480));
    expect(atEnds(there(0, 350), 'old', reading(0, 150, { from: 0 }), HEIGHTS)).toEqual(there(0, 350));
    expect(atEnds(there(2, 180), 'old', reading(0, 140, { from: 0 }), HEIGHTS)).toEqual(there(2, 180));
  });
});
