import { describe, expect, it } from 'vitest';
import { linesAround, type Drawing } from './drawing';
import { figure, frame, line, named, ring, sheet, table, word } from './testSheet';
import { endOf, isScale, seriesOf, titlesOf } from './titles';

const titles = (drawing: Drawing) => titlesOf(drawing, linesAround(drawing.lines)).map(({ name }) => name);
/** Labels, so that a sheet has a size its text mostly is. */
const labels = Array.from({ length: 12 }, (_, n) => word('柱', 60 + 20 * n, 60, 6));

describe('isScale', () => {
  it('knows what a scale is written like', () => {
    for (const text of [
      '1:100', '1/50', 'S=1/50', 'SCALE: 1/4"=1\'-0"', '縮尺 1/50', '比例 1:50', '(1:20)', 'N.T.S.', 'SCALE: NTS', 'SCALE 4 : 1', '1 1/2"=1\'-0"',
    ]) expect(isScale(text), text).toBe(true);
    for (const text of ['1階平面図', '1/2', 'SCALE BAR', '100', '1:3 MORTAR']) expect(isScale(text), text).toBe(text === '1/2');
  });
});

describe('titlesOf', () => {
  it('are texts that name a figure and look like a title: larger, with a scale, a line under them', () => {
    const drawing = sheet({
      words: [...labels, word('1階平面図', 200, 500, 10), word('S=1/50', 270, 500, 7), word('2階平面図', 700, 500, 10), word('S=1/50', 770, 500, 7)],
      lines: [line(190, 510, 330, 510), line(690, 510, 830, 510)],
    });
    expect(titles(drawing)).toEqual(['1階平面図', '2階平面図']);
    expect(titles(sheet({ words: [...labels, word('SECTION A-A', 200, 500, 10), word('ELEVATION', 700, 500, 10)] }))).toEqual(['SECTION A-A', 'ELEVATION']);
    // Not 「詳細」 alone, which stands over a column of a list.
    expect(titles(sheet({ words: [
      ...labels, word('A部詳細', 200, 500, 10), word('納まり詳細', 700, 500, 10), word('詳細', 950, 500, 10),
    ] }))).toEqual(['A部詳細', '納まり詳細']);
  });

  it('…also with their letters set apart, each a text of its own', () => {
    const spaced = (text: string, x: number, y: number, size = 12) => [...text].map((letter, n) => word(letter, x + 2 * size * n, y, size));
    const drawing = sheet({
      words: [...labels, ...spaced('平面図', 200, 500), ...spaced('断面図', 700, 500), ...spaced('ふた', 960, 500)],
      lines: [line(195, 510, 265, 510), line(695, 510, 765, 510), line(955, 510, 1005, 510)],
    });
    expect(titles(drawing)).toEqual(['平面図', '断面図', 'ふた']);
  });

  it('go with the number in the circle beside them, and with their second line', () => {
    const one = (n: string, x: number, y: number, first: string, second?: string) => ({
      words: [named(n, x - 15.5, y, 9), word(first, x, y, 10), ...(second ? [word(second, x, y + 13, 10)] : [])],
      lines: [...ring(x - 15.5, y, 11), line(x - 4, y + 7, x + 150, y + 7)],
    });
    const drawing = sheet({ words: labels }, one('5', 200, 300, 'STRINGER CONN.', 'AT BASE'), one('6', 600, 300, 'TREAD DETAIL'), one('12', 200, 700, 'SECTION'));
    expect(titles(drawing)).toEqual(['5 STRINGER CONN. AT BASE', '6 TREAD DETAIL', '12 SECTION']);
  });

  it('…also with one that stands at the other end of the line under them', () => {
    const one = (n: string, x: number, y: number, text: string) => ({
      words: [named(n, x, y - 4, 7), named('S-3', x, y + 5, 5), word(text, x + 150, y - 5, 10)],
      lines: [...ring(x, y, 11), line(x - 11, y, x + 300, y)],
    });
    expect(titles(sheet(
      { words: labels }, one('4', 200, 300, 'POST SPLICE DETAIL'), one('6', 600, 300, 'BEAM TO POST DETAIL'),
    ))).toEqual(['4 POST SPLICE DETAIL', '6 BEAM TO POST DETAIL']);
    // Not that of the title over it.
    const over = { words: [named('A', 212, 284, 9), word('SECTION', 300, 279, 8)], lines: [...frame(204, 276, 16, 16), line(220, 284, 420, 284)] };
    expect(titles(sheet(
      { words: labels }, over, one('4', 200, 300, 'POST SPLICE DETAIL'), one('6', 600, 300, 'BEAM TO POST DETAIL'),
    ))).toEqual(['A SECTION', '4 POST SPLICE DETAIL', '6 BEAM TO POST DETAIL']);
  });

  it('…or in brackets', () => {
    const drawing = sheet({ words: [
      ...labels, word('(a)', 200, 300, 10), word('構成図', 222, 300, 10), word('(b)', 600, 300, 10), word('フランジ断面図', 622, 300, 10),
    ] });
    expect(titles(drawing)).toEqual(['(a) 構成図', '(b) フランジ断面図']);
  });

  it('…and with the number of the figure, which may stand a little apart from the name', () => {
    const captions = (...all: [number: string, name: string, x: number][]) => titles(sheet({ words: [
      ...labels, ...all.flatMap(([number, name, x]) => [word(number, x, 500, 7), word(name, x + 26, 500, 7)]),
    ] }));
    expect(captions(['图4', '混合样的采集方法示意图', 200], ['图5', '样品标签样式(示例)', 700])).toEqual(['图4 混合样的采集方法示意图', '图5 样品标签样式(示例)']);
    // Not what a text says of a figure.
    expect(captions(['図2', 'に示すとおり施工する', 200], ['図3', '参照', 700])).toEqual([]);
  });

  it('are those that look like them too, whatever they are called', () => {
    const words = [...labels, ...[['矩計図', 100], ['A部', 400], ['基礎', 700]].map(([text, x]) => word(text as string, x as number, 500, 12))];
    const lines = [100, 400, 700].map((x) => line(x - 5, 508, x + 60, 508));
    expect(titles(sheet({ words, lines }))).toEqual(['矩計図', 'A部', '基礎']);
    // Not the heading of the notes, though it is set the same.
    expect(titles(sheet({ words: [...words, word('特記事項', 900, 100, 12)], lines: [...lines, line(895, 108, 960, 108)] }))).toEqual(['矩計図', 'A部', '基礎']);
  });

  it('are not what refers to a figure, a line of a note, a cell of a table, what is written in the title block', () => {
    const notes = [word('詳細は矩計図による。', 100, 100, 6), word('SEE SECTION A-A', 100, 200, 10), word('柱の位置は構造図を参照', 100, 300, 10)];
    const list = table(300, 100, [80, 80], [['図面名称', '平面図'], ['図面名称', '断面図']], 10);
    const block = word('配置図', 1100, 800, 12);
    const drawing = sheet({ words: [...labels, ...notes, block], lines: figure(600, 300, 100, 100) }, list);
    expect(titlesOf(drawing, linesAround(drawing.lines), (box) => box.x > 1000)).toEqual([]);
  });

  it('…nor the name of the sheet, in a cell of its frame that has nothing drawn in it; a detail in a cell keeps its title', () => {
    const strip = [...frame(60, 40, 1070, 760), line(60, 710, 1130, 710), line(830, 710, 830, 800), line(90, 710, 90, 800)];
    const drawing = sheet({
      words: [...labels, named('A-A断面図', 300, 90, 12), named('B-B断面図', 700, 90, 12), named('歩道設置用鉄蓋構造図', 980, 755, 16)],
      lines: [...strip, ...figure(200, 120, 200, 300), ...figure(600, 120, 200, 300)],
    });
    expect(titles(drawing)).toEqual(['A-A断面図', 'B-B断面図']);
    const cells = [60, 595].map((x, n) => ({ words: [named(`${n + 1}部詳細図`, x + 260, 730, 12)], lines: figure(x + 100, 120, 300, 560) }));
    expect(titles(sheet({ words: labels, lines: [...frame(60, 40, 1070, 760), line(595, 40, 595, 800)] }, ...cells))).toEqual(['1部詳細図', '2部詳細図']);
  });

  it('take a box round a title with its scale for no cell', () => {
    const boxed = (text: string, x: number) => ({ words: [word(text, x + 6, 500, 9), word('1/100', x + 70, 500, 9)], lines: [...frame(x, 490, 110, 20)] });
    expect(titles(sheet({ words: labels }, boxed('1階平面図', 200), boxed('2階平面図', 700)))).toEqual(['1階平面図', '2階平面図']);
  });
});

describe('seriesOf', () => {
  const names = (...words: ReturnType<typeof word>[]) => seriesOf(words).map((titles) => titles.map(({ name }) => name));

  it('takes texts that are numbered one after the other for titles, the number apart or in one text', () => {
    expect(names(
      word('(a)', 100, 60), word('注油逆止弁', 120, 60), word('(b)', 400, 60), word('注油口金具', 420, 60),
    )).toEqual([['(a) 注油逆止弁', '(b) 注油口金具']]);
    expect(names(word('(2) 円形ダクト', 100, 300), word('(1) 長方形ダクト', 100, 60), word('ダクト', 100, 200))).toEqual([['(1) 長方形ダクト', '(2) 円形ダクト']]);
    expect(names(word('図2 点火回路', 100, 700), word('図1 充電回路', 100, 400))).toEqual([['図1 充電回路', '図2 点火回路']]);
    expect(names(word('Fig. 1 Front view', 100, 400), word('Fig. 2 Rear view', 100, 700))).toEqual([['Fig. 1 Front view', 'Fig. 2 Rear view']]);
  });

  it('…also where they go on from the page before', () => {
    expect(names(
      word('(b) ボールジョイントを使用', 100, 60), word('(c) スリークッション', 500, 60),
    )).toEqual([['(b) ボールジョイントを使用', '(c) スリークッション']]);
    expect(names(word('Fig. 12 Front view', 100, 400), word('Fig. 13 Rear view', 100, 700))).toEqual([['Fig. 12 Front view', 'Fig. 13 Rear view']]);
  });

  it('…told by their number alone where what they say goes on for lines, and with the second line if it is the last', () => {
    const second = word('Fig. 2 Rear view', 500, 400);
    expect(names(
      word('Fig. 1 The parts of the pump, as they are seen', 100, 400), word('from the front, and the pipes that go in and', 100, 409),
      word('out of it at either side.', 100, 418), second,
    )).toEqual([['Fig. 1', 'Fig. 2 Rear view']]);
    expect(names(
      word('Fig. 1 The parts of the pump', 100, 400), word('from the front', 100, 409), second,
    )).toEqual([['Fig. 1 The parts of the pump from the front', 'Fig. 2 Rear view']]);
    expect(names(word('Fig. 1 Front view', 100, 400), word('Fig. 2 Rear view', 100, 409))).toEqual([['Fig. 1 Front view', 'Fig. 2 Rear view']]);
  });

  it('…the series that goes over most of the page first', () => {
    expect(names(
      word('(1) 標準の場合', 120, 90), word('(2) 埋設の場合', 320, 90), word('(a) 屋内用', 100, 60), word('(b) 屋外用', 100, 560),
    )).toEqual([['(a) 屋内用', '(b) 屋外用'], ['(1) 標準の場合', '(2) 埋設の場合']]);
  });

  it('are none with one missing, or twice, in several sizes, or where they are the clauses of a note', () => {
    expect(names(word('(a) 屋内用', 100, 60), word('(c) 屋外用', 100, 560))).toEqual([]);
    expect(names(word('(a) 屋内用', 100, 60), word('(b) 屋外用', 100, 560), word('(b) 埋設用', 400, 560))).toEqual([]);
    expect(names(word('(a) 屋内用', 100, 60, 10), word('(b) 屋外用', 100, 560, 8))).toEqual([]);
    expect(names(word('(ア) 材質は、特記による。', 100, 600), word('(イ) 鋼製とする。', 100, 612))).toEqual([]);
    expect(names(word('(1) See the general notes', 100, 600), word('(2) Paint', 100, 612))).toEqual([]);
    // Only the figures 1 and 2 of the text, and nothing that they are the numbers of.
    expect(names(word('(1)', 100, 60), word('(2)', 100, 560))).toEqual([]);
  });
});

describe('endOf', () => {
  const end = (...words: ReturnType<typeof word>[]) => endOf(seriesOf(words)[0]!, words);
  const series = [word('(1) 経営成績', 100, 100), word('(2) 資金の状況', 100, 300)];

  it('is the heading under a series of titles that goes on from one over them all', () => {
    expect(end(word('1. 当期の業績', 98, 80), ...series, word('2. 配当の状況', 98, 500), word('3. 次期の予想', 98, 600))).toBe(496);
    expect(end(word('(a) 外形', 110, 100), word('(b) 断面', 110, 300), word('(2) 据付', 100, 500))).toBe(496);
  });

  it('…or a text that says something of one of the others: it is for all of them', () => {
    expect(end(...series, word('経営成績の数値は、監査を受けていない。', 100, 500))).toBe(496);
    expect(end(...series, word('経営成績:', 100, 500), word('前期比', 150, 500))).toBe(496);
    // A label in the last one, and what is said of that itself.
    expect(end(...series, word('経営成績', 100, 500), word('資金の状況: 概算', 100, 520))).toBe(Infinity);
  });

  it('…not one that begins in the last of them, nor what stands elsewhere or is a number only', () => {
    expect(end(...series, word('1. 準備', 100, 400), word('2. 施工', 100, 500))).toBe(Infinity);
    expect(end(...series, word('(イ) 単位は、百万円とする。', 100, 500), word('(ロ) 端数は、切り捨てる。', 100, 512))).toBe(Infinity);
    expect(end(...series, word('2. 配当の状況', 700, 500), word('2.5', 100, 500), word('2.', 100, 520), word('2. 配当の状況', 100, 540, 5))).toBe(Infinity);
    expect(end(word('2. 配当の状況', 98, 200), ...series)).toBe(Infinity);
  });
});
