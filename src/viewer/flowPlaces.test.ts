import { describe, expect, it } from 'vitest';
import type { SharedStretch } from '../core/report';
import { atEnds, besideItem, besideText, goesOn, isInSight, ofPage, onText, pagesOfStretches, topInSight, type FlowPlace, type Reading } from './flowPlaces';
import { heightOf, onPaper, stripOf } from './strip';

type Row = [oldPage: number, oldFrom: number, oldTo: number, page: number, from: number, to: number];
const stretches = (...rows: Row[]): SharedStretch[] =>
  rows.map(([oldPage, oldFrom, oldTo, page, from, to]) => ({
    old: { page: oldPage, from: oldFrom, to: oldTo },
    new: { page, from, to },
  }));
const pages = (n: number) => stripOf(Array.from({ length: n }, () => ({ width: 595, height: 842 })));
const STRIPS = { old: pages(10), new: pages(12) };

/** A pane of 600 px at 2 px a point, with `y` of the page at its middle. */
const reading = (page: number, y: number, part: Partial<Reading> = {}): Reading => ({
  page,
  from: Math.max(0, y - 150),
  to: Math.min(842, y + 150),
  scale: 2,
  place: { y, down: 300, across: 0.5, zoom: 1 },
  ...part,
});
/** The same, where the pages follow one another: what is in sight does not end with the page. */
const running = (page: number, y: number, part: Partial<Reading> = {}): Reading => reading(page, y, { from: y - 150, to: y + 150, ...part });
/** Heights are worked out in the strip: a millionth of a point is no difference. */
const rounded = (y: number) => Math.round(y * 1e6) / 1e6;
const pageAndY = (there: FlowPlace | null) => there && [there.page, rounded(there.place.y)];
const beside = (rows: Row[], from: 'old' | 'new', at: Reading, now?: { page: number; y: number }) =>
  pageAndY(besideText(pagesOfStretches(stretches(...rows)), from, at, STRIPS, now));

describe('besideText: the place in the other file of what is on screen', () => {
  it('is the same line, at the same height of the screen and as large', () => {
    const there = besideText(pagesOfStretches(stretches([4, 100, 700, 6, 200, 800])), 'new', reading(6, 500), STRIPS);
    expect(there).toEqual({ page: 4, place: { y: expect.closeTo(400), down: 300, across: 0.5, zoom: 1 } });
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
    const along = (y: number, now?: { page: number; y: number }) => beside(rows, 'new', reading(0, y), now);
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

describe('besideText: over the end of a page, where the pages follow one another', () => {
  /** Where the other file is in its strip, as this one is scrolled from a height on a page by a point at a time. */
  const along = (rows: Row[], from: 'old' | 'new', start: [page: number, y: number], points: number) => {
    const to = from === 'old' ? 'new' : 'old';
    const heights: number[] = [];
    let now: { page: number; y: number } | undefined;
    for (let n = 0; n <= points; n++) {
      const past = start[1] + n - 842 - GAP / 2 > 0;
      const at = past ? running(start[0] + 1, start[1] + n - 842 - GAP) : running(start[0], start[1] + n);
      const there = besideText(pagesOfStretches(stretches(...rows)), from, at, STRIPS, now)!;
      now = { page: there.page, y: there.place.y };
      heights.push(heightOf(STRIPS[to], there.page, there.place.y));
    }
    return heights;
  };
  const GAP = STRIPS.new.pages[1]!.rect.y - 842;
  const steps = (heights: number[]) => heights.slice(1).map((height, n) => height - heights[n]!);

  it('goes on in step where both files end their page there', () => {
    const rows: Row[] = [
      [3, 60, 780, 3, 60, 780],
      [4, 60, 780, 4, 60, 780],
    ];
    const heights = along(rows, 'new', [3, 600], 500);
    for (const [n, height] of heights.entries()) expect(Math.abs(height - (heightOf(STRIPS.old, 3, 600) + n))).toBeLessThan(GAP);
  });

  it('waits at the line where the text of the other file goes on down its page', () => {
    // The next line of the old file is 20 points further down the same page.
    const rows: Row[] = [
      [3, 60, 400, 3, 440, 780],
      [3, 420, 800, 4, 60, 440],
    ];
    const heights = along(rows, 'new', [3, 700], 300);
    expect(heights[0]).toBeCloseTo(heightOf(STRIPS.old, 3, 320));
    expect(heights.at(-1)).toBeCloseTo(heightOf(STRIPS.old, 3, 420 + (700 + 300 - 842 - GAP - 60)));
    // From the last line of the one page to the first of the next: never back, and a little at a time.
    for (const step of steps(heights)) {
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(1.01);
    }
  });

  it('goes over the end of its page where the text of this one goes on down the page', () => {
    const rows: Row[] = [
      [3, 60, 400, 3, 440, 780],
      [3, 420, 800, 4, 60, 440],
    ];
    const heights = along(rows, 'old', [3, 380], 60);
    expect(heights[20]).toBeCloseTo(heightOf(STRIPS.new, 3, 780));
    expect(heights[40]).toBeCloseTo(heightOf(STRIPS.new, 4, 60));
    expect(steps(heights).every((step) => step >= 0)).toBe(true);
  });

  it('of two columns, goes on from the foot of the right one to the head of the next page', () => {
    const rows: Row[] = [
      [3, 60, 780, 3, 60, 780],
      [3, 60, 780, 3, 60, 780],
      [4, 60, 780, 4, 60, 780],
      [4, 60, 780, 4, 60, 780],
    ];
    const heights = along(rows, 'new', [3, 700], 300);
    expect(steps(heights).every((step) => step >= 0 && step < 2 * GAP)).toBe(true);
    expect(heights.at(-1)).toBeCloseTo(heightOf(STRIPS.old, 4, 1000 - 842 - GAP));
  });

  it('goes on in step past a picture that fills the foot of a page, with no text in sight', () => {
    const rows: Row[] = [
      [3, 60, 200, 3, 60, 200],
      [4, 600, 780, 4, 600, 780],
      [9, 60, 80, 3, 204, 224],
    ];
    expect(beside(rows, 'new', running(3, 700))).toEqual([3, 700]);
    expect(beside(rows, 'new', running(4, 200))).toEqual([4, 200]);
  });

  it('is level with the text that is in sight, over the empty end of a page', () => {
    // Both files leave the rest of the page empty; on the next one the old file begins 40 points further down.
    const rows: Row[] = [
      [3, 60, 300, 3, 60, 300],
      [4, 100, 780, 4, 60, 740],
    ];
    const strip = STRIPS.new;
    const along = (height: number) => {
      const { page, y } = onPaper(strip, height);
      const there = besideText(pagesOfStretches(stretches(...rows)), 'new', running(page, y), STRIPS)!;
      return heightOf(STRIPS.old, there.page, there.place.y) - height;
    };
    const [end, next] = [heightOf(strip, 3, 300), heightOf(strip, 4, 60)];
    // The last line of the page is in sight for half a screen, the first of the next one from half a screen before it.
    for (const past of [1, 70, 149]) expect(along(end + past)).toBeCloseTo(0);
    for (const before of [149, 70, 1]) expect(along(next - before)).toBeCloseTo(40);
    // What the two are apart is made up for between, a little at a time.
    const between = Array.from({ length: 30 }, (_, i) => along(end + 150 + i * 10));
    expect(between.every((apart, i) => i === 0 || (apart >= between[i - 1]! && apart - between[i - 1]! < 3))).toBe(true);
  });

  it('does not run through a page that is in this file only', () => {
    const rows: Row[] = [
      [3, 60, 780, 3, 60, 780],
      [4, 60, 780, 5, 60, 780],
    ];
    expect(beside(rows, 'new', running(4, 400))).toEqual([3, 780]);
  });

  it('goes by the text of all that is in sight, not of one page only', () => {
    // A heading that moved is all there is on this page; what is on the one before stayed.
    const rows: Row[] = [
      [3, 60, 780, 3, 60, 780],
      [8, 300, 320, 4, 40, 60],
    ];
    expect(beside(rows, 'new', running(4, 50, { from: -400, to: 80 }))![0]).toBe(3);
  });
});

describe('onText: a line to go by, where the page is shown larger or smaller', () => {
  const pages = pagesOfStretches(stretches([0, 60, 110, 2, 60, 110], [1, 60, 700, 3, 60, 700]));

  it('is the middle of the screen where there is text', () => {
    expect(onText(pages, 'new', reading(3, 400), STRIPS.new)).toEqual({ page: 3, place: { y: expect.closeTo(400), down: expect.closeTo(300), across: 0.5, zoom: 1 } });
  });

  it('is the last line in sight above an empty part of the page', () => {
    expect(onText(pages, 'new', reading(2, 240), STRIPS.new)).toEqual({
      page: 2,
      place: { y: expect.closeTo(110), down: expect.closeTo(40), across: 0.5, zoom: 1 },
    });
  });

  it('is the first line of the next page where that is nearer and in sight', () => {
    const at = running(2, 800);
    const top = heightOf(STRIPS.new, 3, 60) - heightOf(STRIPS.new, 2, 0);
    expect(onText(pages, 'new', at, STRIPS.new)).toEqual({
      page: 3,
      place: { y: expect.closeTo(60), down: expect.closeTo(300 + (top - 800) * 2), across: 0.5, zoom: 1 },
    });
  });

  it('is the middle of the screen where no text is in sight', () => {
    expect(onText(pages, 'new', reading(2, 600), STRIPS.new)).toEqual({ page: 2, place: reading(2, 600).place });
    expect(onText(pages, 'new', reading(7, 600), STRIPS.new)).toEqual({ page: 7, place: reading(7, 600).place });
  });
});

describe('ofPage: what is in sight of one page, where it is to be there alone', () => {
  it('is what is in sight, as far as the page goes', () => {
    expect(ofPage(STRIPS.new, running(5, 100), 5)).toEqual({
      page: 5,
      from: 0,
      to: expect.closeTo(250),
      scale: 2,
      place: { y: expect.closeTo(100), down: expect.closeTo(300), across: 0.5, zoom: 1 },
    });
  });

  it('goes by the edge next to the middle of the screen, where that is on another page', () => {
    const past = heightOf(STRIPS.new, 5, 100) - heightOf(STRIPS.new, 4, 842);
    expect(ofPage(STRIPS.new, running(5, 100), 4)).toEqual({
      page: 4,
      from: expect.closeTo(842 + past - 150),
      to: 842,
      scale: 2,
      place: { y: 842, down: expect.closeTo(300 - past * 2), across: 0.5, zoom: 1 },
    });
  });

  it('counts in the points of that page, where it is of another size', () => {
    const slides = stripOf([
      { width: 800, height: 450 },
      { width: 400, height: 300 },
    ]);
    const top = heightOf(slides, 1, 0);
    const at = reading(0, 440, { from: 240, to: 640, scale: 1.5 });
    expect(ofPage(slides, at, 1)).toEqual({
      page: 1,
      from: 0,
      to: expect.closeTo((640 - top) / 2),
      scale: expect.closeTo(3),
      place: { y: 0, down: expect.closeTo(300 + (top - 440) * 1.5), across: 0.5, zoom: 1 },
    });
  });

  it('leaves the text of the other pages out of what onText goes by', () => {
    const text = pagesOfStretches(stretches([0, 60, 700, 4, 60, 700], [1, 60, 110, 5, 60, 110]));
    const at = running(5, 40);
    expect(onText(text, 'new', at, STRIPS.new).page).toBe(5);
    expect(pageAndY(onText(text, 'new', ofPage(STRIPS.new, at, 4), STRIPS.new))).toEqual([4, 842]);
    expect(pageAndY(onText(text, 'new', ofPage(STRIPS.new, running(5, -30), 4), STRIPS.new))).toEqual([4, 700]);
  });
});

describe('besideItem: the place of the item selected, while it is in sight', () => {
  const box = (y: number) => ({ x: 60, y, width: 100, height: 12 });

  it('puts it at the same height of the screen', () => {
    const item = { old: { page: 2, box: box(700) }, new: { page: 5, box: box(420) } };
    expect(besideItem(item, 'new', reading(5, 400), STRIPS)).toEqual({
      page: 2,
      place: { y: 700, down: expect.closeTo(340), across: 0.5, zoom: 1 },
    });
  });

  it('is found on the next page too, where the pages follow one another', () => {
    const item = { old: { page: 2, box: box(700) }, new: { page: 5, box: box(40) } };
    const at = running(4, 780);
    const top = heightOf(STRIPS.new, 5, 40) - heightOf(STRIPS.new, 4, 780);
    expect(besideItem(item, 'new', at, STRIPS)).toEqual({
      page: 2,
      place: { y: 700, down: expect.closeTo(300 + top * 2), across: 0.5, zoom: 1 },
    });
    expect(isInSight(STRIPS.new, at, item.new)).toBe(true);
    // Read page by page, the page ends what is in sight.
    expect(besideItem(item, 'new', reading(4, 780), STRIPS)).toBeNull();
    expect(isInSight(STRIPS.new, reading(4, 780), item.new)).toBe(false);
  });

  it('says nothing of one on another page, or scrolled out of sight', () => {
    const item = { old: { page: 2, box: box(700) }, new: { page: 5, box: box(420) } };
    expect(besideItem(item, 'new', reading(6, 400), STRIPS)).toBeNull();
    expect(besideItem(item, 'new', reading(5, 600), STRIPS)).toBeNull();
    expect(besideItem({ old: null, new: item.new }, 'new', reading(5, 400), STRIPS)).toBeNull();
  });
});

describe('goesOn: where a file is, shown larger, smaller or one page at a time', () => {
  const pages = pagesOfStretches(stretches([0, 60, 700, 4, 60, 700], [1, 60, 700, 5, 60, 700]));
  const at = (y: number) => ({ page: 5, box: { x: 60, y, width: 100, height: 12 } });
  const slides = stripOf(Array.from({ length: 6 }, () => ({ width: 800, height: 450 })));
  /** Two slides in sight, all of both, with the middle of the screen near the foot of the first. */
  const two = (page: number): Reading => reading(page, 440, { from: -10, to: 890, scale: 0.7 });

  it('is at the line in the middle of the screen', () => {
    expect(goesOn(pages, 'new', running(5, 400), STRIPS.new, { item: null, named: 5, alone: false })).toEqual({
      page: 5,
      place: { y: expect.closeTo(400), down: expect.closeTo(300), across: 0.5, zoom: 1 },
      named: 5,
      whole: false,
    });
    // Over the end of a page too, whichever of the two is named.
    expect(goesOn(pages, 'new', running(4, 690), STRIPS.new, { item: null, named: 5, alone: false })).toMatchObject({ page: 4, named: 5, whole: false });
  });

  it('is at the item selected, as long as it is in sight', () => {
    const over = running(4, 780);
    expect(goesOn(pages, 'new', over, STRIPS.new, { item: at(40), named: 4, alone: false })).toEqual({
      page: 5,
      place: { y: 40, down: expect.closeTo(300 + (heightOf(STRIPS.new, 5, 40) - heightOf(STRIPS.new, 4, 780)) * 2), across: 0.5, zoom: 1 },
      named: 4,
    });
    expect(goesOn(pages, 'new', over, STRIPS.new, { item: at(40), named: 4, alone: true }).page).toBe(5);
    expect(goesOn(pages, 'new', over, STRIPS.new, { item: at(400), named: 4, alone: true }).page).toBe(4);
  });

  it('is on the page named, where there is to be one at a time', () => {
    expect(goesOn(pages, 'new', running(5, 40), STRIPS.new, { item: null, named: 4, alone: true })).toMatchObject({ page: 4, place: { y: 842 }, named: 4 });
  });

  it('is on the page named where all of it is in sight, and all of it is to stay so', () => {
    expect(goesOn(null, 'new', two(2), slides, { item: null, named: 2, alone: false })).toMatchObject({ page: 2, named: 2, whole: true });
    expect(goesOn(null, 'new', two(2), slides, { item: null, named: 3, alone: false })).toMatchObject({ page: 2, named: 3, whole: false });
    expect(goesOn(null, 'new', two(2), slides, { item: { page: 3, box: { x: 9, y: 200, width: 9, height: 9 } }, named: 2, alone: false }).whole).toBeUndefined();
  });

  it('is at the middle of the screen while nothing is known of the text', () => {
    expect(goesOn(null, 'new', running(5, 400), STRIPS.new, { item: null, named: 5, alone: false })).toMatchObject({ page: 5, place: { y: 400, down: 300 } });
  });
});

describe('topInSight: where what is on screen begins', () => {
  it('is on the page read, or on one before it', () => {
    expect(topInSight(STRIPS.new, reading(5, 400))).toEqual({ page: 5, y: expect.closeTo(250) });
    const above = topInSight(STRIPS.new, running(5, 100));
    expect(above.page).toBe(4);
    expect(above.y).toBeCloseTo(842 - 50 + (STRIPS.new.pages[1]!.rect.y - 842));
  });
});

describe('atEnds: both files at their beginning, or their end, together', () => {
  const there = (page: number, y: number) => ({ page, place: { y, down: 300, across: 0.5, zoom: 1 } });
  /** Where the top of the page is in the pane, in pixels. */
  const top = ({ place }: { place: { y: number; down: number } }) => place.down - place.y * 2;

  it('is the top of the first page where the other file is there', () => {
    // The page begins 300 - 140 * 2 = 20 pixels down the pane.
    expect(atEnds(there(0, 180), 'old', reading(0, 140, { from: 0 }), STRIPS)).toEqual({ page: 0, place: { y: 0, down: 20, across: 0.5, zoom: 1 } });
  });

  it('is the end of the last page where the other file is there', () => {
    expect(atEnds(there(11, 670), 'old', reading(9, 700, { to: 842 }), STRIPS)).toEqual({ page: 11, place: { y: expect.closeTo(842), down: expect.closeTo(584), across: 0.5, zoom: 1 } });
  });

  it('is the end of the last page also where that is short, and the one before it is what is read', () => {
    const short = { old: stripOf([{ width: 595, height: 842 }, { width: 595, height: 200 }]), new: stripOf([{ width: 595, height: 842 }, { width: 595, height: 200 }]) };
    const end = short.old.extent.height;
    // Both of its ends 100 points under the middle, and 110 in the other file.
    const at = running(0, end - 200, { to: end });
    const { page, place } = atEnds({ page: 1, place: { y: 200 - 190, down: 300, across: 0.5, zoom: 1 } }, 'old', at, short);
    expect(page).toBe(1);
    expect(place.y).toBeCloseTo(200);
    expect(place.down).toBeCloseTo(300 + 200 * 2);
  });

  it('comes level with the text again on the way, without a jump', () => {
    // 40 points apart: level after 120.
    const tops = Array.from({ length: 16 }, (_, n) => n * 10).map((gone) => top(atEnds(there(0, 190 + gone), 'old', reading(0, 150 + gone, { from: gone }), STRIPS)));
    expect(tops[0]).toBe(0);
    expect(tops[12]).toBe(300 - 2 * 310);
    // It goes the way of the other, no less than half as fast and no more than half as fast again.
    for (let n = 1; n < tops.length; n++) {
      expect(tops[n - 1]! - tops[n]!).toBeGreaterThan(10);
      expect(tops[n - 1]! - tops[n]!).toBeLessThan(30);
    }
  });

  it('leaves alone what is further in, or far apart, and what belongs to another page', () => {
    expect(atEnds(there(0, 480), 'old', reading(0, 440), STRIPS)).toEqual(there(0, 480));
    expect(atEnds(there(0, 350), 'old', reading(0, 150, { from: 0 }), STRIPS)).toEqual(there(0, 350));
    expect(atEnds(there(2, 180), 'old', reading(0, 140, { from: 0 }), STRIPS)).toEqual(there(2, 180));
  });
});
