import { describe, expect, it } from 'vitest';
import type { PageText } from './engine';
import { findIn, findPage, inRows, queryOf, searchKey } from './find';

const SIZE = 10;
/** A run at a place, each letter as wide as it is high. */
const run = (str: string, x: number, y: number, part: Partial<PageText> = {}): PageText => ({
  str,
  bbox: { x, y, width: str.length * SIZE, height: SIZE },
  angle: 0,
  size: SIZE,
  edges: Array.from({ length: str.length + 1 }, (_, n) => n / str.length),
  ...part,
});
const find = (texts: PageText[], query: string) => findIn(findPage(texts), queryOf(query)!).map((boxes) => boxes.map(({ x, y, width }) => [Math.round(x), Math.round(y), Math.round(width)]));

describe('finding words on a page', () => {
  it('finds each place, and the part of the run it takes', () => {
    expect(find([run('柱C1と柱C2', 100, 50), run('柱', 300, 80)], '柱')).toEqual([[[100, 50, 10]], [[140, 50, 10]], [[300, 80, 10]]]);
  });

  it('takes full width and half width, capitals and small letters, and dashes alike', () => {
    expect(find([run('ＣＨ＝２７００', 0, 0)], 'ch=2700')).toEqual([[[0, 0, 70]]]);
    expect(find([run('X2–X3', 0, 0)], 'x2-x3')).toEqual([[[0, 0, 50]]]);
    expect(find([run('ｶﾞﾗｽ', 0, 0)], 'ガラス')).toHaveLength(1);
  });

  it('takes a number in a circle for itself, and a fraction for what it reads', () => {
    expect(find([run('①と1', 0, 0)], '①')).toEqual([[[0, 0, 10]]]);
    expect(find([run('①と1', 0, 0)], '1')).toEqual([[[20, 0, 10]]]);
    expect(find([run('½', 0, 0)], '1/2')).toHaveLength(1);
    expect(find([run('½', 0, 0)], '½')).toHaveLength(1);
  });

  it('goes over the runs of a line, and letters spread out', () => {
    expect(find([run('平', 0, 0), run('面', 25, 0), run('図', 50, 0)], '平面図')).toEqual([[[0, 0, 10], [25, 0, 10], [50, 0, 10]]]);
    expect(find([run('平 面 図', 0, 0)], '平面図')).toHaveLength(1);
    expect(find([run('平', 0, 0), run('面', 45, 0), run('図', 90, 0)], '平面図')).toHaveLength(1);
  });

  it('goes on in the next line', () => {
    expect(find([run('コンクリ', 0, 0), run('ートの', 0, 14)], 'コンクリート')).toEqual([[[0, 0, 40], [0, 14, 20]]]);
    // From the end of a long line, which may be a run by itself.
    expect(find([run('土', 520, 0), run('壤中', 0, 15)], '土壤')).toHaveLength(1);
    expect(find([run('the steel', 0, 0), run('frame is', 0, 14)], 'steel frame')).toHaveLength(1);
  });

  it('puts a word together that is divided at the end of a line', () => {
    const lines = [run('the amend-', 0, 0), run('ment of long-', 0, 14), run('term loans', 0, 28)];
    expect(find(lines, 'amendment')).toEqual([[[40, 0, 50], [0, 14, 40]]]);
    expect(find(lines, 'amend-ment')).toHaveLength(1);
    expect(find(lines, 'long-term')).toHaveLength(1);
    expect(find(lines, 'the')).toHaveLength(1);
    // A number that goes on, or a dash before a name, is as it is written.
    expect(find([run('A-', 0, 0), run('Bridge', 0, 14)], 'abridge')).toEqual([]);
  });

  it('does not put together what only stands side by side', () => {
    expect(find([run('91', 0, 0), run('0', 25, 0)], '910')).toEqual([]);
    expect(find([run('12', 0, 0), run('34', 0, 14)], '1234')).toEqual([]);
    expect(find([run('柱', 0, 0), run('梁', 200, 0)], '柱梁')).toEqual([]);
    expect(find([run('柱', 0, 0), run('梁', 0, 100)], '柱梁')).toEqual([]);
    expect(find([run('柱', 0, 0), run('梁', 12, 0, { angle: 90 })], '柱梁')).toEqual([]);
  });

  it('wants a space between two words where one was typed', () => {
    expect(find([run('visage', 0, 0)], 'vis age')).toEqual([]);
    // Nor a word with the beginning of the next.
    expect(find([run('long document summary', 0, 0)], 'long documents')).toEqual([]);
    expect(find([run('P h a s e 2', 0, 0)], 'phase')).toHaveLength(1);
    expect(find([run('it is a sum', 0, 0)], 'is a')).toHaveLength(1);
    expect(find([run('CH 2700', 0, 0)], 'CH2700')).toHaveLength(1);
  });

  it('gives a text painted twice once', () => {
    expect(find([run('階段', 0, 0), run('階段', 0.3, 0)], '階段')).toHaveLength(1);
    // A layer under what is shown, a few points off.
    expect(find([run('ﾏﾝﾎｰﾙ', 0, 0, { bbox: { x: 0, y: 0, width: 50, height: 10 } }), run('マンホール', 3, 4)], 'マンホール')).toHaveLength(1);
    // Two next to each other are two.
    expect(find([run('11', 0, 0)], '1')).toHaveLength(2);
  });

  it('knows roughly where in a line a word is when the file does not say', () => {
    const { edges: _, ...text } = run('illicit WWW', 0, 0);
    const box = findIn(findPage([text]), queryOf('www')!)[0]![0]!;
    // Seven narrow letters and a space take less than half of it.
    expect(box.x / 110).toBeGreaterThan(0.35);
    expect(box.x / 110).toBeLessThan(0.5);
  });

  it('goes through a drawing from the top down', () => {
    const found = findIn(findPage([run('窓', 200, 300), run('窓', 300, 102), run('窓', 100, 100)]), queryOf('窓')!);
    expect(inRows(found).map(([box]) => box!.x)).toEqual([100, 300, 200]);
  });

  it('looks for nothing where nothing is asked', () => {
    expect(queryOf(' 　')).toBeNull();
    expect(searchKey('Ａ １－２')).toBe('a1-2');
  });
});
