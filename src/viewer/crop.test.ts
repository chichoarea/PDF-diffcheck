import { describe, expect, it } from 'vitest';
import type { ChangeItem, PageReport } from '../core/report';
import { cropRegions, flowCropRegions } from './crop';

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
});
