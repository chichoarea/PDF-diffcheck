import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { findTables, type TextRun } from './grid';
import { namesOf, shortest, shortestEnd } from './names';

/** A cell of a table to draw: at row r, column c, over `rows` × `columns` places; its text `indent` points in. */
interface Drawn {
  r: number;
  c: number;
  rows?: number;
  columns?: number;
  text: string;
  indent?: number;
}

const line = (x0: number, y0: number, x1: number, y1: number): VisibleStroke => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width: 0.5,
  color: '#000000',
});

/** A table drawn cell by cell, 100 points a column and 20 a row, from (50, 100). */
function drawn(cells: Drawn[]) {
  const strokes: VisibleStroke[] = [];
  const runs: TextRun[] = [];
  for (const cell of cells) {
    const [x0, y0] = [50 + 100 * cell.c, 100 + 20 * cell.r];
    const [x1, y1] = [x0 + 100 * (cell.columns ?? 1), y0 + 20 * (cell.rows ?? 1)];
    strokes.push(line(x0, y0, x1, y0), line(x1, y0, x1, y1), line(x0, y1, x1, y1), line(x0, y0, x0, y1));
    if (cell.text === '') continue;
    const width = [...cell.text].reduce((w, ch) => w + (/[　-鿿]/u.test(ch) ? 10 : 5), 0);
    runs.push({ text: cell.text, bbox: { x: x0 + 5 + (cell.indent ?? 0), y: y0 + 5, width, height: 10 }, angle: 0, size: 10 });
  }
  const [table] = findTables(strokes, runs, 0, { width: 842, height: 595 }, DEFAULT_PARAMS.tables);
  return namesOf(table!);
}

/** A row of single cells from column 0. */
const row = (r: number, ...texts: string[]): Drawn[] => texts.map((text, c) => ({ r, c, text }));

describe('namesOf', () => {
  it('names a column by the cells of the header above it, from the top', () => {
    const names = drawn([
      { r: 0, c: 0, rows: 2, text: 'Item' },
      { r: 0, c: 1, columns: 2, text: 'Price' },
      { r: 1, c: 1, text: 'Old' },
      { r: 1, c: 2, text: 'New' },
      ...row(2, 'Apples', '10', '12'),
      ...row(3, 'Pears', '5', '7'),
    ]);
    expect(names.columns).toEqual([['Item'], ['Price', 'Old'], ['Price', 'New']]);
    expect(names.rows).toEqual([[], [], ['Apples'], ['Pears']]);
    expect(names.numbers).toEqual([null, null, null, null]);
  });

  it('names a row by its first cell, and by the cells over several rows it is in', () => {
    const names = drawn([
      { r: 0, c: 0, columns: 3, text: 'ブロック' },
      { r: 0, c: 3, text: '単位' },
      { r: 0, c: 4, text: 'A型' },
      { r: 1, c: 0, rows: 2, text: '一辺 1.5m' },
      { r: 1, c: 1, rows: 2, text: '平型' },
      { r: 1, c: 2, text: 'コンクリート' },
      { r: 1, c: 3, text: 'm3' },
      { r: 1, c: 4, text: '0.43' },
      { r: 2, c: 2, text: '型枠' },
      { r: 2, c: 3, text: 'm2' },
      { r: 2, c: 4, text: '2.8' },
      { r: 3, c: 0, columns: 2, text: '合計' },
      { r: 3, c: 2, text: '' },
      { r: 3, c: 3, text: '' },
      { r: 3, c: 4, text: '3.2' },
    ]);
    expect(names.rows.slice(1)).toEqual([['一辺 1.5m', '平型', 'コンクリート'], ['一辺 1.5m', '平型', '型枠'], ['合計']]);
    expect(names.columns).toEqual([['ブロック'], ['ブロック'], ['ブロック'], ['単位'], ['A型']]);
  });

  it('names a row whose name another row has too by the less indented row above it', () => {
    const names = drawn([
      ...row(0, '事業', '2013年度', '2014年度'),
      ...row(1, '二輪事業計', '449', '514'),
      { r: 2, c: 0, text: '日本', indent: 10 },
      ...row(2, '', '19', '17').slice(1),
      { r: 3, c: 0, text: '北米', indent: 10 },
      ...row(3, '', '46', '49').slice(1),
      ...row(4, '四輪事業計', '2,378', '2,524'),
      { r: 5, c: 0, text: '日本', indent: 10 },
      ...row(5, '', '571', '454').slice(1),
      ...row(6, '合計', '3,097', '3,353'),
    ]);
    expect(names.rows.slice(1)).toEqual([
      ['二輪事業計'],
      ['二輪事業計', '日本'],
      ['北米'],
      ['四輪事業計'],
      ['四輪事業計', '日本'],
      ['合計'],
    ]);
  });

  it('names the rows of a part by its heading, and a total ruled off below the parts by its own name', () => {
    // A balance sheet: 資産 down the left; two parts, each a heading over rows
    // set further in, the rule over each total across the figures only; the
    // total of both ruled off across the names too.
    const xs = [30, 50, 150, 250, 350];
    const strokes = [
      ...[100, 120, 250].map((y) => line(30, y, 350, y)),
      ...[165, 210].map((y) => line(150, y, 350, y)),
      line(50, 230, 350, 230),
      ...xs.map((x) => line(x, 100, x, 250)),
    ];
    const at = (text: string, x: number, top: number): TextRun => ({
      text,
      bbox: { x, y: top, width: [...text].length * 10, height: 10 },
      angle: 0,
      size: 10,
    });
    const runs = [
      at('区分', 55, 105),
      at('前期', 155, 105),
      at('当期', 255, 105),
      at('資', 35, 150),
      at('産', 35, 190),
      ...(
        [
          ['【事業会社】', 123],
          ['現金', 138, '10', '11'],
          ['その他', 153, '20', '21'],
          ['資産合計', 168, '30', '32'],
          ['【金融子会社】', 183],
          ['現金', 198, '5', '6'],
          ['資産合計', 213, '5', '6'],
          ['資産合計', 233, '35', '38'],
        ] as const
      ).flatMap(([name, top, ...figures]) => [
        at(name, name.startsWith('【') ? 55 : 70, top),
        ...figures.map((figure, n) => at(figure, 155 + 100 * n, top)),
      ]),
    ];
    const [table] = findTables(strokes, runs, 0, { width: 842, height: 595 }, DEFAULT_PARAMS.tables);
    expect(namesOf(table!).rows.slice(1)).toEqual([
      ['資産', '【事業会社】'],
      ['資産', '【事業会社】', '現金'],
      ['資産', 'その他'],
      ['資産', '【事業会社】', '資産合計'],
      ['資産', '【金融子会社】'],
      ['資産', '【金融子会社】', '現金'],
      ['資産', '【金融子会社】', '資産合計'],
      ['資産', '資産合計'],
    ]);
    // As few of them as tell each row from the others, its own first: what a line of the list writes.
    expect(namesOf(table!).rowShort.slice(1)).toEqual([
      ['【事業会社】'],
      ['【事業会社】', '現金'],
      ['その他'],
      ['【事業会社】', '資産合計'],
      ['【金融子会社】'],
      ['【金融子会社】', '現金'],
      ['【金融子会社】', '資産合計'],
      ['資産', '資産合計'],
    ]);
  });

  it('names a row of a figure that belongs to the row above (its share) by that row too', () => {
    const names = drawn([
      ...row(0, '', '2013年度', '2014年度'),
      ...row(1, '営業利益', '1,652', '1,119'),
      ...row(2, '<利益率>', '<5.3%>', '<3.3%>'),
      ...row(3, '税引前利益', '1,747', '1,168'),
      ...row(4, '<利益率>', '<5.6%>', '<3.5%>'),
    ]);
    expect(names.rows.slice(1)).toEqual([['営業利益'], ['営業利益', '<利益率>'], ['税引前利益'], ['税引前利益', '<利益率>']]);
  });

  it('names a row set in under a heading over the columns of names by that heading too', () => {
    // The factors of a change: their heading over all the columns of names,
    // each factor a column in, the first left empty; a factor in two parts.
    const names = drawn([
      { r: 0, c: 0, columns: 3, text: '(単位:億円)' },
      { r: 0, c: 3, text: '2014年度' },
      { r: 1, c: 0, columns: 3, text: '営業利益' },
      { r: 1, c: 3, text: '671' },
      { r: 2, c: 0, columns: 3, text: '営業利益増減要因' },
      { r: 2, c: 3, text: '△981' },
      { r: 3, c: 0, text: '' },
      { r: 3, c: 1, columns: 2, text: '販売費及び一般管理費' },
      { r: 3, c: 3, text: '△944' },
      { r: 4, c: 0, text: '' },
      { r: 4, c: 1, columns: 2, text: '為替影響' },
      { r: 4, c: 3, text: '359' },
      { r: 5, c: 0, text: '' },
      { r: 5, c: 1, text: '' },
      { r: 5, c: 2, text: '売上レート差' },
      { r: 5, c: 3, text: '(68)' },
    ]);
    expect(names.rows.slice(1)).toEqual([
      ['営業利益'],
      ['営業利益増減要因'],
      ['営業利益増減要因', '販売費及び一般管理費'],
      ['営業利益増減要因', '為替影響'],
      ['営業利益増減要因', '為替影響', '売上レート差'],
    ]);
    // The list writes as few as tell the rows apart; the rest is in the bar.
    expect(names.rowShort.slice(1)).toEqual([['営業利益'], ['営業利益増減要因'], ['販売費及び一般管理費'], ['為替影響'], ['売上レート差']]);
  });

  it('names a row of a part of the row above (「(うち二輪車)」) by that row, and passes it over for a heading', () => {
    const names = drawn([
      { r: 0, c: 0, columns: 2, text: '事業' },
      { r: 0, c: 2, text: '台数' },
      { r: 1, c: 0, columns: 2, text: '二輪事業計' },
      { r: 1, c: 2, text: '536' },
      { r: 2, c: 0, columns: 2, text: '(うち二輪車)' },
      { r: 2, c: 2, text: '(530)' },
      { r: 3, c: 0, text: '' },
      { r: 3, c: 1, text: '国内' },
      { r: 3, c: 2, text: '226' },
      { r: 4, c: 0, text: '' },
      { r: 4, c: 1, text: '(うち二輪車)' },
      { r: 4, c: 2, text: '(226)' },
      { r: 5, c: 0, text: '' },
      { r: 5, c: 1, text: '輸出' },
      { r: 5, c: 2, text: '309' },
      { r: 6, c: 0, columns: 2, text: '四輪事業計' },
      { r: 6, c: 2, text: '1,096' },
      { r: 7, c: 0, text: '' },
      { r: 7, c: 1, text: '国内' },
      { r: 7, c: 2, text: '831' },
      { r: 8, c: 0, text: '' },
      { r: 8, c: 1, text: '(うち軽自動車)' },
      { r: 8, c: 2, text: '(429)' },
    ]);
    expect(names.rows.slice(1)).toEqual([
      ['二輪事業計'],
      ['二輪事業計', '(うち二輪車)'],
      ['二輪事業計', '国内'],
      ['二輪事業計', '国内', '(うち二輪車)'],
      ['二輪事業計', '輸出'],
      ['四輪事業計'],
      ['四輪事業計', '国内'],
      ['四輪事業計', '国内', '(うち軽自動車)'],
    ]);
  });

  it('looks for the row a repeated name belongs to in the column the name is in', () => {
    // Two columns of names: US GAAP and IFRS; a profit only IFRS has, and its share.
    const names = drawn([
      ...row(0, 'US GAAP', 'IFRS', '2014'),
      ...row(1, '営業利益', '営業利益', '6,516'),
      { r: 2, c: 0, text: '<利益率>', indent: 0 },
      { r: 2, c: 1, text: '<利益率>', indent: 0 },
      { r: 2, c: 2, text: '<5.2%>' },
      ...row(3, '', '持分法による投資利益', '').slice(1),
      { r: 3, c: 0, text: '' },
      { r: 4, c: 0, text: '' },
      { r: 4, c: 1, text: '<利益率>', indent: 0 },
      { r: 4, c: 2, text: '' },
    ]);
    expect(names.rows.slice(1)).toEqual([['営業利益'], ['営業利益', '<利益率>'], ['持分法による投資利益'], ['持分法による投資利益', '<利益率>']]);
  });

  it('does not take a figure beside a cell over several rows for a name', () => {
    const names = drawn([
      ...row(0, '事業', '2013年度', '2014年度'),
      { r: 1, c: 0, rows: 2, text: '国内' },
      ...row(1, '', '4,500', '4,600').slice(1),
      ...row(2, '', '4,000', '4,100').slice(1),
    ]);
    expect(names.rows.slice(1)).toEqual([['国内'], ['国内']]);
  });

  it('names the rows under a total by the column they are indented to, and the total by its own cell', () => {
    // 「二輪事業計」 over both columns of names; the countries in the second, and below the total no
    // rule across the first: the place it leaves empty is not part of the total's cell. The
    // countries are in the total's group, each of them.
    const strokes = [
      ...[100, 120, 180, 220].map((y) => line(50, y, 250, y)),
      ...[140, 160, 200].map((y) => line(60, y, 250, y)),
      line(50, 100, 50, 220),
      line(60, 140, 60, 180),
      line(60, 200, 60, 220),
      line(150, 100, 150, 220),
      line(250, 100, 250, 220),
    ];
    const at = (str: string, x: number, top: number): TextRun => ({
      text: str,
      bbox: { x, y: top, width: [...str].length * 10, height: 10 },
      angle: 0,
      size: 10,
    });
    const runs = [
      at('事業', 55, 105),
      at('2013年度', 155, 105),
      at('二輪事業計', 55, 125),
      at('4,500', 155, 125),
      at('日本', 65, 145),
      at('57', 155, 145),
      at('北米', 65, 165),
      at('83', 155, 165),
      at('四輪事業計', 55, 185),
      at('1,195', 155, 185),
      at('日本', 65, 205),
      at('282', 155, 205),
    ];
    const [table] = findTables(strokes, runs, 0, { width: 595, height: 842 }, DEFAULT_PARAMS.tables);
    expect(namesOf(table!).rows.slice(1)).toEqual([
      ['二輪事業計'],
      ['二輪事業計', '日本'],
      ['二輪事業計', '北米'],
      ['四輪事業計'],
      ['四輪事業計', '日本'],
    ]);
    expect(namesOf(table!).rowShort.slice(1)).toEqual([['二輪事業計'], ['二輪事業計', '日本'], ['北米'], ['四輪事業計'], ['四輪事業計', '日本']]);
  });

  it('takes a column that numbers the rows for their numbers, and their names from the column after it', () => {
    const names = drawn([
      ...row(0, '类型', '序号', '名称', '来源'),
      { r: 1, c: 0, rows: 2, text: '基础地理信息数据' },
      ...row(1, '', '1', '行政区划', '自然资源部门').slice(1),
      ...row(2, '', '2', '道路', '交通部门').slice(1),
      ...row(3, '规划区划数据', '3', '国土空间规划', '自然资源部门'),
    ]);
    expect(names.rows.slice(1)).toEqual([['基础地理信息数据', '行政区划'], ['基础地理信息数据', '道路'], ['规划区划数据', '国土空间规划']]);
    expect(names.numbers.slice(1)).toEqual(['1', '2', '3']);
    expect(names.numbering).toEqual([1]);
  });

  it('takes a numbering that skips a number for one all the same', () => {
    const names = drawn([...row(0, '序号', '名称'), ...['1', '2', '4', '5', '6'].flatMap((n, at) => row(at + 1, n, `名称${at + 1}`))]);
    expect(names.numbers.slice(1)).toEqual(['1', '2', '4', '5', '6']);
    expect(names.rows.slice(1)).toEqual([['名称1'], ['名称2'], ['名称3'], ['名称4'], ['名称5']]);
  });

  it('takes the names of the rows from the first column that has any', () => {
    const names = drawn([
      { r: 0, c: 0, columns: 2, text: '種別' },
      { r: 0, c: 2, text: '1:0.5' },
      ...row(1, '', '型枠', '10.0'),
      ...row(2, '', '鉄筋', '12.6'),
    ]);
    expect(names.rows.slice(1)).toEqual([['型枠'], ['鉄筋']]);
  });
});

describe('shortest', () => {
  it('keeps the last name of each, and before it where it parts from another with that last name', () => {
    expect(
      shortest([
        ['科目'],
        ['第4四半期', '米国基準', '2013年度', '実績'],
        ['第4四半期', '米国基準', '2014年度', '実績'],
        ['第4四半期', '米国基準', '増減'],
        ['通期', '米国基準', '2014年度', '実績'],
        ['通期', '米国基準', '増減'],
        [],
      ]),
    ).toEqual([['科目'], ['2013年度', '実績'], ['第4四半期', '2014年度', '実績'], ['第4四半期', '増減'], ['通期', '実績'], ['通期', '増減'], []]);
  });
});

describe('shortestEnd', () => {
  it('keeps as few of the last names of each as no other ends with, and all of those that are the same', () => {
    expect(
      shortestEnd([
        [],
        ['一辺 1.5m', '平型', 'コンクリート'],
        ['一辺 1.5m', '平型', '鉄筋'],
        ['一辺 1.5m', '凸型', 'コンクリート'],
        ['資産合計'],
        ['資産の部', '資産合計'],
        ['合計'],
        ['合計'],
      ]),
    ).toEqual([[], ['平型', 'コンクリート'], ['鉄筋'], ['凸型', 'コンクリート'], ['資産合計'], ['資産の部', '資産合計'], ['合計'], ['合計']]);
  });
});
