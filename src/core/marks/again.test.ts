import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { StrokeEntity } from '../strokes';
import { changedBefore, type ChangedIndex } from './again';
import { crossed, diamond, line } from './testMarks';

const pts = (lines: readonly StrokeEntity[]) => lines.map((one) => one.pts);

describe('changedBefore', () => {
  const index: ChangedIndex = new Map();
  const first = (id: string, was: readonly StrokeEntity[], now: readonly StrokeEntity[], said = '') =>
    changedBefore(index, id, was.length === 0 ? 'added' : now.length === 0 ? 'removed' : 'changed', { was: pts(was), now: pts(now) }, said, DEFAULT_PARAMS.marks);

  it('knows the same change at another place, whatever the order of its lines', () => {
    expect(first('a', diamond(100, 100, 5), crossed(100, 100, 4))).toBeNull();
    expect(first('b', diamond(300, 217.31, 5).reverse(), crossed(300, 217.31, 4))).toBe('a');
    expect(first('c', diamond(300, 400, 5), crossed(300, 400, 4))).toBe('a');
  });

  it('takes no other shape, size, place of the two or direction for it', () => {
    expect(first('d', diamond(300, 400, 5), crossed(300, 400, 5))).toBeNull();
    expect(first('e', diamond(300, 400, 5), crossed(303, 400, 4))).toBeNull();
    expect(first('f', crossed(300, 400, 4), diamond(300, 400, 5))).toBeNull();
    expect(first('g', [], crossed(300, 400, 4))).toBeNull();
    expect(first('h', [], crossed(500, 400, 4))).toBe('g');
  });

  it('tells two apart that are drawn alike and are not the same: AC-1 and AC-2 in a box, a detector for smoke and one for heat', () => {
    expect(first('k', [], diamond(100, 600, 6), 'AC-1')).toBeNull();
    expect(first('l', [], diamond(200, 600, 6), 'AC-2')).toBeNull();
    expect(first('m', [], diamond(300, 600, 6), 'AC-2')).toBe('l');
  });

  it('says nothing of a line or two', () => {
    expect(first('i', [], [line(0, 0, 10, 0), line(0, 5, 10, 5)])).toBeNull();
    expect(first('j', [], [line(0, 50, 10, 50), line(0, 55, 10, 55)])).toBeNull();
  });
});
