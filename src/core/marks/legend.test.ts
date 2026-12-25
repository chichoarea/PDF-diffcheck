import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { legendOf, type MarkSheet } from './legend';
import { circle, crossed, diamond, line, markTable, plainLegend, sheetOf, square, triangle, upended, words } from './testMarks';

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
    const apart = sheetOf({ lines: legend.lines.map((one) => ({ ...one, pts: one.pts.map((v, n) => (n % 2 === 1 && v > 107 ? v + 10 : v)) })) }, { texts: [words('WALL MOUNTED', 72, 100), words('SOCKET OUTLET', 72, 107), words('DOWNLIGHT', 72, 124)] });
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
});
