import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { StrokeEntity } from '../strokes';
import { changedBefore, type ChangedIndex } from './again';
import { crossed, diamond, line } from './testMarks';

const pts = (lines: readonly StrokeEntity[]) => lines.map((one) => one.pts);

describe('changedBefore', () => {
  const index: ChangedIndex = new Map();
  const first = (id: string, was: readonly StrokeEntity[], now: readonly StrokeEntity[]) =>
    changedBefore(index, id, was.length === 0 ? 'added' : now.length === 0 ? 'removed' : 'changed', { was: pts(was), now: pts(now) }, DEFAULT_PARAMS.marks);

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

  it('says nothing of a line or two', () => {
    expect(first('i', [], [line(0, 0, 10, 0), line(0, 5, 10, 5)])).toBeNull();
    expect(first('j', [], [line(0, 50, 10, 50), line(0, 55, 10, 55)])).toBeNull();
  });
});
