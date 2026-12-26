import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { StrokeEntity } from '../strokes';
import { knownOf, type NoteThere } from './known';
import { readSheet } from './placed';
import { line, sheetOf, triangle, words } from './testMarks';

const params = DEFAULT_PARAMS.marks;
const ptsOf = (lines: readonly StrokeEntity[]) => lines.map(({ pts }) => pts);
const told = (was: readonly StrokeEntity[], now: readonly StrokeEntity[], more: { old?: StrokeEntity[]; new?: StrokeEntity[]; notes?: NoteThere[]; kind?: 'moved' } = {}) =>
  knownOf(
    { kind: more.kind ?? (was.length === 0 ? 'added' : now.length === 0 ? 'removed' : 'changed'), was: ptsOf(was), now: ptsOf(now) },
    {
      old: readSheet(sheetOf({ lines: [...was, ...(more.old ?? [])] }), params),
      new: readSheet(sheetOf({ lines: [...now, ...(more.new ?? [])] }), params),
    },
    more.notes ?? [],
    params,
  );

describe('knownOf', () => {
  it('says that the same lines are drawn with another pen', () => {
    const run = [line(600, 300, 660, 300), line(660, 300, 660, 340)];
    const pen = (change: Partial<StrokeEntity>) => {
      const now = run.map((one) => ({ ...one, ...change }));
      return knownOf({ kind: 'changed', was: ptsOf(run), now: ptsOf(now) }, { old: readSheet(sheetOf({ lines: run }), params), new: readSheet(sheetOf({ lines: now }), params) }, [], params);
    };
    expect(pen({ dashes: [0, 0.4, 0.6, 1] })).toEqual({ pen: { dashed: true } });
    expect(pen({ width: 1 })).toEqual({ pen: { width: [0.5, 1] } });
    expect(pen({ color: '#ff0000' })).toEqual({ pen: { colour: true } });
  });

  it('says how far a mark went that still covers some of itself', () => {
    const [was, now] = [triangle(700, 300, 3), triangle(698, 300, 3)];
    // Of the side along the wall only the end that is bare now is told.
    const pieces = { was: [...ptsOf(was).slice(1), [701, 303, 703, 303]], now: [...ptsOf(now).slice(1), [695, 303, 697, 303]] };
    expect(knownOf({ kind: 'changed', ...pieces }, { old: readSheet(sheetOf({ lines: was }), params), new: readSheet(sheetOf({ lines: now }), params) }, [], params)).toEqual({ shift: [-2, 0] });
  });

  it('says how far the same lines went', () => {
    expect(told(triangle(700, 300, 3), triangle(692, 300, 3))).toEqual({ shift: [-8, 0] });
    // Larger, or with a line more, it is not the same.
    expect(told(triangle(700, 300, 3), triangle(692, 300, 3.5))).toBeUndefined();
    expect(told(triangle(700, 300, 3), [...triangle(692, 300, 3), line(689, 310, 695, 310)])).toBeUndefined();
    // Two lines are too few to tell one thing by, but for what the comparison found moved as it was.
    expect(told([line(700, 300, 720, 300)], [line(700, 306, 720, 306)])).toBeUndefined();
    expect(told([line(700, 300, 720, 300)], [line(700, 306, 720, 306)], { kind: 'moved' })).toEqual({ shift: [0, 6] });
  });

  const note = (kind: NoteThere['kind'], old: [number, number] | null, now: [number, number] | null): NoteThere => {
    const at = (place: [number, number] | null) => place && words('火打2本以上', place[0], place[1]).bbox;
    return { kind, text: '火打2本以上', old: at(old), new: at(now), size: 6 };
  };
  /** From the thing it speaks of to a shelf beside the note. */
  const leader = (x: number, y: number) => [line(600, 400, x - 14, y), line(x - 14, y, x - 1, y)];

  it('says that a leader went with its note', () => {
    const notes = [note('moved', [700, 300], [740, 330])];
    expect(told(leader(700, 300), leader(740, 330), { notes })).toEqual({ leader: { note: '火打2本以上', kind: 'moved' } });
    // Where only one end of it is told by itself, that belongs to it all the same.
    expect(told(leader(700, 300).slice(1), [], { notes })).toEqual({ leader: { note: '火打2本以上', kind: 'moved' } });
    expect(told([], leader(740, 330).slice(1), { notes })).toEqual({ leader: { note: '火打2本以上', kind: 'moved' } });
    expect(told([], leader(740, 330), { notes: [note('added', null, [740, 330])] })).toEqual({ leader: { note: '火打2本以上', kind: 'added' } });
  });

  it('names the notes of two leaders from the top down, whichever line comes first', () => {
    const upper = note('added', null, [740, 330]);
    const lower = { ...note('added', null, [740, 360]), text: '梁せい105以上' };
    const lines = [...leader(740, 360).slice(1), ...leader(740, 330).slice(1)];
    for (const some of [lines, [...lines].reverse()]) {
      expect(told([], some, { notes: [lower, upper] })).toEqual({ leader: { note: '火打2本以上、梁せい105以上', kind: 'added' } });
    }
  });

  it('takes no wall beside a label for a leader', () => {
    const notes = [note('added', null, [740, 330])];
    const wall = [line(600, 328, 739, 328), line(600, 332, 739, 332)];
    expect(told([], wall, { notes })).toBeUndefined();
    expect(told([], [line(600, 400, 700, 400)], { notes })).toBeUndefined();
    // More changed than the leader.
    expect(told([], [...leader(740, 330), line(400, 400, 420, 420)], { notes })).toBeUndefined();
  });
});
