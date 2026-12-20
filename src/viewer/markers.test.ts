import { describe, expect, it } from 'vitest';
import type { ChangeItem, PageReport } from '../core/report';
import { markersFor, mergeOverlapping, pickMarker, referenceBox, type Marker } from './markers';

const page = (transform = { scale: 1, dx: 0, dy: 0 }): PageReport => ({
  index: 0,
  old: 0,
  new: 0,
  oldSize: { width: 1000, height: 800 },
  newSize: { width: 1000, height: 800 },
  transform,
  registration: { scaleX: transform.scale, scaleY: transform.scale, dx: transform.dx, dy: transform.dy },
  alignment: { method: 'identity', anchors: 9, inliers: 9 },
  textCount: { old: 1, new: 1 },
  strokeCount: { old: 0, new: 0 },
  hidden: { old: { texts: 0, strokes: 0 }, new: { texts: 0, strokes: 0 } },
  residual: null,
});

const box = (x: number, y: number, width = 30, height = 10) => ({ x, y, width, height });

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: '910',
  newValue: '1820',
  oldBox: box(100, 100),
  newBox: box(100, 100, 40),
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});

const show = { showMoved: false };

describe('markersFor', () => {
  it('marks a change on the new side with the old value beside it', () => {
    const [m] = markersFor([item({})], page(), 'new', show);
    expect(m).toMatchObject({ id: 'p1-1', kind: 'changed', box: box(100, 100, 40), label: '910' });
  });

  it('marks a change on the old side at the old box, without a label', () => {
    const [m] = markersFor([item({})], page(), 'old', show);
    expect(m!.box).toEqual(box(100, 100));
    expect(m!.label).toBeNull();
  });

  it('carries a box across as the pages were compared: each direction scaled on its own', () => {
    // The new sheet was plotted 1 % wider and 2 % lower, and the drawing
    // shifted; one scale is only the nearest it comes for showing the pages.
    const replotted: PageReport = {
      ...page({ scale: 0.995, dx: 0, dy: 0 }),
      registration: { scaleX: 1.01, scaleY: 0.98, dx: -5, dy: 8 },
    };
    const removed = item({ kind: 'removed', newValue: null, newBox: null, oldBox: box(500, 400) });
    const onNew = markersFor([removed], replotted, 'new', show)[0]!.box;
    expect(onNew.x).toBeCloseTo(500);
    expect(onNew.y).toBeCloseTo(400);
    expect(onNew.width).toBeCloseTo(30.3);
    expect(onNew.height).toBeCloseTo(9.8);
    const added = item({ kind: 'added', oldValue: null, oldBox: null, newBox: box(500, 400, 30.3, 9.8) });
    const onOld = markersFor([added], replotted, 'old', show)[0]!.box;
    expect(onOld.x).toBeCloseTo(500);
    expect(onOld.y).toBeCloseTo(400);
    expect(onOld.width).toBeCloseTo(30);
    expect(onOld.height).toBeCloseTo(10);
  });

  it('shows a removal on the new page where it used to be', () => {
    const removed = item({ kind: 'removed', newValue: null, newBox: null, oldBox: box(200, 300) });
    const shifted = page({ scale: 1, dx: 20, dy: 10 });
    expect(markersFor([removed], shifted, 'new', show)[0]!.box).toEqual(box(220, 310));
    expect(markersFor([removed], shifted, 'old', show)[0]!.box).toEqual(box(200, 300));
  });

  it('shows an addition on the old page where it will be', () => {
    const added = item({ kind: 'added', oldValue: null, oldBox: null, newBox: box(220, 310) });
    const shifted = page({ scale: 2, dx: 20, dy: 10 });
    const [m] = markersFor([added], shifted, 'old', show);
    expect(m!.box).toEqual({ x: 100, y: 150, width: 15, height: 5 });
  });

  it('marks the same change on several pages on each of them, and on no other', () => {
    const repeated = item({ repeats: [2] });
    const on = (index: number) => ({ ...page(), index, old: index, new: index });
    expect(markersFor([repeated], on(2), 'new', show)).toHaveLength(1);
    expect(markersFor([repeated], on(0), 'old', show)).toHaveLength(1);
    expect(markersFor([repeated], on(1), 'new', show)).toEqual([]);
  });

  it('hides moved-only items unless asked for', () => {
    const moved = item({ kind: 'moved', newValue: '910', newBox: box(400, 100) });
    expect(markersFor([moved], page(), 'new', show)).toEqual([]);
  });

  it('draws a moved item at its place on this side with a link from the other place', () => {
    const moved = item({ kind: 'moved', newValue: '910', oldBox: box(100, 100), newBox: box(400, 200) });
    const [onNew] = markersFor([moved], page(), 'new', { showMoved: true });
    expect(onNew!.box).toEqual(box(400, 200));
    expect(onNew!.link).toEqual({ from: { x: 115, y: 105 }, to: { x: 415, y: 205 } });
    expect(onNew!.ghost).toEqual(box(100, 100));
    const [onOld] = markersFor([moved], page(), 'old', { showMoved: true });
    expect(onOld!.box).toEqual(box(100, 100));
    expect(onOld!.ghost).toEqual(box(400, 200));
  });

  it('only returns items of the given page', () => {
    expect(markersFor([item({ page: 3 })], page(), 'new', show)).toEqual([]);
  });

  it('frames the whole page for a page that only one file has', () => {
    const lone: PageReport = { ...page(), old: null, oldSize: null };
    const added = item({ kind: 'added', target: 'page', oldValue: null, newValue: null, oldBox: null, newBox: box(0, 0, 1000, 800) });
    expect(markersFor([added], lone, 'new', show)[0]!.box).toEqual(box(0, 0, 1000, 800));
    // The old file has no such page: nothing to draw on.
    expect(markersFor([added], lone, 'old', show)).toEqual([]);
  });
});

describe('pickMarker', () => {
  const m = (id: string, b: ReturnType<typeof box>): Marker => ({
    id,
    kind: 'changed',
    box: b,
    label: null,
    link: null,
    ghost: null,
  });

  it('returns the marker under the point', () => {
    expect(pickMarker([m('a', box(0, 0)), m('b', box(100, 0))], { x: 110, y: 5 }, 0)).toBe('b');
  });

  it('allows a little slop around the box', () => {
    expect(pickMarker([m('a', box(0, 0))], { x: 32, y: 5 }, 3)).toBe('a');
    expect(pickMarker([m('a', box(0, 0))], { x: 40, y: 5 }, 3)).toBeNull();
  });

  it('prefers the smallest marker when several contain the point', () => {
    const markers = [m('page', box(0, 0, 1000, 800)), m('text', box(100, 100))];
    expect(pickMarker(markers, { x: 110, y: 105 }, 0)).toBe('text');
  });
});

describe('mergeOverlapping', () => {
  it('leaves separate boxes alone', () => {
    const boxes = [box(0, 0), box(100, 0)];
    expect(mergeOverlapping(boxes)).toEqual(boxes);
  });

  it('replaces overlapping boxes by their common bounds', () => {
    expect(mergeOverlapping([box(0, 0, 30, 10), box(20, 5, 30, 10)])).toEqual([box(0, 0, 50, 15)]);
  });

  it('keeps merging until nothing overlaps', () => {
    // a and c do not touch, but b bridges them once merged with a.
    const out = mergeOverlapping([box(0, 0, 10, 10), box(8, 0, 10, 10), box(16, 0, 10, 10)]);
    expect(out).toEqual([box(0, 0, 26, 10)]);
  });

  it('gives boxes that never overlap, whatever the input', () => {
    let seed = 5;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const boxes = Array.from({ length: 60 }, () => box(rnd() * 300, rnd() * 300, 5 + rnd() * 40, 5 + rnd() * 40));
    const out = mergeOverlapping(boxes);
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!;
        const b = out[j]!;
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }
    }
    // Nothing is lost: every input box lies inside some output box.
    for (const b of boxes) {
      expect(out.some((o) => o.x <= b.x && o.y <= b.y && o.x + o.width >= b.x + b.width && o.y + o.height >= b.y + b.height)).toBe(true);
    }
  });
});

describe('referenceBox', () => {
  const shifted = page({ scale: 1, dx: 20, dy: 10 });

  it('is the new box when there is one', () => {
    expect(referenceBox(item({}), shifted)).toEqual(box(100, 100, 40));
  });

  it('carries a removal over to where it was on the new page', () => {
    const removed = item({ kind: 'removed', newBox: null, oldBox: box(200, 300) });
    expect(referenceBox(removed, shifted)).toEqual(box(220, 310));
  });

  it('stays in old page coordinates on a page the new file does not have', () => {
    const lone: PageReport = { ...page(), new: null, newSize: null };
    const removed = item({ kind: 'removed', target: 'page', newBox: null, oldBox: box(0, 0, 1000, 800) });
    expect(referenceBox(removed, lone)).toEqual(box(0, 0, 1000, 800));
  });
});
