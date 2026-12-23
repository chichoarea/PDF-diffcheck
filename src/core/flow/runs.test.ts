import { describe, expect, it } from 'vitest';
import type { RawText } from '../engine';
import { flowRuns, partOf, type FlowRun } from './runs';

/** A text of 10 pt as it is drawn: `width` ems wide, from x 50. */
const raw = (str: string, ems: number, over: Partial<RawText> = {}): RawText => ({
  str,
  x: 50,
  y: 110,
  bbox: { x: 50, y: 100, width: ems * 10, height: 10 },
  angle: 0,
  size: 10,
  order: 0,
  layerOn: true,
  clip: 0,
  invisible: false,
  ...over,
});
const runOf = (str: string, ems: number, over?: Partial<RawText>) => flowRuns([raw(str, ems, over)], 0)[0]!;
/** Where a word of a run stands: how many ems from its start, and how wide. */
const placeOf = (run: FlowRun, word: string) => {
  const at = run.text.indexOf(word);
  const { x, width } = partOf(run, at, at + word.length);
  return [(x - 50) / 10, width / 10].map((v) => Math.round(v * 100) / 100);
};

describe('partOf', () => {
  it('finds a word by how wide the characters are: Japanese ones twice as wide, about, as Latin ones', () => {
    const run = runOf('管径25とする', 2 + 1.1 + 3);
    expect(placeOf(run, '25')).toEqual([2, 1.1]);
    expect(placeOf(run, 'とする')).toEqual([3.1, 3]);
  });

  it('…as they were written, where that is not how they read: letters and digits written full width', () => {
    const run = runOf('ＧＶ、ＢＶ及び２５ｍｍの配管', 14);
    expect(run.text).toBe('GV、BV及び25mmの配管');
    expect(placeOf(run, 'GV')).toEqual([0, 2]);
    expect(placeOf(run, '25mm')).toEqual([7, 4]);
    expect(placeOf(run, '配管')).toEqual([12, 2]);
    expect(partOf(run, 0, run.text.length)).toEqual(run.bbox);
  });

  it('…one character that reads as several, and two that read as one', () => {
    // 「㎡」 is one ideograph wide; so is half-width 「ｶﾞ」, which reads 「ガ」.
    const run = runOf('10㎡のｶﾞﾗｽ', 1.1 + 1 + 1 + 2);
    expect(run.text).toBe('10m2のガラス');
    expect(placeOf(run, 'm2')).toEqual([1.1, 1]);
    expect(placeOf(run, 'ガ')).toEqual([3.1, 1]);
    expect(placeOf(run, 'ス')).toEqual([4.6, 0.5]);
  });

  it('…and with the spaces that spread a label out', () => {
    const run = runOf('（ ア ） 名 称', 6 + 0.3 * 4 - 1);
    expect(run.text).toBe('(ア)名称');
    const [x, width] = placeOf(run, '名');
    expect(x).toBeCloseTo(3.9, 1);
    expect(width).toBeGreaterThanOrEqual(1);
  });

  it('…and by where each character stands, where that is known: Latin letters are not all as wide', () => {
    // "WILL i" as it is set: W 0.94, I 0.28, L 0.56 twice, i 0.22; and wider at the end.
    const run = runOf('WILL i ①', 5, { edges: [0, 0.188, 0.244, 0.356, 0.468, 0.6, 0.644, 0.8, 1] });
    expect(placeOf(run, 'WILL')).toEqual([0, 2.34]);
    expect(placeOf(run, 'i')).toEqual([3, 0.22]);
    expect(placeOf(run, '①')).toEqual([4, 1]);
  });

  it('…also where it is not written as it reads, and with spaces round it', () => {
    // 「　Ｇ㎡ 」: an ideographic space, a letter of one em, one character that reads as two, a space.
    const run = runOf('　Ｇ㎡ ', 4, { edges: [0, 0.25, 0.5, 0.9, 1] });
    expect(run.text).toBe('Gm2');
    expect(placeOf(run, 'G')).toEqual([1, 1]);
    expect(placeOf(run, 'm2')).toEqual([2, 1.6]);
  });

  it('…and where a space is read that is not written: 「5½」 is 5 1/2', () => {
    const run = runOf('SLAB 5½ THK', 6, { edges: [0, 0.1, 0.2, 0.3, 0.4, 0.45, 0.55, 0.7, 0.75, 0.85, 0.95, 1] });
    expect(run.text).toBe('SLAB 5 1/2 THK');
    expect(placeOf(run, '5 1/2')).toEqual([2.7, 1.5]);
    expect(placeOf(run, 'THK')).toEqual([4.5, 1.5]);
  });

  it('finds a word of a text that reads downwards, or upwards', () => {
    const at = (angle: number) => {
      const { x, y, width, height } = partOf(runOf('ＧＶとＢＶ、', 6, { bbox: { x: 40, y: 50, width: 10, height: 60 }, angle }), 3, 5);
      return [x, y, width, height].map(Math.round);
    };
    expect(at(90)).toEqual([40, 80, 10, 20]);
    expect(at(-90)).toEqual([40, 60, 10, 20]);
  });
});
