import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { findTables, type TextRun } from './grid';
import { columnOver, namesOf, ownNames, rowOver, shortest, shortestEnd } from './names';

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

  it('tells rows with the same name apart by what stands beside it, not by the row above that is over all of them', () => {
    const names = drawn([
      ...row(0, '构件', '标高范围', '强度等级'),
      ...row(1, '地下室外墙', '-9.600～-0.050', 'C40'),
      ...row(2, '剪力墙、框架柱', '-9.600～13.150', 'C50'),
      ...row(3, '剪力墙、框架柱', '13.150以上', 'C40'),
      ...row(4, '梁、板', '全部', 'C30'),
    ]);
    expect(names.rows.slice(1)).toEqual([['地下室外墙'], ['剪力墙、框架柱', '-9.600～13.150'], ['剪力墙、框架柱', '13.150以上'], ['梁、板']]);
    expect(names.rowShort.slice(1)).toEqual(names.rows.slice(1));
    // What the row is called is what it is found by in the other file.
    expect([1, 2, 3].map((n) => ownNames(names, n))).toEqual([['地下室外墙'], ['剪力墙、框架柱'], ['剪力墙、框架柱']]);
    expect(rowOver(names, 2, 1)).toMatchObject({ names: ['剪力墙、框架柱', '-9.600～13.150'], short: ['剪力墙、框架柱', '-9.600～13.150'] });
    expect(rowOver(names, 2, 2)).toMatchObject({ names: ['剪力墙、框架柱'], short: ['剪力墙、框架柱'] });
  });

  it('tells them apart by a size, as many as it takes, and says of a cell over some of them from which to which it goes', () => {
    const sizes = drawn([
      ...row(0, '管種', '呼び径', '外径', '質量'),
      ...row(1, '本管', '200', '216', '29.6'),
      ...row(2, '本管', '250', '267', '34.1'),
      { r: 3, c: 0, text: '本管' },
      { r: 3, c: 1, text: '300' },
      { r: 3, c: 2, text: '318' },
      { r: 3, c: 3, text: '38.7' },
      ...row(4, '取付管', '150', '165', '24.8'),
      ...row(5, '取付管', '200', '216', '29.6'),
    ]);
    expect(sizes.rows.slice(1)).toEqual([['本管', '200'], ['本管', '250'], ['本管', '300'], ['取付管', '150'], ['取付管', '200']]);
    expect(rowOver(sizes, 1, 2)).toMatchObject({ names: ['本管', '200 – 250'], short: ['本管', '200 – 250'] });
    const two = drawn([
      ...row(0, '短辺', '長さ', '間隔', '部材'),
      ...row(1, '240', '500', '1,000', 'L-65'),
      ...row(2, '240', '500', '1,500', 'L-75'),
      ...row(3, '240', '1000', '1,000', 'L-65'),
      ...row(4, '240', '1000', '1,500', 'L-75'),
      ...row(5, '500', '500', '1,000', 'L-75'),
    ]);
    expect(two.rows.slice(1)).toEqual([['240', '500', '1,000'], ['240', '500', '1,500'], ['240', '1000', '1,000'], ['240', '1000', '1,500'], ['500']]);
  });

  it('tells rows apart by the two columns the table is sorted by, each figure under what its column is called', () => {
    // Posts, storey by storey, by where they stand: along Y, and along X where that is the same.
    const post = (r: number, x: string, y: string, n: string): Drawn[] => [{ r, c: 1, text: '' }, { r, c: 2, text: x }, { r, c: 3, text: y }, { r, c: 4, text: n }];
    const posts = (rows: [x: string, y: string, n: string][][], [storey, along, across] = ['階', 'X', 'Y']) => {
      const cells: Drawn[] = [
        { r: 0, c: 0, rows: 2, text: storey },
        { r: 0, c: 1, rows: 2, text: '通し柱' },
        { r: 0, c: 2, columns: 2, text: '柱位置' },
        { r: 0, c: 4, rows: 2, text: 'N' },
        { r: 1, c: 2, text: along },
        { r: 1, c: 3, text: across },
      ];
      let r = 2;
      rows.forEach((group, n) => {
        cells.push({ r, c: 0, rows: group.length, text: String(rows.length - n) });
        for (const one of group) cells.push(...post(r++, ...one));
      });
      return drawn(cells);
    };
    const both: [string, string, string][][] = [
      [['1.5', '0', '1.60'], ['2.5', '0', '-0.40'], ['5.5', '0', '1.60'], ['1.5', '3.5', '0.40'], ['5.5', '3.5', '2.00']],
      [['0', '0', '1.60'], ['2.8', '0', '1.60'], ['0', '4', '3.10'], ['2.8', '4', '-0.60']],
    ];
    const names = posts(both);
    const all = [
      ['階2', 'X1.5', 'Y0'],
      ['階2', 'X2.5', 'Y0'],
      ['階2', 'X5.5', 'Y0'],
      ['階2', 'X1.5', 'Y3.5'],
      ['階2', 'X5.5', 'Y3.5'],
      ['階1', 'X0', 'Y0'],
      ['階1', 'X2.8', 'Y0'],
      ['階1', 'X0', 'Y4'],
      ['階1', 'X2.8', 'Y4'],
    ];
    expect(names.rows.slice(2)).toEqual(all);
    expect(names.rowShort.slice(2)).toEqual(all);
    expect(names.numbers.every((number) => number === null)).toBe(true);
    // By that it is found in the other file.
    expect(ownNames(names, 3)).toEqual(['階2', 'X2.5', 'Y0']);
    expect(rowOver(names, 2, 5)).toMatchObject({ names: ['階2'], short: ['階2'] });
    // Closed up where people write it so; after a longer word, and with a sign, a figure stands by itself.
    expect(posts(both, ['Floor', 'Axis', 'No.']).rows[3]).toEqual(['Floor 2', 'Axis 2.5', 'No.0']);
    const signed = both.map((group) => group.map(([x, y, n]): [string, string, string] => [String(Number(x) - 3), y, n]));
    expect(posts(signed, ['階', 'X', '位置']).rows[3]).toEqual(['階2', 'X -0.5', '位置0']);
    // In no order, they are figures like others.
    const loose = posts([
      [['1.5', '0', '1.60'], ['5.5', '0', '-0.40'], ['2.5', '0', '1.60'], ['1.5', '3.5', '0.40'], ['5.5', '3.5', '2.00']],
      [['0', '0', '1.60'], ['2.8', '0', '1.60'], ['0', '4', '3.10'], ['2.8', '4', '-0.60']],
    ]);
    expect(new Set(loose.rows.slice(2).map((path) => path.join(' ')))).toEqual(new Set(['2', '1']));
  });

  it('names rows by the last column of names, most of them in cells over several rows or under one with the name', () => {
    const zone = (r: number, text: string, q: string, rows = 1): Drawn[] => [{ r, c: 2, rows, text }, { r, c: 3, text: q }];
    const names = drawn([
      ...row(0, '階', '方向', '通り', '倍率'),
      { r: 1, c: 0, rows: 7, text: '2' },
      { r: 1, c: 1, rows: 4, text: 'X' },
      ...zone(1, '0-3.5', '0.50'),
      ...zone(2, '3.5-7.3', '0.50'),
      ...zone(3, '', '0.50'),
      ...zone(4, '', '計'),
      { r: 5, c: 1, rows: 3, text: 'Y' },
      ...zone(5, '0-0.5', '0.50'),
      ...zone(6, '0.5-1.5', '0.50', 2),
      { r: 7, c: 3, text: '1.30' },
    ]);
    expect(names.rows.slice(1)).toEqual([
      ['2', 'X', '0-3.5'],
      ['2', 'X', '3.5-7.3'],
      ['2', 'X', '3.5-7.3'],
      ['2', 'X', '3.5-7.3'],
      ['2', 'Y', '0-0.5'],
      ['2', 'Y', '0.5-1.5'],
      ['2', 'Y', '0.5-1.5'],
    ]);
  });

  it('takes no field of a form for the name of its row, where the first after the group has none', () => {
    const names = drawn([
      ...row(0, '', '氏名', '続柄', '生年月日', '所得'),
      { r: 1, c: 0, rows: 5, text: '扶養親族' },
      ...['氏名', '続柄', '生年月日', '所得'].map((text, k) => ({ r: 1, c: k + 1, text })),
      // Two of them, each to be filled in over two rows: the reading of the name over the name.
      ...[2, 4].flatMap((r) => [{ r, c: 1, text: '' }, { r: r + 1, c: 1, text: '' }, ...['', '明・大・昭', '円'].map((text, k) => ({ r, c: k + 2, rows: 2, text }))]),
    ]);
    expect(names.rows.slice(1)).toEqual([['扶養親族'], ['扶養親族'], ['扶養親族'], ['扶養親族'], ['扶養親族']]);
  });

  it('takes no amounts for what rows are called where a word is among them, as the last of them is their sum', () => {
    const names = drawn([
      ...row(0, '通り', '倍率', '長さ'),
      { r: 1, c: 0, rows: 3, text: '3.5-7.3' },
      { r: 1, c: 1, text: '0.50' },
      { r: 1, c: 2, text: '3.640' },
      { r: 2, c: 1, text: '1.30' },
      { r: 2, c: 2, text: '1.365' },
      { r: 3, c: 1, text: '計' },
      { r: 3, c: 2, text: '5.005' },
      ...row(4, '7.3-8', '0.50', '2.275'),
      ...row(5, '8-11.5', '0.50', '1.820'),
      ...row(6, '11.5-12', '0.50', '0.910'),
    ]);
    expect(names.rows.slice(1)).toEqual([['3.5-7.3'], ['3.5-7.3'], ['3.5-7.3'], ['7.3-8'], ['8-11.5'], ['11.5-12']]);
  });

  it('takes no amount for what a row is called, nor a long text', () => {
    const amounts = drawn([
      ...row(0, '事業', '2013', '2014'),
      ...row(1, '二輪事業', '17,021', '17,765'),
      ...row(2, '四輪事業', '4,323', '4,364'),
      ...row(3, '二輪事業', '10,343', '10,742'),
      ...row(4, '四輪事業', '3,560', '3,567'),
    ]);
    expect(amounts.rows.slice(1)).toEqual([['二輪事業'], ['四輪事業'], ['二輪事業'], ['四輪事業']]);
    const remark = (r: number, text: string): Drawn => ({ r, c: 1, columns: 2, text });
    const remarks = drawn([
      { r: 0, c: 0, text: '名称' },
      remark(0, '備考'),
      { r: 1, c: 0, text: '検出器' },
      remark(1, '必要に応じ、機器記号を記入する。'),
      { r: 2, c: 0, text: '検出器' },
      remark(2, '必要に応じ、保護管を記入する。'),
      { r: 3, c: 0, text: '調節器' },
      remark(3, '同上'),
    ]);
    expect(remarks.rows.slice(1)).toEqual([['検出器'], ['検出器'], ['調節器']]);
  });

  it('reads 「〃」 as the name above it', () => {
    const names = drawn([
      ...row(0, '機械', '容量', '掘削幅'),
      ...row(1, 'バックホウ', '0.08m3', '600'),
      ...row(2, '〃', '0.13m3', '750'),
      ...row(3, '〃', '0.28m3', '900'),
    ]);
    expect(names.rows.slice(1)).toEqual([['バックホウ', '0.08m3'], ['バックホウ', '0.13m3'], ['バックホウ', '0.28m3']]);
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

  it('names a row by the column after its group too, where the header over the names goes on over that column', () => {
    // 「被着体の組合せ」 over three columns: most rows have their name over the last two, some a group and a name.
    const group = (r: number, rows: number, text: string): Drawn => ({ r, c: 0, rows, text });
    const whole = (r: number, text: string, kind: string): Drawn[] => [{ r, c: 1, columns: 2, text }, { r, c: 3, text: kind }];
    const parted = (r: number, text: string, kinds: [string, string]): Drawn[] => [
      { r, c: 1, rows: 2, text },
      { r, c: 2, text: '仕上げなし' },
      { r, c: 3, text: kinds[0] },
      { r: r + 1, c: 2, text: '仕上げあり' },
      { r: r + 1, c: 3, text: kinds[1] },
    ];
    const names = drawn([
      { r: 0, c: 0, columns: 3, text: '被着体の組合せ' },
      { r: 0, c: 3, text: '主成分' },
      group(1, 5, '金属'),
      ...whole(1, '金属', '変成シリコーン系'),
      ...whole(2, 'ガラス', 'シリコーン系'),
      ...whole(3, '石、タイル', '変成シリコーン系'),
      ...parted(4, 'ALC', ['変成シリコーン系', 'ポリウレタン系']),
      group(6, 3, 'コンクリート'),
      ...whole(6, '石、タイル', 'ポリサルファイド系'),
      ...parted(7, 'ALC', ['変成シリコーン系', 'ポリウレタン系']),
    ]);
    expect(names.rows.slice(1)).toEqual([
      ['金属', '金属'],
      ['金属', 'ガラス'],
      ['金属', '石、タイル'],
      ['金属', 'ALC', '仕上げなし'],
      ['金属', 'ALC', '仕上げあり'],
      ['コンクリート', '石、タイル'],
      ['コンクリート', 'ALC', '仕上げなし'],
      ['コンクリート', 'ALC', '仕上げあり'],
    ]);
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

  it('takes storeys from the top down, or the same number over and over, for no numbers of the rows', () => {
    const storey = (r: number, rows: number, text: string): Drawn => ({ r, c: 0, rows, text });
    const names = drawn([
      ...row(0, '階', '部位', '数量'),
      storey(1, 2, '2'),
      ...row(1, '', '壁', '4').slice(1),
      ...row(2, '', '柱', '6').slice(1),
      storey(3, 1, '1'),
      ...row(3, '', '壁', '4').slice(1),
      storey(4, 1, '1'),
      ...row(4, '', '柱', '6').slice(1),
    ]);
    expect(names.numbering).toEqual([]);
    expect(names.rows.slice(1)).toEqual([['2', '壁'], ['2', '柱'], ['1', '壁'], ['1', '柱']]);
    const ones = drawn([...row(0, '数', '名称'), ...row(1, '1', '本体'), ...row(2, '1', 'ふた'), ...row(3, '1', 'ボルト')]);
    expect(ones.numbering).toEqual([]);
  });

  it('takes numbers in circles for the numbers of the rows as well', () => {
    const names = drawn([...row(0, '番号', '名称', '材質'), ...row(1, '①', '本体', 'SUS304'), ...row(2, '②', 'ふた', 'SUS304'), ...row(3, '③', 'ボルト', 'SS400')]);
    expect(names.rows.slice(1)).toEqual([['本体'], ['ふた'], ['ボルト']]);
    expect(names.numbers.slice(1)).toEqual(['①', '②', '③']);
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

describe('columnOver, rowOver', () => {
  const names = drawn([
    { r: 0, c: 0, rows: 2, text: 'Item' },
    { r: 0, c: 1, columns: 2, text: 'Price' },
    { r: 0, c: 3, columns: 2, text: 'Stock' },
    { r: 1, c: 1, text: 'Old' },
    { r: 1, c: 2, text: 'New' },
    { r: 1, c: 3, text: 'Old' },
    { r: 1, c: 4, text: 'New' },
    { r: 2, c: 0, rows: 1, text: 'Apples' },
    ...[1, 2, 3, 4].map((c) => ({ r: 2, c, text: '10' })),
    ...row(3, 'Pears', '5', '7', '1', '2'),
    ...row(4, 'Plums', '8', '9', '3', '4'),
  ]);

  it('are the names of the one that a cell is in', () => {
    expect(columnOver(names, 2, 1)).toMatchObject({ names: ['Price', 'New'], short: ['Price', 'New'] });
    expect(rowOver(names, 3, 1)).toMatchObject({ names: ['Pears'], short: ['Pears'] });
  });

  it('are those that all of them have, of a cell over every one that has them', () => {
    expect(columnOver(names, 1, 2)).toMatchObject({ names: ['Price'], short: ['Price'] });
    // All the rows, or all the columns beside their names: nothing to tell it by.
    expect(columnOver(names, 1, 4)).toMatchObject({ names: [], short: [] });
    expect(rowOver(names, 2, 3)).toMatchObject({ names: [], short: [] });
  });

  it('go from the first to the last of them, of a cell over some', () => {
    expect(rowOver(names, 2, 2)).toMatchObject({ names: ['Apples – Pears'], short: ['Apples – Pears'] });
    expect(columnOver(names, 2, 2)).toMatchObject({ names: ['Price New – Stock Old'], short: ['Price New – Stock Old'] });
    // A group it is over all of, by its name alone.
    expect(columnOver(names, 2, 3)).toMatchObject({ names: ['Price New – Stock'], short: ['Price New – Stock'] });
    // Within what they have in common.
    const grouped = drawn([
      ...row(0, 'Group', 'Item', 'Note'),
      { r: 1, c: 0, rows: 3, text: 'Fruit' },
      ...['Apples', 'Pears', 'Plums'].flatMap((text, n) => [{ r: 1 + n, c: 1, text }, { r: 1 + n, c: 2, text: `kept ${text.toLowerCase()}` }]),
      { r: 4, c: 0, rows: 2, text: 'Nuts' },
      ...['Hazel', 'Pecan'].flatMap((text, n) => [{ r: 4 + n, c: 1, text }, { r: 4 + n, c: 2, text: `kept ${text.toLowerCase()}` }]),
    ]);
    expect(rowOver(grouped, 2, 2)).toMatchObject({ names: ['Fruit', 'Pears – Plums'], short: ['Pears – Plums'] });
    expect(rowOver(grouped, 1, 3)).toMatchObject({ names: ['Fruit'], short: ['Fruit'] });
    // Over the columns of the names, where it is a name itself.
    expect(columnOver(grouped, 0, 2)).toMatchObject({ names: [], short: [] });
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
