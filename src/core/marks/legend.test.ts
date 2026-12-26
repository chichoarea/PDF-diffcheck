import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { legendOf, type MarkSheet } from './legend';
import { circle, crossed, diamond, filled, holding, hook, line, loose, markTable, plainLegend, sheetOf, square, triangle, upended, words } from './testMarks';

const read = (sheet: MarkSheet) => legendOf(sheet, DEFAULT_PARAMS.marks).map((mark) => mark.words);

describe('legendOf', () => {
  it('reads what the marks in a ruled table are, every cell of their row', () => {
    const table = markTable(40, 100, [
      { mark: diamond, cells: ['引寄せ金物S', '6.2kN以上'] },
      { mark: crossed, cells: ['柱脚金物', '15.0kN以上'] },
    ]);
    expect(read(table)).toEqual([['引寄せ金物S', '6.2kN以上'], ['柱脚金物', '15.0kN以上']]);
  });

  it('reads the row on both sides of a mark that stands in the middle of it', () => {
    const table = sheetOf(
      { lines: [0, 1, 2].map((n) => line(40, 100 + 14 * n, 200, 100 + 14 * n)) },
      { lines: [40, 60, 90, 200].map((x) => line(x, 100, x, 128)) },
      { lines: [...diamond(75, 107, 3), ...crossed(75, 121, 3)] },
      { texts: [words('接合2', 42, 107), words('引寄せ金物', 92, 107), words('接合4', 42, 121), words('柱脚金物', 92, 121)] },
    );
    expect(read(table)).toEqual([['接合2', '引寄せ金物'], ['接合4', '柱脚金物']]);
  });

  it('puts the lines of one cell together', () => {
    const table = markTable(40, 100, [
      { mark: diamond, cells: ['金物A', ''] },
      { mark: crossed, cells: ['金物B', ''] },
    ]);
    const texts = [...table.texts.filter(({ text }) => text !== '' && text !== '金物A'), words('引寄せ', 58, 104, 4), words('金物A', 58, 110, 4)];
    expect(read({ ...table, texts })).toEqual([['引寄せ金物A'], ['金物B']]);
  });

  it('reads two cells where a rule parts them, one above the other', () => {
    const table = markTable(40, 100, [{ mark: diamond, cells: ['', '接合2'] }, { mark: crossed, cells: ['', '接合4'] }]);
    const halves = (y: number, name: string) => ({ lines: [line(56, y + 7, 146, y + 7)], texts: [words('6.2kN以上の金物', 58, y + 3.5, 4), words(name, 58, y + 10.5, 4)] });
    const sheet = sheetOf({ ...table, texts: table.texts.filter(({ text }) => text !== '') }, halves(100, '引寄せ金物'), halves(114, '柱脚金物'));
    expect(read(sheet)).toEqual([['6.2kN以上の金物', '引寄せ金物', '接合2'], ['6.2kN以上の金物', '柱脚金物', '接合4']]);
  });

  it('gives each mark of a row its own words, and none to a mark it could not make out', () => {
    const table = markTable(40, 100, [
      { mark: diamond, cells: ['Holzmast', '', 'Zaun', '', 'Zugang'] },
      { mark: crossed, cells: ['Laterne', '', 'Schieber Gas', '', 'Abwasser'] },
    ], [16, 60, 24, 60, 16, 60]);
    const sheet = sheetOf(
      { ...table, texts: table.texts.filter(({ text }) => text !== '') },
      // A fence is a line with ticks as long as its cell, and the other a patch of colour.
      { lines: [line(118, 107, 138, 107), line(122, 104, 125, 107), line(118, 121, 138, 121)] },
      { lines: [...triangle(208, 107, 3), ...upended(208, 121, 3)] },
    );
    expect(read(sheet)).toEqual([['Holzmast'], ['Zugang'], ['Laterne'], ['Abwasser']]);
  });

  it('takes no bracket for a mark', () => {
    const bracket = (x: number, y: number, high: number) => [line(x, y, x + 6, y), line(x, y, x, y + high), line(x, y + high, x + 6, y + high)];
    expect(read({ lines: [...bracket(40, 100, 10), ...bracket(40, 120, 16)], texts: [words('XUSBXTI', 50, 105), words('VDDQ_AUD', 50, 128)], fills: [] })).toEqual([]);
  });

  it('takes no dash of an arc for a mark, though it is drawn in several pieces', () => {
    const dash = (x: number, y: number) => [0, 1, 2, 3].map((n) => line(x + 2 * n, y - 2 * n - 0.1 * n * n, x + 2 * n + 2, y - 2 * n - 2 - 0.1 * (n + 1) ** 2));
    expect(read({ lines: [...dash(40, 104), ...triangle(44, 118, 4)], texts: [words('AREA', 54, 100), words('BAÑO', 54, 118)], fills: [] })).toEqual([]);
  });

  it('leaves out a row that is struck out', () => {
    const table = markTable(40, 100, [
      { mark: diamond, cells: ['金物A', '接合2'] },
      { mark: triangle, cells: ['ミドルコーナー合板タイプ', '接合3'] },
      { mark: crossed, cells: ['金物B', '接合4'] },
    ]);
    expect(read(sheetOf(table, { lines: [line(56, 114, 216, 128)] }))).toEqual([['金物A', '接合2'], ['金物B', '接合4']]);
  });

  it('reads a legend with no rules, a mark and the words beside it', () => {
    const legend = plainLegend(60, 100, [
      { mark: triangle, text: 'コンセント' },
      { mark: upended, text: 'スイッチ' },
      { mark: circle, text: 'ダウンライト' },
    ]);
    expect(read(legend)).toEqual([['コンセント'], ['スイッチ'], ['ダウンライト']]);
  });

  it('goes on with the words where they take another line', () => {
    const legend = plainLegend(60, 100, [
      { mark: triangle, text: 'WALL MOUNTED' },
      { mark: circle, text: 'DOWNLIGHT' },
    ]);
    const apart = sheetOf({ lines: legend.lines.map((one) => ({ ...one, pts: one.pts.map((v, n) => (n % 2 === 1 && v > 107 ? v + 10 : v)) })) }, { texts: [words('LEGEND', 60, 84), words('WALL MOUNTED', 72, 100), words('SOCKET OUTLET', 72, 107), words('DOWNLIGHT', 72, 124)] });
    expect(read(apart)).toEqual([['WALL MOUNTED SOCKET OUTLET'], ['DOWNLIGHT']]);
  });

  it('takes no mark for one that has words beside it by chance', () => {
    // One alone is no legend: the north arrow, the logo of the firm.
    expect(read(plainLegend(60, 100, [{ mark: triangle, text: '株式会社サンプル設計' }]))).toEqual([]);
    // Boxes to tick are all one mark.
    expect(read(plainLegend(60, 100, [{ mark: square, text: '確認済み' }, { mark: square, text: '検討中' }, { mark: square, text: '不要' }]))).toEqual([]);
    // One below the other, but far apart on the sheet.
    expect(read(sheetOf(plainLegend(60, 100, [{ mark: triangle, text: 'コンセント' }]), plainLegend(60, 500, [{ mark: circle, text: '照明' }])))).toEqual([]);
    // In the drawing something goes through them.
    const drawn = plainLegend(60, 100, [{ mark: triangle, text: 'コンセント' }, { mark: circle, text: '照明' }]);
    expect(read(sheetOf(drawn, { lines: [line(60, 20, 60, 300)] }))).toEqual([]);
    // Numbers say nothing of what it is.
    expect(read(plainLegend(60, 100, [{ mark: triangle, text: '100' }, { mark: circle, text: '200' }]))).toEqual([]);
  });

  it('does not tell what stands twice with different words', () => {
    const two = sheetOf(
      plainLegend(60, 100, [{ mark: triangle, text: 'コンセント' }, { mark: circle, text: '照明' }, { mark: crossed, text: '柱' }]),
      plainLegend(400, 100, [{ mark: triangle, text: '勾配' }, { mark: upended, text: '水上' }]),
    );
    expect(read(two)).toEqual([['照明'], ['水上'], ['柱']]);
  });

  it('tells two of one shape apart by their colour, by what fills them and by the letters in them', () => {
    const rows = [
      { mark: (x: number, y: number, r: number) => circle(x, y, r, { color: '#ff0000' }), text: '新設コンセント' },
      { mark: circle, text: '既設コンセント' },
    ];
    expect(legendOf(plainLegend(60, 100, rows), DEFAULT_PARAMS.marks)).toHaveLength(2);
    const plain = plainLegend(60, 100, [{ mark: circle, text: '換気扇' }, { mark: circle, text: '照明' }]);
    expect(legendOf(plain, DEFAULT_PARAMS.marks)).toHaveLength(0);
    const filled = { ...plain, fills: [{ box: { x: 56, y: 96, width: 8, height: 8 }, color: '#000000' }] };
    expect(legendOf(filled, DEFAULT_PARAMS.marks)).toHaveLength(2);
    const lettered = { ...plain, texts: [...plain.texts, words('E', 58.5, 100, 5), words('S', 58.5, 114, 5)] };
    expect(legendOf(lettered, DEFAULT_PARAMS.marks).map(({ letters, words: said }) => [letters, ...said])).toEqual([['E', '換気扇'], ['S', '照明']]);
  });

  it('reads a mark whose lines do not touch one another as one', () => {
    const rows = [{ mark: loose, text: '電話用端子' }, { mark: circle, text: '照明' }];
    const marks = legendOf(plainLegend(60, 100, rows), DEFAULT_PARAMS.marks);
    expect(marks.map((mark) => [mark.lines.length, ...mark.words])).toEqual([[6, '電話用端子'], [4, '照明']]);
    const table = markTable(40, 100, [{ mark: loose, cells: ['電話用端子', 'RJ11'] }, { mark: circle, cells: ['照明', '6A'] }]);
    expect(read(table)).toEqual([['電話用端子', 'RJ11'], ['照明', '6A']]);
  });

  it('does not take what stands in a mark for the mark', () => {
    // The triangle keeps clear of the box all round it: alone it would be another mark.
    const marks = legendOf(plainLegend(60, 100, [{ mark: (x, y, r) => holding(x, y, 1.6 * r), text: '検出器' }, { mark: circle, text: '照明' }]), DEFAULT_PARAMS.marks);
    expect(marks.map((mark) => [mark.lines.length, ...mark.words])).toEqual([[7, '検出器'], [4, '照明']]);
  });

  it('keeps marks apart that one box is drawn round, each on a line of its own', () => {
    const legend = plainLegend(60, 100, [{ mark: triangle, text: '点検口' }, { mark: circle, text: '照明' }]);
    const box = [line(52, 92, 68, 92), line(68, 92, 68, 122), line(52, 122, 68, 122), line(52, 92, 52, 122)];
    expect(read(sheetOf(legend, { lines: box }))).toEqual([['点検口'], ['照明']]);
  });

  it('reads a mark that is only filled, by its outline', () => {
    const solid = (x: number, y: number, shape: typeof circle) => ({ fills: [filled(shape(x, y, 4))] });
    const legend = sheetOf(plainLegend(60, 100, [{ mark: circle, text: '屋内灯' }]), solid(60, 114, circle), solid(60, 128, upended), { texts: [words('庭園灯', 72, 114), words('スピーカ', 72, 128)] });
    const marks = legendOf(legend, DEFAULT_PARAMS.marks);
    expect(marks.map(({ solid: isSolid, words: said }) => [isSolid ?? false, ...said])).toEqual([[false, '屋内灯'], [true, '庭園灯'], [true, 'スピーカ']]);
  });

  it('takes nothing that is written in another mark for the words of one', () => {
    // Two units side by side in the drawing, each with its name in it, and two more below.
    const unit = (x: number, y: number, name: string) => ({ lines: circle(x, y, 9), texts: [words(name, x - 7, y, 5)] });
    const sheet = sheetOf(unit(100, 100, 'AC-1'), unit(140, 100, 'AC-2'), unit(100, 130, 'FE-1'), unit(140, 130, 'FE-2'));
    expect(read(sheet)).toEqual([]);
  });

  it('takes the letters right beside a mark for part of it where what it is comes after them', () => {
    const socket = (x: number, y: number, r: number) => [...circle(x, y, r), line(x - r, y, x + r, y)];
    const legend = plainLegend(60, 100, [{ mark: socket, text: '' }, { mark: triangle, text: '' }]);
    const said = (...texts: ReturnType<typeof words>[]) => legendOf({ ...legend, texts: [words('凡例', 60, 84), ...texts] }, DEFAULT_PARAMS.marks).map((mark) => [mark.beside, ...mark.words]);
    expect(said(words('WP', 65, 100, 5), words('壁付コンセント(防雨形)', 90, 100), words('点検口', 90, 114))).toEqual([['WP', '壁付コンセント(防雨形)'], ['', '点検口']]);
    // Nothing after them: they are its name.
    expect(said(words('HD', 72, 100), words('SD', 72, 114))).toEqual([['', 'HD'], ['', 'SD']]);
  });

  it('knows a column of marks by the other rows, where one row has something else in it', () => {
    const table = markTable(100, 100, [
      { mark: diamond, cells: ['電灯分電盤', '既設', '', '電線A'] },
      { mark: crossed, cells: ['動力分電盤', '既設', '', '電線B'] },
      { mark: triangle, cells: ['リモコンスイッチ', '既設', '【注記】', '特記なき配線は対象外とする。'] },
    ], [16, 90, 40, 40, 90]);
    const wires = { lines: [0, 1].flatMap((n) => [line(250, 107 + 14 * n, 280, 107 + 14 * n), line(262, 109 + 14 * n, 266, 105 + 14 * n)]) };
    expect(read(sheetOf(table, wires))).toEqual([['電灯分電盤', '既設'], ['動力分電盤', '既設'], ['リモコンスイッチ', '既設']]);
  });

  it('gives the words between two columns of marks to both, as where it is and where it is new', () => {
    const table = markTable(100, 100, [{ mark: diamond, cells: ['HYDRANT', '', '', 'REDUCER'] }, { mark: crossed, cells: ['VALVE', '', '', 'COUPLING'] }, { mark: square, cells: ['MANHOLE', '', '', 'TREE'] }], [16, 90, 16, 16, 90]);
    const more = [holding, triangle, upended].flatMap((mark, n) => [{ lines: mark(214, 107 + 14 * n, 3) }, { lines: [circle, loose, hook][n]!(230, 107 + 14 * n, 4) }]);
    const said = Object.fromEntries(legendOf(sheetOf(table, ...more), DEFAULT_PARAMS.marks).map(({ box, words: own }) => [`${Math.round(box.x + box.width / 2)},${Math.round(box.y + box.height / 2)}`, own.join('/')]));
    expect(said).toEqual({ '108,107': 'HYDRANT', '108,121': 'VALVE', '108,135': 'MANHOLE', '214,107': 'HYDRANT', '214,121': 'VALVE', '214,135': 'MANHOLE', '230,107': 'REDUCER', '230,121': 'COUPLING', '230,135': 'TREE' });
  });

  it('reads the marks of a frame that has several rows in it and no rules between them', () => {
    const rows = plainLegend(70, 120, [{ mark: diamond, text: 'DUPLEX RECEPTACLE' }, { mark: crossed, text: 'PANELBOARD' }, { mark: triangle, text: 'JUNCTION BOX' }]);
    const frame = { lines: [...[90, 104, 160].map((y) => line(50, y, 300, y)), line(50, 90, 50, 160), line(300, 90, 300, 160)] };
    const parted = { lines: [line(79, 104, 79, 160)] };
    const said = [['DUPLEX RECEPTACLE'], ['PANELBOARD'], ['JUNCTION BOX']];
    const title = { texts: [words('POWER SYMBOLS LEGEND', 60, 97)] };
    expect(read(sheetOf(rows, frame, title))).toEqual(said);
    expect(read(sheetOf(rows, frame, parted, title))).toEqual(said);
  });

  it('does not take the letter of the next mark in the row for words, nor what comes after that', () => {
    const rows = [
      { mark: diamond, cells: ['差動式感知器', '28', '', '金屬滅火器'] },
      { mark: crossed, cells: ['偵煙式感知器', '2', '', '緊急照明燈'] },
    ];
    const table = markTable(100, 100, rows, [16, 90, 30, 16, 90]);
    // It touches the rule of its cell, so it is no mark that stands by itself.
    const lettered = { lines: circle(244, 107, 7), texts: [words('D', 242.4, 107)] };
    expect(read(sheetOf(table, lettered))[0]).toEqual(['差動式感知器']);
  });

  it('reads once what is written twice at one place', () => {
    const legend = plainLegend(60, 100, [{ mark: diamond, text: '双极开关' }, { mark: crossed, text: '配电箱' }]);
    const twice = { texts: legend.texts.map((text) => ({ ...text, bbox: { ...text.bbox, x: text.bbox.x + 0.3 } })) };
    expect(read(sheetOf(legend, twice))).toEqual([['双极开关'], ['配电箱']]);
  });

  it('puts the words of the row above where one says that they are the same', () => {
    const table = markTable(100, 100, [
      { mark: diamond, cells: ['埋込コンセント', '2P15A×1'] },
      { mark: crossed, cells: ['〃', '2P15A×2'] },
      { mark: triangle, cells: ['〃', '〃'] },
      { mark: square, cells: ['プルボックス', '〃'] },
    ]);
    // Of the third all would be as of the second: that says nothing of what is other in it.
    expect(read(table)).toEqual([['埋込コンセント', '2P15A×1'], ['埋込コンセント', '2P15A×2'], ['プルボックス', '2P15A×2']]);
  });

  it('reads a mark that is a character, and no sign before the items of a list', () => {
    const at = (signs: readonly [string, string][]) => ({ lines: [], fills: [], texts: signs.flatMap(([sign, text], n) => [words(sign, 60, 100 + 14 * n), words(text, 76, 100 + 14 * n)]) });
    expect(legendOf(at([['◎', '床コンセント'], ['●', 'スイッチ'], ['△', '換気扇']]), DEFAULT_PARAMS.marks).map(({ letters, glyph, words: own }) => [letters, glyph, ...own])).toEqual([['◎', true, '床コンセント'], ['●', true, 'スイッチ'], ['△', true, '換気扇']]);
    expect(read(at([['●', '既存を撤去する。'], ['●', '新設とする。'], ['■', '適用'], ['□', '適用しない'], ['■', '電気工事'], ['□', '機械工事']]))).toEqual([]);
    expect(read(at([['※', '特記による。'], ['＋', '加算'], ['Ａ', '分電盤']]))).toEqual([]);
    const table = markTable(100, 100, [{ mark: diamond, cells: ['分電盤', '既設'] }, { mark: () => [], cells: ['床コンセント', '15A'] }]);
    expect(read(sheetOf(table, { texts: [words('◎', 105, 121)] }))).toEqual([['分電盤', '既設'], ['床コンセント', '15A']]);
  });

  it('takes no two boxes of a diagram for a legend, but on a sheet that says it has one', () => {
    const boxes = sheetOf({ lines: [...holding(60, 100, 5), ...loose(60, 130, 5)], texts: [words('SEE NOTE', 72, 100), words('PANEL FEED', 72, 130)] });
    expect(read(boxes)).toEqual([]);
    expect(read(sheetOf(boxes, { texts: [words('SYMBOLS', 60, 80)] }))).toEqual([['SEE NOTE'], ['PANEL FEED']]);
    expect(read(sheetOf(boxes, { lines: crossed(60, 160, 5), texts: [words('JUNCTION BOX', 72, 160)] }))).toHaveLength(3);
  });

  it('leaves out how many there are, unless that is all that tells two apart', () => {
    const rows = (...cells: string[][]) => read(markTable(60, 100, cells.map((of, n) => ({ mark: [diamond, crossed, triangle][n]!, cells: of })), [16, 90, 30]));
    expect(rows(['差動式感知器', '28'], ['偵煙式感知器', '2 只'], ['EXIT SIGN', '7 EA'])).toEqual([['差動式感知器'], ['偵煙式感知器'], ['EXIT SIGN']]);
    expect(rows(['引寄せ金物', '15'], ['引寄せ金物', '25'], ['柱脚金物', '10'])).toEqual([['引寄せ金物', '15'], ['引寄せ金物', '25'], ['柱脚金物', '10']]);
  });

  it('takes no boxes of a diagram that have words in them for a table', () => {
    const boxed = (x: number, y: number) => [line(x - 8, y - 8, x + 60, y - 8), line(x - 8, y + 8, x + 60, y + 8), line(x - 8, y - 8, x - 8, y + 8), line(x + 60, y - 8, x + 60, y + 8)];
    const diagram = sheetOf({ lines: [...boxed(60, 100), ...holding(60, 100, 4), ...boxed(60, 150), ...loose(60, 150, 4)], texts: [words('ASSD', 72, 100), words('PANEL', 72, 150)] });
    expect(read(diagram)).toEqual([]);
    expect(read(sheetOf(diagram, { texts: [words('LEGEND', 60, 80)] }))).toEqual([['ASSD'], ['PANEL']]);
  });

  it('takes no room with its name under what is in it for a row', () => {
    const room = (y: number) => [line(40, y - 20, 140, y - 20), line(40, y + 30, 140, y + 30), line(40, y - 20, 40, y + 30), line(140, y - 20, 140, y + 30)];
    const rooms = sheetOf({ lines: [...room(100), ...room(150), ...room(200), ...circle(90, 100, 6), ...square(90, 150, 6), ...triangle(90, 200, 6)], texts: [words('SECURITY', 72, 114), words('OFFICE', 76, 164), words('TOILET', 76, 214)] });
    expect(read(rooms)).toEqual([]);
  });

  it('leaves out what is only said to be as the one above', () => {
    expect(read(plainLegend(60, 100, [{ mark: circle, text: '照明' }, { mark: triangle, text: '同上（壁付き）' }, { mark: crossed, text: '柱' }]))).toEqual([['照明'], ['柱']]);
  });

  it('does not go on with the words of a mark it could not make out', () => {
    const legend = plainLegend(60, 100, [{ mark: circle, text: '照明' }, { mark: triangle, text: '点検口' }]);
    // A sign of two lines, too few for a mark, with its own words close below.
    const sign = { lines: [line(56, 122, 64, 122), line(57, 125, 63, 125)], texts: [words('接地端子', 72, 123)] };
    expect(read(sheetOf(legend, sign))).toEqual([['照明'], ['点検口']]);
    expect(read(sheetOf(legend, { texts: sign.texts }))).toEqual([['照明'], ['点検口接地端子']]);
  });
});
