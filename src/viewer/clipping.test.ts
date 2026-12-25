import { describe, expect, it } from 'vitest';
import type { ChangeItem, PageReport } from '../core/report';
import { CLIPPING, clippingOf } from './clipping';

const page = {
  index: 0,
  old: 0,
  new: 0,
  oldSize: { width: 800, height: 600 },
  newSize: { width: 800, height: 600 },
  transform: { scale: 1, dx: 0, dy: 0 },
  registration: { scaleX: 1, scaleY: 1, dx: 0, dy: 0 },
} as PageReport;

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'stroke',
  count: 1,
  oldValue: null,
  newValue: null,
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});
const column = { x: 400, y: 300, width: 8, height: 8 };

describe('clippingOf', () => {
  it('shows a small thing with enough round it to tell what it is', () => {
    const { old, new: now } = clippingOf(item({ kind: 'added', newBox: column }), page);
    // The detail bar draws it up to eight times as large; here there is more of the sheet.
    expect(now!.region.scale).toBeLessThanOrEqual(4);
    expect(CLIPPING.width / now!.region.scale).toBeGreaterThanOrEqual(150);
    // It is in the middle.
    expect(now!.region.x + CLIPPING.width / now!.region.scale / 2).toBeCloseTo(404);
    expect(now!.region.y + CLIPPING.height / now!.region.scale / 2).toBeCloseTo(304);
    // The old page at the same place, where nothing is yet.
    expect(old!.region).toEqual(now!.region);
    expect(now!.frame).toMatchObject({ absent: false });
    expect(old!.frame).toEqual({ ...now!.frame!, absent: true });
  });

  it('frames the change, with a little room, in the pixels of the picture', () => {
    const { frame, region } = clippingOf(item({ kind: 'added', newBox: column }), page).new!;
    expect(frame!.width).toBeGreaterThan(8 * region.scale);
    expect(frame!.x + frame!.width / 2).toBeCloseTo(CLIPPING.width / 2);
    expect(frame!.y + frame!.height / 2).toBeCloseTo(CLIPPING.height / 2);
  });

  it('shows all of a large thing, with a frame inside the picture', () => {
    const wall = { x: 100, y: 100, width: 600, height: 20 };
    const { new: now } = clippingOf(item({ oldBox: wall, newBox: wall }), page);
    expect(CLIPPING.width / now!.region.scale).toBeGreaterThanOrEqual(600);
    expect(now!.frame!.x).toBeGreaterThan(0);
    expect(now!.frame!.x + now!.frame!.width).toBeLessThan(CLIPPING.width);
  });

  it('has nothing for a side without the page, and no frame round a whole page', () => {
    const added = { ...page, old: null, oldSize: null };
    const { old, new: now } = clippingOf(item({ kind: 'added', target: 'page', newBox: { x: 0, y: 0, width: 800, height: 600 } }), added);
    expect(old).toBeNull();
    expect(now!.frame).toBeNull();
  });
});
