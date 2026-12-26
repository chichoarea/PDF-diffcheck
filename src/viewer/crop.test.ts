import { describe, expect, it } from 'vitest';
import type { ChangeItem, PageReport } from '../core/report';
import { cropRegions, flowCropRegions, lookAt, regionSeen } from './crop';

const page = (over: Partial<PageReport> = {}): PageReport => ({
  index: 0,
  old: 0,
  new: 0,
  oldSize: { width: 1000, height: 800 },
  newSize: { width: 1000, height: 800 },
  transform: { scale: 1, dx: 0, dy: 0 },
  registration: { scaleX: 1, scaleY: 1, dx: 0, dy: 0 },
  alignment: { method: 'identity', anchors: 3, inliers: 3 },
  textCount: { old: 0, new: 0 },
  strokeCount: { old: 0, new: 0 },
  hidden: { old: { texts: 0, strokes: 0 }, new: { texts: 0, strokes: 0 } },
  residual: null,
  ...over,
});

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: 'a',
  newValue: 'b',
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});

const PANE = { width: 300, height: 150 };
/** The page point at the centre of a crop. */
const centre = (r: { scale: number; x: number; y: number }) => ({
  x: r.x + PANE.width / 2 / r.scale,
  y: r.y + PANE.height / 2 / r.scale,
});

describe('cropRegions', () => {
  it('shows the item with some of what is around it, both sides at the same scale', () => {
    const box = { x: 400, y: 300, width: 60, height: 10 };
    const { old, new: now } = cropRegions(item({ oldBox: box, newBox: box }), page(), PANE);
    expect(centre(now!)).toEqual({ x: 430, y: 305 });
    expect(centre(old!)).toEqual({ x: 430, y: 305 });
    expect(old!.scale).toBe(now!.scale);
    // The crop is wider than the item, but the item is not lost in it.
    const shown = PANE.width / now!.scale;
    expect(shown).toBeGreaterThan(60 * 1.3);
    expect(shown).toBeLessThan(60 * 4);
  });

  it('draws a long line of text large enough to read, the whole of it', () => {
    // A line 240 points long, of 10 point text, was drawn at half life size: smaller than on the page beside it.
    const line = { x: 100, y: 500, width: 240, height: 10 };
    const pane = { width: 460, height: 177 };
    const { new: now } = cropRegions(item({ oldBox: line, newBox: line }), page(), pane);
    expect(now!.scale * line.height).toBeGreaterThan(13);
    expect(pane.width / now!.scale).toBeGreaterThan(line.width * 1.1);
    // The same for text that runs up the page.
    const upright = { x: 100, y: 200, width: 10, height: 240 };
    const { new: up } = cropRegions(item({ oldBox: upright, newBox: upright }), page(), pane);
    expect(pane.height / up!.scale).toBeGreaterThan(upright.height * 1.1);
    expect(pane.height / up!.scale).toBeLessThan(upright.height * 1.5);
  });

  // 「HDG」 of a list of abbreviations filled the picture, and what it stands for was cut off beside it.
  it('does not enlarge a label further than it takes to read it', () => {
    const label = { x: 400, y: 300, width: 16, height: 7 };
    const pane = { width: 650, height: 200 };
    const attrs = { size: 7, angle: 0 };
    const { old, new: now } = cropRegions(item({ kind: 'added', oldValue: null, newBox: label, newAttrs: attrs }), page(), pane);
    expect(now!.scale * 7).toBeCloseTo(20);
    expect(old!.scale).toBe(now!.scale);
    // What stands 100 points beside it is in the picture.
    expect(now!.x + pane.width / now!.scale).toBeGreaterThan(label.x + label.width + 100);
    // On a sheet of twice the size, of which it is a half: as large on both.
    const { old: was, new: is } = cropRegions(
      item({ oldBox: { x: 200, y: 150, width: 8, height: 3.5 }, oldAttrs: { size: 3.5, angle: 0 }, newBox: label, newAttrs: attrs }),
      page({ transform: { scale: 2, dx: 0, dy: 0 } }),
      pane,
    );
    expect(is!.scale * 7).toBeCloseTo(20);
    expect(was!.scale * 3.5).toBeCloseTo(20);
  });

  it('shows where a row of a table would stand in the file that does not have it', () => {
    const row = { x: 400, y: 300, width: 200, height: 20 };
    const place = { x: 400, y: 280, width: 200, height: 0 };
    const added = item({
      target: 'table',
      kind: 'added',
      oldValue: null,
      newBox: row,
      oldSpans: [{ page: 0, box: place }],
      newSpans: [{ page: 0, box: row }],
      table: { caption: null, part: 'row', row: ['C3'], column: [] },
    });
    const { old, new: now } = cropRegions(added, page(), PANE);
    expect(centre(now!)).toEqual({ x: 500, y: 310 });
    expect(centre(old!)).toEqual({ x: 500, y: 280 });
    expect(old!.scale).toBe(now!.scale);
  });

  describe('of a note', () => {
    const attrs = { size: 9, angle: 0 };
    const span = (x: number, y: number, width: number) => ({ page: 0, box: { x, y, width, height: 9 } });
    const pane = { width: 460, height: 150 };
    const shows = (region: { scale: number; x: number; y: number }, at: { x: number; y: number }) =>
      at.x >= region.x && at.y >= region.y && at.x <= region.x + pane.width / region.scale && at.y <= region.y + pane.height / region.scale;
    /** A note of twelve lines, 400 points wide. */
    const whole = { x: 100, y: 200, width: 400, height: 12 * 15 };

    it('is drawn large enough to read, from its beginning where it has no room', () => {
      const moved = item({ kind: 'moved', oldValue: 'a', newValue: 'a', oldBox: whole, newBox: { ...whole, y: 300 }, oldAttrs: attrs, newAttrs: attrs });
      const { old, new: now } = cropRegions(moved, page(), pane);
      expect(now!.scale * attrs.size).toBeGreaterThanOrEqual(10);
      expect(old!.scale).toBe(now!.scale);
      expect(shows(now!, { x: 100, y: 300 })).toBe(true);
      expect(shows(old!, { x: 100, y: 200 })).toBe(true);
      expect(now!.x).toBeGreaterThan(50);
    });

    it('shows the first of the places where it changed, however far apart they are', () => {
      const spans = [span(440, 200, 40), span(110, 350, 60)];
      const change = item({ oldBox: whole, newBox: whole, oldSpans: spans, newSpans: spans, oldAttrs: attrs, newAttrs: attrs });
      const { new: now } = cropRegions(change, page(), pane);
      expect(now!.scale * attrs.size).toBeGreaterThanOrEqual(10);
      expect(shows(now!, { x: 440, y: 200 })).toBe(true);
      expect(shows(now!, { x: 480, y: 209 })).toBe(true);
    });

    it('shows what comes after the numbers of a list, not blank paper before them', () => {
      const numbers = [span(100, 200, 14), span(100, 215, 14)];
      const at = { x: 100, y: 200, width: 14, height: 24 };
      const list = item({ oldValue: '(4)–(5)', newValue: '(3)–(4)', renumbered: true, oldBox: at, newBox: at, oldSpans: numbers, newSpans: numbers, oldAttrs: attrs, newAttrs: attrs });
      const { old, new: now } = cropRegions(list, page(), pane);
      expect(now!.x).toBeLessThan(100);
      expect(now!.x).toBeGreaterThan(70);
      expect(old!.x).toBe(now!.x);
      // …and of one number, which the item gives with its sentence.
      const one = item({ oldValue: '(4)', newValue: '(3)', context: '(3)弁の周囲には、空間を確保する。', oldBox: at, newBox: at, oldSpans: numbers.slice(0, 1), newSpans: numbers.slice(0, 1), oldAttrs: attrs, newAttrs: attrs });
      expect(cropRegions(one, page(), pane).new!.x).toBeGreaterThan(70);
      expect(cropRegions({ ...one, context: '弁(3)の周囲には、空間を確保する。' }, page(), pane).new!.x).toBeLessThan(20);
    });

    it('shows the same part of the page where words were taken out as where they were', () => {
      const sentence = { x: 120, y: 220, width: 150, height: 9 };
      const taken = (at: number) =>
        item({ kind: 'removed', oldValue: 'なお、工場製品でもよい。', newValue: null, oldBox: sentence, newBox: null, oldSpans: [span(120, 220, 150)], newSpans: [span(at, 205, 0)], oldAttrs: attrs });
      // After the end of the line before: the picture does not begin in the middle of that line.
      const { old, new: now } = cropRegions(taken(280), page(), pane);
      expect(now!.x).toBeCloseTo(old!.x);
      expect(shows(now!, { x: 280, y: 205 })).toBe(true);
      // …as the pages were compared…
      const shifted = page({ registration: { scaleX: 1, scaleY: 1, dx: 30, dy: 0 } });
      const over = cropRegions(taken(310), shifted, pane);
      expect(over.new!.x).toBeCloseTo(over.old!.x + 30);
      // …and moved on only as far as the place is in it.
      const far = cropRegions(taken(480), page(), pane);
      expect(far.new!.x).toBeGreaterThan(far.old!.x);
      expect(shows(far.new!, { x: 496, y: 205 })).toBe(true);
      // The same for words that were put in.
      const put = item({ ...taken(280), kind: 'added', oldValue: null, newValue: 'なお、工場製品でもよい。', oldBox: null, newBox: sentence, oldSpans: [span(280, 205, 0)], newSpans: [span(120, 220, 150)], oldAttrs: null, newAttrs: attrs });
      const there = cropRegions(put, page(), pane);
      expect(there.old!.x).toBeCloseTo(there.new!.x);
    });

    it('shows a word with the words around it, not blown up', () => {
      const word = [span(300, 200, 18)];
      const { new: now } = cropRegions(item({ oldBox: word[0]!.box, newBox: word[0]!.box, oldSpans: word, newSpans: word, oldAttrs: attrs, newAttrs: attrs }), page(), pane);
      expect(now!.scale * attrs.size).toBeLessThanOrEqual(20);
      expect(pane.width / now!.scale).toBeGreaterThan(200);
      expect(now!.x + pane.width / 2 / now!.scale).toBeCloseTo(309);
    });
  });

  it('shows the same place on the other side for an addition or a removal', () => {
    const box = { x: 400, y: 300, width: 60, height: 10 };
    const shifted = page({
      transform: { scale: 1, dx: 30, dy: -20 },
      registration: { scaleX: 1, scaleY: 1, dx: 30, dy: -20 },
    });
    const added = cropRegions(item({ kind: 'added', newBox: box }), shifted, PANE);
    expect(centre(added.new!)).toEqual({ x: 430, y: 305 });
    expect(centre(added.old!)).toEqual({ x: 400, y: 325 });
    const removed = cropRegions(item({ kind: 'removed', oldBox: box }), shifted, PANE);
    expect(centre(removed.old!)).toEqual({ x: 430, y: 305 });
    expect(centre(removed.new!)).toEqual({ x: 460, y: 285 });
  });

  it('finds the other side as the pages were compared: each direction scaled on its own', () => {
    const box = { x: 500, y: 400, width: 60, height: 10 };
    const replotted = page({
      transform: { scale: 0.995, dx: 0, dy: 0 },
      registration: { scaleX: 1.01, scaleY: 0.98, dx: -5, dy: 8 },
    });
    const removed = cropRegions(item({ kind: 'removed', oldBox: box }), replotted, PANE);
    // The old box's centre (530, 405) lands at (530 × 1.01 − 5, 405 × 0.98 + 8).
    expect(centre(removed.new!).x).toBeCloseTo(530.3);
    expect(centre(removed.new!).y).toBeCloseTo(404.9);
    const added = cropRegions(item({ kind: 'added', newBox: box }), replotted, PANE);
    expect(centre(added.old!).x).toBeCloseTo((530 + 5) / 1.01);
    expect(centre(added.old!).y).toBeCloseTo((405 - 8) / 0.98);
  });

  // Each in the middle of its picture, a mark that stands a little further along its wall looked the same in both.
  it('shows one place of the sheet in both pictures for lines that took the place of others', () => {
    const mark = item({ target: 'stroke', oldValue: null, newValue: null, oldBox: { x: 400, y: 300, width: 4, height: 4 }, newBox: { x: 408, y: 300, width: 4, height: 4 } });
    const { old, new: now } = cropRegions(mark, page({ registration: { scaleX: 1, scaleY: 1, dx: 20, dy: 0 } }), PANE);
    expect(centre(now!).x).toBeCloseTo(416);
    expect(centre(old!).x).toBeCloseTo(396);
    expect(old!.scale).toBe(now!.scale);
  });

  it('shows each side of a move where the thing is on that side', () => {
    const regions = cropRegions(
      item({
        kind: 'moved',
        oldBox: { x: 100, y: 100, width: 40, height: 10 },
        newBox: { x: 600, y: 500, width: 40, height: 10 },
      }),
      page(),
      PANE,
    );
    expect(centre(regions.old!)).toEqual({ x: 120, y: 105 });
    expect(centre(regions.new!)).toEqual({ x: 620, y: 505 });
  });

  it('keeps the two sides at the same size on paper when the sheets differ in scale', () => {
    const scaled = page({ transform: { scale: 2, dx: 0, dy: 0 } });
    const { old, new: now } = cropRegions(
      item({ oldBox: { x: 100, y: 100, width: 30, height: 5 }, newBox: { x: 200, y: 200, width: 60, height: 10 } }),
      scaled,
      PANE,
    );
    expect(old!.scale).toBeCloseTo(now!.scale * 2, 10);
    expect(centre(old!)).toEqual({ x: 115, y: 102.5 });
  });

  it('does not blow up something tiny', () => {
    const dot = { x: 400, y: 300, width: 1, height: 1 };
    const { new: now } = cropRegions(item({ oldBox: dot, newBox: dot }), page(), PANE);
    expect(now!.scale).toBeLessThanOrEqual(8);
  });

  it('shows a whole page for a page item, and nothing on the side that has no page', () => {
    const only = page({ old: null, oldSize: null });
    const regions = cropRegions(
      item({ kind: 'added', target: 'page', newBox: { x: 0, y: 0, width: 1000, height: 800 } }),
      only,
      PANE,
    );
    expect(regions.old).toBeNull();
    expect(regions.new!.scale).toBeCloseTo(150 / 800, 10);
    expect(centre(regions.new!)).toEqual({ x: 500, y: 400 });
  });

  it('has nothing to show for an item without a place', () => {
    expect(cropRegions(item({}), page(), PANE)).toEqual({ old: null, new: null });
  });
});

describe('flowCropRegions', () => {
  const line = (page: number, x: number, y: number, width: number) => ({
    page,
    box: { x, y, width, height: 10 },
  });

  it('shows a few words at twice life size, each file at its own page and place', () => {
    const changed = item({ oldSpans: [line(2, 100, 200, 40)], newSpans: [line(3, 300, 80, 44)] });
    const { old, new: now } = flowCropRegions(changed, PANE);
    expect(old).toMatchObject({ pageIndex: 2, scale: 2 });
    expect(now).toMatchObject({ pageIndex: 3, scale: 2 });
    expect(centre(old!)).toEqual({ x: 120, y: 205 });
    expect(centre(now!)).toEqual({ x: 322, y: 85 });
  });

  it('shows the place where a file has nothing of the item', () => {
    const added = item({
      kind: 'added',
      oldValue: null,
      oldSpans: [line(2, 160, 200, 0)],
      newSpans: [line(3, 100, 80, 60)],
    });
    expect(centre(flowCropRegions(added, PANE).old!)).toEqual({ x: 160, y: 205 });
  });

  it('shows a long passage from its beginning, no smaller than life size', () => {
    const lines = Array.from({ length: 20 }, (_, n) => line(3, 72, 100 + 14 * n, 450));
    const passage = item({ kind: 'added', oldValue: null, oldSpans: [], newSpans: [...lines, line(4, 72, 72, 450)] });
    const { old, new: now } = flowCropRegions(passage, PANE);
    expect(old).toBeNull();
    expect(now).toEqual({ pageIndex: 3, scale: 1, x: 56, y: 84 });
  });

  it('shows where a long passage that moved changed, on the page that is on', () => {
    const lines = (page: number) => Array.from({ length: 20 }, (_, n) => line(page, 72, 100 + 14 * n, 450));
    const passage = item({
      kind: 'moved',
      oldSpans: lines(2),
      newSpans: [...lines(3), line(4, 72, 72, 450)],
      parts: [{ oldValue: 'three', newValue: 'six', oldSpans: [line(2, 200, 366, 30)], newSpans: [line(4, 200, 72, 20)] }],
    });
    const { old, new: now } = flowCropRegions(passage, PANE);
    expect(old).toMatchObject({ pageIndex: 2, scale: 1 });
    expect(old!.y).toBeLessThan(366);
    expect(old!.y + PANE.height).toBeGreaterThan(376);
    expect(now).toMatchObject({ pageIndex: 4 });
  });
});

describe('in a figure that was compared by itself', () => {
  it('shows the same piece of it on both sides, equally large', () => {
    const at = page({ apart: [{ registration: { scaleX: 1.5, scaleY: 1.5, dx: 0, dy: 100 }, old: [{ x: 0, y: 200, width: 400, height: 200 }], new: [{ x: 0, y: 400, width: 600, height: 300 }] }] });
    const pane = { width: 300, height: 150 };
    const shown = cropRegions(item({ kind: 'added', target: 'stroke', oldValue: null, newBox: { x: 150, y: 550, width: 30, height: 15 } }), at, pane);
    const middle = (r: { x: number; y: number; scale: number }) => [r.x + pane.width / r.scale / 2, r.y + pane.height / r.scale / 2];
    expect(middle(shown.new!)[0]).toBeCloseTo(165);
    expect(middle(shown.old!)[0]).toBeCloseTo(110);
    expect(middle(shown.old!)[1]).toBeCloseTo(305);
    expect(shown.old!.scale / shown.new!.scale).toBeCloseTo(1.5);
  });
});

describe('a crop zoomed and moved', () => {
  const first = { pageIndex: 2, scale: 2, x: 100, y: 200 };
  const sheet = { width: 1000, height: 800 };
  const as = { scale: 1, tx: 0, ty: 0 };
  /** The page point at a place in the frame. */
  const under = (region: { scale: number; x: number; y: number }, at: { x: number; y: number }) => [region.x + at.x / region.scale, region.y + at.y / region.scale];

  it('is what it came up with until then', () => {
    expect(regionSeen(first, as)).toEqual(first);
  });
  it('is larger about the place pointed at', () => {
    const at = { x: 60, y: 40 };
    const seen = regionSeen(first, lookAt(as, { at, factor: 1.5 }, first, sheet, PANE));
    expect(seen.scale).toBe(3);
    expect(under(seen, at)).toEqual(under(first, at));
  });
  it('goes with the hand', () => {
    const seen = regionSeen(first, lookAt(as, { dx: 40, dy: -10 }, first, sheet, PANE));
    expect(seen).toEqual({ pageIndex: 2, scale: 2, x: 80, y: 205 });
  });
  it('gets no smaller than all of the sheet, nor larger than is of use, and stays put there', () => {
    const at = { x: 60, y: 40 };
    const small = lookAt(as, { at, factor: 0.001 }, first, sheet, PANE);
    expect(small.scale * first.scale * sheet.height).toBeCloseTo(PANE.height);
    const large = lookAt(as, { at, factor: 1000 }, first, sheet, PANE);
    expect(large.scale * first.scale).toBe(32);
    expect(lookAt(large, { at, factor: 2 }, first, sheet, PANE)).toEqual(large);
  });
  it('does not lose the sheet', () => {
    const seen = regionSeen(first, lookAt(as, { dx: 1e6, dy: 1e6 }, first, sheet, PANE));
    expect(seen.x * seen.scale).toBeGreaterThan(-PANE.width);
    expect(seen.y * seen.scale).toBeGreaterThan(-PANE.height);
  });
});
