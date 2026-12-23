import { describe, expect, it } from 'vitest';
import { EMPTY_COMPARISON, type Comparison } from './comparison';
import { keep, keptOf } from './kept';

interface Left {
  comparison: Comparison;
  selectedId: string | null;
}

describe('keep', () => {
  const fixed: Left = { comparison: { ...EMPTY_COMPARISON, exported: true }, selectedId: 'p1-1' };
  const flow: Left = { comparison: EMPTY_COMPARISON, selectedId: null };

  it('keeps each way of comparing the two files apart, the last one left of each', () => {
    let kept = keep(null, '1:2', 'fixed', fixed);
    kept = keep(kept, '1:2', 'flow', flow);
    expect(keptOf(kept, '1:2', 'fixed')).toBe(fixed);
    expect(keptOf(kept, '1:2', 'flow')).toBe(flow);
    const again = { ...fixed, selectedId: 'p2-1' };
    expect(keptOf(keep(kept, '1:2', 'fixed', again), '1:2', 'fixed')).toBe(again);
  });

  it('keeps nothing of other files: another pair starts afresh', () => {
    const kept = keep(keep(null, '1:2', 'fixed', fixed), '3:4', 'flow', flow);
    expect(keptOf(kept, '3:4', 'fixed')).toBeUndefined();
    expect(keptOf(kept, '1:2', 'fixed')).toBeUndefined();
    expect(keptOf(kept, '3:4', 'flow')).toBe(flow);
    expect(keptOf(null, '1:2', 'fixed')).toBeUndefined();
  });
});
