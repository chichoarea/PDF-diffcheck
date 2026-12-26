import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { marksChanged } from './changed';
import type { MarkSheet } from './legend';
import { readSheet } from './placed';
import { legendForAll, legendPages, poolOf } from './pool';
import { titleRank } from './title';
import { changesOf, circle, crossed, line, plainLegend, sheetOf, triangle, words } from './testMarks';

const params = DEFAULT_PARAMS.marks;
type Drawn = Partial<MarkSheet>;
const bars = (x: number, y: number, r = 4) => [...circle(x, y, r), line(x - r / 3, y - r / 2, x - r / 3, y + r / 2), line(x + r / 3, y - r / 2, x + r / 3, y + r / 2)];
const lettered = (letter: string, x: number, y: number, r = 4): Drawn => ({ lines: circle(x, y, r), texts: [words(letter, x - 1.4, y, 5)] });

/** The sheet with the legend of the set: nothing else of the plans is on it. */
const legend = (names = ['2口コンセント', '分電盤', '煙感知器', '照明', '改修番号の説明']) =>
  sheetOf(
    plainLegend(60, 100, [{ mark: bars, text: names[0]! }, { mark: crossed, text: names[1]! }]),
    lettered('S', 60, 132), { texts: [words(names[2]!, 76, 132)] },
    { lines: circle(60, 148, 4), texts: [words(names[3]!, 76, 148)] },
    lettered('1', 60, 164), { texts: [words(names[4]!, 76, 164)] },
  );
const PLAN: Drawn = sheetOf({ lines: [...bars(300, 200), ...bars(400, 200), ...crossed(500, 200, 4)] });

function told(was: Drawn[], now: Drawn[], around: Drawn, legends: readonly MarkSheet[]) {
  const [old, next] = [sheetOf(around, ...was), sheetOf(around, ...now)];
  const pool = poolOf(legends.map((sheet) => legendForAll(sheet, params)), params);
  return marksChanged(changesOf(old, next), { old: readSheet(old, params, { pool }), new: readSheet(next, params, { pool }) }, params).marks.map(({ kind, known }) => `${kind} ${known.mark?.old ?? ''}→${known.mark?.new ?? ''}`);
}

describe('the legend of another sheet of the set', () => {
  it('says what the marks of a plan are that has none of its own', () => {
    expect(told([], [{ lines: bars(700, 300) }], PLAN, [legend()])).toEqual(['added →2口コンセント']);
    expect(told([lettered('S', 700, 300)], [], PLAN, [legend()])).toEqual(['removed 煙感知器→']);
    expect(told([], [{ lines: bars(700, 300) }], PLAN, [])).toEqual([]);
  });

  it('says it only of a sheet that is drawn with several of its marks', () => {
    // One that looks like it on a sheet of another trade.
    expect(told([], [{ lines: bars(700, 300) }], sheetOf({ lines: bars(300, 200) }), [legend()])).toEqual([]);
  });

  it('says it only of marks that are drawn as large as they are there', () => {
    // In a trademark and in a table of figures there is much that looks like a mark, each at a size of its own.
    const stray = sheetOf({ lines: [...bars(300, 200, 2.4), ...crossed(500, 200, 7)] });
    expect(told([], [{ lines: bars(700, 300) }], stray, [legend()])).toEqual([]);
    expect(told([], [{ lines: bars(700, 300, 2.4) }], PLAN, [legend()])).toEqual([]);
  });

  it('says nothing of a plain ring, nor of a number in one: that is another thing on every sheet', () => {
    const around = sheetOf(PLAN, { lines: [...circle(300, 400, 4), ...circle(350, 400, 4), ...circle(400, 400, 4)] }, lettered('1', 300, 450));
    expect(told([], [{ lines: circle(700, 300, 4) }], around, [legend()])).toEqual([]);
    expect(told([], [lettered('1', 700, 300)], around, [legend()])).toEqual([]);
  });

  it('gives way to what the sheet itself says of a mark', () => {
    const own = sheetOf(PLAN, plainLegend(60, 100, [{ mark: bars, text: '3口コンセント' }, { mark: triangle, text: '点検口' }]));
    expect(told([], [{ lines: bars(700, 300) }], own, [legend()])).toEqual(['added →3口コンセント']);
  });

  it('says nothing of a mark that two sheets explain otherwise, and what both say of one they say alike', () => {
    expect(told([], [{ lines: bars(700, 300) }], PLAN, [legend(), legend()])).toEqual(['added →2口コンセント']);
    expect(told([], [{ lines: bars(700, 300) }], PLAN, [legend(), legend(['電話用端子', '分電盤', '煙感知器', '照明', ''])])).toEqual([]);
  });
});

describe('legendPages', () => {
  const page = (...texts: string[]) => titleRank(texts.map((text, n) => words(text, 100, 20 + 20 * n)));

  it('asks the sheets that say so in their title first, those before the sheet and near it before others', () => {
    const ranks = [page('凡例'), page('平面図'), page('記号'), page('凡例'), page('平面図'), page('断面図'), page('凡例')];
    expect(ranks).toEqual([2, 0, 1, 2, 0, 0, 2]);
    // The electrical sheets have theirs before them, and so have those of the next trade.
    expect(legendPages(ranks, 4)).toEqual([3, 0, 6, 2]);
    expect(legendPages(ranks, 5)).toEqual([3, 6, 0, 2]);
    // Its own is read as its own.
    expect(legendPages(ranks, 3)).toEqual([0, 6, 2]);
  });
});
