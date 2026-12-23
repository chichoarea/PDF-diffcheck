import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { cellAt, findTables, titleOf, type Table, type TextRun } from './grid';

const params = DEFAULT_PARAMS.tables;
const A4 = { width: 595, height: 842 };

const line = (x0: number, y0: number, x1: number, y1: number): VisibleStroke => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width: 0.5,
  color: '#000000',
});

/** Rules along every x and every y, across the whole of the grid. */
const grid = (xs: number[], ys: number[]): VisibleStroke[] => [
  ...ys.map((y) => line(xs[0]!, y, xs.at(-1)!, y)),
  ...xs.map((x) => line(x, ys[0]!, x, ys.at(-1)!)),
];

/** Text whose box starts at (x, top): a Latin character half its size wide, a Japanese one as wide as it. */
const text = (str: string, x: number, top: number, size = 10): TextRun => ({
  text: str,
  bbox: { x, y: top, width: [...str].reduce((w, ch) => w + (/[　-鿿]/u.test(ch) ? size : size / 2), 0), height: size },
  angle: 0,
  size,
});

const find = (strokes: VisibleStroke[], runs: TextRun[], page = A4) => findTables(strokes, runs, 0, page, params);

/** What each place of a table holds, row by row (a cell over several places, in each of them). */
const rowsOf = (table: Table) =>
  Array.from({ length: table.rows }, (_, r) => Array.from({ length: table.columns }, (_, c) => cellAt(table, r, c).text));

// Item / Old / New, and two rows of figures: a table as office software draws it.
const XS = [50, 150, 250, 350];
const YS = [100, 120, 140, 160];
const FRUIT = [
  text('Item', 55, 105),
  text('Old', 155, 105),
  text('New', 255, 105),
  text('Apples', 55, 125),
  text('10', 155, 125),
  text('12', 255, 125),
  text('Pears', 55, 145),
  text('5', 155, 145),
  text('7', 255, 145),
];
const FRUIT_ROWS = [
  ['Item', 'Old', 'New'],
  ['Apples', '10', '12'],
  ['Pears', '5', '7'],
];

describe('findTables', () => {
  it('finds the cells of a grid of rules, and the text in each', () => {
    const tables = find(grid(XS, YS), FRUIT);
    expect(tables).toHaveLength(1);
    const [table] = tables;
    expect(rowsOf(table!)).toEqual(FRUIT_ROWS);
    expect(table!.box).toEqual({ x: 50, y: 100, width: 300, height: 60 });
    expect(cellAt(table!, 1, 2).box).toEqual({ x: 250, y: 120, width: 100, height: 20 });
    expect(table!.runs).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    // And which of them are in which cell.
    expect(cellAt(table!, 1, 2).runs).toEqual([5]);
    expect(table!.cells.flatMap((cell) => cell.runs).sort((a, b) => a - b)).toEqual(table!.runs);
  });

  it('takes rules drawn cell by cell, a little off one another, as the rules of one grid', () => {
    const strokes: VisibleStroke[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const [x0, x1, y0, y1] = [XS[c]! + 0.3, XS[c + 1]! - 0.2, YS[r]! - 0.3, YS[r + 1]! + 0.2];
        strokes.push(line(x0, y0, x1, y0), line(x1, y0, x1, y1), line(x1, y1, x0, y1), line(x0, y1, x0, y0));
      }
    }
    const tables = find(strokes, FRUIT);
    expect(tables).toHaveLength(1);
    expect(rowsOf(tables[0]!)).toEqual(FRUIT_ROWS);
  });

  it('takes a double rule as one border', () => {
    const tables = find([...grid(XS, YS), line(50, 121, 350, 121)], FRUIT);
    expect(rowsOf(tables[0]!)).toEqual(FRUIT_ROWS);
  });

  it('pays no heed to a line that is neither level nor plumb: the slash across an empty cell', () => {
    const tables = find([...grid(XS, YS), line(250, 140, 350, 160)], FRUIT);
    expect(rowsOf(tables[0]!)).toEqual(FRUIT_ROWS);
  });

  it('makes one cell of places no rule parts', () => {
    // 「Item」 over two rows, 「Price」 over two columns.
    const strokes = [
      line(50, 100, 350, 100),
      line(150, 115, 350, 115),
      line(50, 130, 350, 130),
      line(50, 145, 350, 145),
      line(50, 160, 350, 160),
      line(50, 100, 50, 160),
      line(150, 100, 150, 160),
      line(250, 115, 250, 160),
      line(350, 100, 350, 160),
    ];
    const runs = [
      text('Item', 55, 110),
      text('Price', 200, 102),
      text('Old', 155, 117),
      text('New', 255, 117),
      text('Apples', 55, 132),
      text('10', 155, 132),
      text('12', 255, 132),
      text('Pears', 55, 147),
      text('5', 155, 147),
      text('7', 255, 147),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!)).toEqual([
      ['Item', 'Price', 'Price'],
      ['Item', 'Old', 'New'],
      ['Apples', '10', '12'],
      ['Pears', '5', '7'],
    ]);
    const price = cellAt(table!, 0, 1);
    expect(cellAt(table!, 0, 2)).toBe(price);
    expect([price.row, price.rows, price.column, price.columns]).toEqual([0, 1, 1, 2]);
    expect(cellAt(table!, 1, 0)).toBe(cellAt(table!, 0, 0));
    expect(table!.head).toBe(2);
  });

  it('parts rows that have no rule between them by their lines of text', () => {
    // A ruled header, and below it the figures line by line with only the columns ruled.
    const runs = [
      text('H', 55, 105),
      text('A', 155, 105),
      text('B', 255, 105),
      ...[
        ['1.00', '1044', '1077'],
        ['1.50', '1566', '1616'],
        ['2.00', '—', '2154'],
      ].flatMap((row, n) => row.map((value, c) => text(value, XS[c]! + 5, 125 + 20 * n))),
    ];
    const [table] = find(grid(XS, [100, 120, 190]), runs);
    expect(rowsOf(table!)).toEqual([
      ['H', 'A', 'B'],
      ['1.00', '1044', '1077'],
      ['1.50', '1566', '1616'],
      ['2.00', '—', '2154'],
    ]);
    expect(table!.head).toBe(1);
    // Halfway between the lines.
    expect(cellAt(table!, 2, 1).box).toEqual({ x: 150, y: 140, width: 100, height: 20 });
    expect(cellAt(table!, 3, 1).box).toEqual({ x: 150, y: 160, width: 100, height: 30 });
  });

  it('does not part a row because the name in one of its cells runs on to a second line', () => {
    const runs = [
      text('Item', 55, 105),
      text('Old', 155, 105),
      text('New', 255, 105),
      text('Green', 55, 122),
      text('apples', 55, 136),
      text('10', 155, 129),
      text('12', 255, 129),
      text('Pears', 55, 155),
      text('5', 155, 155),
      text('7', 255, 155),
    ];
    const [table] = find(grid(XS, [100, 120, 150, 170]), runs);
    expect(rowsOf(table!)).toEqual([
      ['Item', 'Old', 'New'],
      ['Green apples', '10', '12'],
      ['Pears', '5', '7'],
    ]);
  });

  it('parts rows under a heading alone on its line, the rows standing further in', () => {
    // A balance sheet: each part ruled off, a heading at its top, its rows without rules.
    const runs = [
      text('区分', 55, 105),
      text('前期', 155, 105),
      text('当期', 255, 105),
      text('【事業会社】', 55, 123),
      ...[
        ['流動資産', '4,223,690', '4,708,606'],
        ['現金', '1,148,611', '1,371,117'],
        ['資産合計', '8,590,520', '9,776,425'],
      ].flatMap((row, n) => row.map((value, c) => text(value, c === 0 ? 70 : XS[c]! + 5, 138 + 15 * n))),
    ];
    const [table] = find(grid(XS, [100, 120, 190]), runs);
    expect(rowsOf(table!)).toEqual([
      ['区分', '前期', '当期'],
      ['【事業会社】', '', ''],
      ['流動資産', '4,223,690', '4,708,606'],
      ['現金', '1,148,611', '1,371,117'],
      ['資産合計', '8,590,520', '9,776,425'],
    ]);
  });

  it('parts the names where the figures beside them are ruled off over a total, and pays no heed to a line under a figure', () => {
    // Accounts: the rule over each total across the figures only; the names,
    // a heading over each part, down one cell. A changed figure underlined
    // up to the border.
    const XS4 = [30, 50, 150, 250, 350];
    const strokes = [
      ...[100, 120, 215].map((y) => line(30, y, 350, y)),
      ...[165, 200].map((y) => line(150, y, 350, y)),
      ...XS4.map((x) => line(x, 100, x, 215)),
      line(300, 146, 349, 146),
    ];
    const runs = [
      text('区分', 55, 105),
      text('前期', 155, 105),
      text('当期', 255, 105),
      text('資', 35, 140),
      text('産', 35, 180),
      text('【事業会社】', 55, 123),
      ...[
        ['流動資産', '60', '66'],
        ['固定資産', '40', '44'],
        ['資産合計', '100', '110'],
        ['事業間消去', '△10', '△12'],
        ['合計', '90', '98'],
      ].flatMap((row, n) => row.map((value, c) => text(value, c === 0 ? 70 : XS[c]! + 5, 136 + 15 * n + (n >= 4 ? 6 : 0)))),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!).map((row) => row.slice(1))).toEqual([
      ['区分', '前期', '当期'],
      ['【事業会社】', '', ''],
      ['流動資産', '60', '66'],
      ['固定資産', '40', '44'],
      ['資産合計', '100', '110'],
      ['事業間消去', '△10', '△12'],
      ['合計', '90', '98'],
    ]);
    // The name set down the page stays one cell beside them all.
    expect(cellAt(table!, 1, 0).text).toBe('資産');
    expect(cellAt(table!, 1, 0).rows).toBe(6);
  });

  it('parts the names beside figures ruled off over a total, with two headings among them, one of them on two lines', () => {
    // A cash flow statement: the names of a part down one cell, a heading over
    // them, and one over some of them set closer on two lines.
    const strokes = [
      ...[100, 120, 235].map((y) => line(50, y, 350, y)),
      line(150, 215, 350, 215),
      ...XS.map((x) => line(x, 100, x, 235)),
    ];
    const runs = [
      text('区分', 55, 105, 7),
      text('事業会社', 155, 105, 7),
      text('連結合計', 255, 105, 7),
      text('営業活動', 55, 122, 7),
      ...(
        [
          ['当期純利益', 65, '435,146', '565,932'],
          ['稼得された', 65, '', ''],
          ['減価償却費', 75, '488,183', '925,859'],
          ['繰延税金', 75, '─', '74,638'],
          ['その他', 75, '9,784', '△118,300'],
          ['計', 85, '899,830', '1,419,217'],
        ] as const
      ).flatMap(([name, x, a, b], n) => {
        const top = 136 + 14 * n + (n > 1 ? 8 : 0) + (n > 4 ? 6 : 0);
        return [text(name, x, top, 7), ...(a ? [text(a, 155, top, 7), text(b, 255, top, 7)] : [])];
      }),
      text('調整項目', 65, 158, 7),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!)).toEqual([
      ['区分', '事業会社', '連結合計'],
      ['営業活動', '', ''],
      ['当期純利益', '435,146', '565,932'],
      ['稼得された調整項目', '', ''],
      ['減価償却費', '488,183', '925,859'],
      ['繰延税金', '─', '74,638'],
      ['その他', '9,784', '△118,300'],
      ['計', '899,830', '1,419,217'],
    ]);
  });

  it('takes a line right under a figure, as wide as it, for an underline, not a rule', () => {
    // 営業利益 and its share under it in one ruled row, the quarter on the left
    // and the year beside it, drawn apart; the year's new figure underlined
    // across most of its narrow column, up to its border.
    const left = [50, 150, 190, 230];
    const right = [240, 280, 320];
    const strokes = [...grid(left, [100, 120, 160]), ...grid(right, [100, 120, 160])];
    const runs = [
      ...['区分', '前期', '当期'].map((value, c) => text(value, left[c]! + 5, 105)),
      ...['通期前', '通期'].map((value, c) => text(value, right[c]! + 5, 105)),
      ...['営業利益', '1,652', '671'].map((value, c) => text(value, left[c]! + 5, 124)),
      ...['<利益率>', '<5.3%>', '<2.0%>'].map((value, c) => text(value, left[c]! + 5, 145)),
      text('7,502', 245, 124),
      // 「△」 and 「1,434」 apart, one line under both.
      text('△', 285, 124),
      text('1,434', 292, 124),
      ...['<6.3%>', '<4.8%>'].map((value, c) => text(value, right[c]! + 5, 145)),
    ];
    const plain = find(strokes, runs);
    const underlined = find([...strokes, line(283, 134.2, 318.5, 134.2)], runs);
    expect(underlined).toHaveLength(1);
    expect(rowsOf(underlined[0]!)).toEqual(rowsOf(plain[0]!));
    expect(rowsOf(plain[0]!)).toEqual([
      ['区分', '前期', '当期', '通期前', '通期'],
      ['営業利益', '1,652', '671', '7,502', '△1,434'],
      ['<利益率>', '<5.3%>', '<2.0%>', '<6.3%>', '<4.8%>'],
    ]);
  });

  it('keeps the top rule of a table drawn in pieces, though its title stands right on it', () => {
    // 「名称」 over two columns, the rule over it cut where none goes down: the
    // piece on the right, as wide as a few words of the title right above it,
    // is no line under them. The table is open at its left and right.
    const strokes = [
      ...[[50, 109], [110, 250], [251, 350]].map(([from, to]) => line(from!, 100, to!, 100)),
      line(50, 115, 250, 115),
      ...[130, 145, 160].map((y) => line(50, y, 350, y)),
      line(150, 115, 150, 160),
      line(250, 100, 250, 160),
    ];
    const runs = [
      text('(2) 湿度調節器(検出部+調節部)', 100, 88),
      text('名称', 140, 103),
      text('記号', 255, 110),
      text('区分', 55, 118),
      text('形式', 155, 118),
      ...['電気式', '室内形', 'H1'].map((word, c) => text(word, XS[c]! + 5, 133)),
      ...['電子式', '挿入形', 'H2'].map((word, c) => text(word, XS[c]! + 5, 148)),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!)).toEqual([
      ['名称', '名称', '記号'],
      ['区分', '形式', '記号'],
      ['電気式', '室内形', 'H1'],
      ['電子式', '挿入形', 'H2'],
    ]);
    expect(table!.box).toEqual({ x: 50, y: 100, width: 300, height: 60 });
    expect(table!.caption).toBe('(2) 湿度調節器(検出部+調節部)');
  });

  it('keeps a name broken onto a second line, its figures beside that line, as one row with them', () => {
    const runs = [
      text('Item', 55, 105),
      text('Old', 155, 105),
      text('New', 255, 105),
      text('Green', 55, 123),
      ...[
        ['apples', '10', '12'],
        ['Pears', '5', '7'],
      ].flatMap((row, n) => row.map((value, c) => text(value, XS[c]! + 5, 138 + 15 * n))),
    ];
    const [table] = find(grid(XS, [100, 120, 175]), runs);
    expect(rowsOf(table!)).toEqual([
      ['Item', 'Old', 'New'],
      ['Green apples', '10', '12'],
      ['Pears', '5', '7'],
    ]);
  });

  it('parts the rows of a figure and of its share under it, though only some columns have a share', () => {
    // 営業利益 1,652 1,119 △533, and under it <利益率> <5.3%> <3.3%> with nothing under the change.
    const runs = [
      text('科目', 55, 105),
      text('2013', 155, 105),
      text('2014', 255, 105),
      text('増減', 355, 105),
      text('営業利益', 55, 122),
      text('<利益率>', 55, 134),
      text('1,652', 155, 122),
      text('<5.3%>', 155, 134),
      text('1,119', 255, 122),
      text('<3.3%>', 255, 134),
      text('△533', 355, 122),
      text('売上高', 55, 152),
      text('30,972', 155, 152),
      text('33,537', 255, 152),
      text('2,564', 355, 152),
    ];
    const expected = [
      ['科目', '2013', '2014', '増減'],
      ['営業利益', '1,652', '1,119', '△533'],
      ['<利益率>', '<5.3%>', '<3.3%>', ''],
      ['売上高', '30,972', '33,537', '2,564'],
    ];
    const xs = [50, 150, 250, 350, 450];
    expect(rowsOf(find(grid(xs, [100, 120, 148, 168]), runs)[0]!)).toEqual(expected);
    // The same, with a rule under the change only: the cells over both rows are parted by their lines.
    const [table] = find([...grid(xs, [100, 120, 148, 168]), line(350, 132, 450, 132)], runs);
    expect(rowsOf(table!)).toEqual(expected);
  });

  it('does not part a row because the names in two of its cells run on to a second line', () => {
    const xs = [50, 150, 250, 350, 450];
    const runs = [
      text('US GAAP', 55, 105),
      text('IFRS', 155, 105),
      text('2014', 255, 105),
      text('2015', 355, 105),
      text('Net income', 55, 122),
      text('to owners', 55, 136),
      text('Profit', 155, 122),
      text('to owners', 155, 136),
      text('5,741', 255, 129),
      text('5,227', 355, 129),
      text('Sales', 55, 155),
      text('Revenue', 155, 155),
      text('126,467', 255, 155),
      text('145,000', 355, 155),
    ];
    const [table] = find(grid(xs, [100, 120, 150, 170]), runs);
    expect(rowsOf(table!)).toEqual([
      ['US GAAP', 'IFRS', '2014', '2015'],
      ['Net income to owners', 'Profit to owners', '5,741', '5,227'],
      ['Sales', 'Revenue', '126,467', '145,000'],
    ]);
  });

  it('does not part a header whose words go on to a second line in the cells they fill', () => {
    // 序 / 号 and 现势性及其他 / 说明 in narrow columns; 类型 and 名称 in the middle of their cells, beside both lines.
    const xs = [50, 100, 120, 220, 290];
    const runs = [
      text('类型', 60, 106, 9),
      text('序', 102, 100, 9),
      text('号', 102, 111.6, 9),
      text('名称', 150, 106, 9),
      text('现势性及其他', 222, 100, 9),
      text('说明', 240, 111.6, 9),
      ...['数据', '1', '行政区划', '现状'].map((word, n) => text(word, xs[n]! + 2, 128, 9)),
      ...['数据', '2', '道路', '现状'].map((word, n) => text(word, xs[n]! + 2, 148, 9)),
    ];
    const [table] = find(grid(xs, [96, 124, 144, 164]), runs);
    expect(rowsOf(table!)).toEqual([
      ['类型', '序号', '名称', '现势性及其他说明'],
      ['数据', '1', '行政区划', '现状'],
      ['数据', '2', '道路', '现状'],
    ]);
    // Words that go on in cells they do not fill, at the top of a cell beside them: not a header that wraps.
    const lines = [text('Fruit', 55, 103), text('Apples', 105, 103), text('red', 155, 103), text('Pears', 105, 115), text('green', 155, 115)];
    const [rows] = find(grid([50, 100, 150, 200], [100, 128, 148]), [...lines, text('Veg', 55, 132), text('Kale', 105, 132), text('green', 155, 132)]);
    expect(rowsOf(rows!)).toEqual([
      ['Fruit', 'Apples', 'red'],
      ['', 'Pears', 'green'],
      ['Veg', 'Kale', 'green'],
    ]);
  });

  it('parts the share under a name that runs on to a second line from that name, not the lines of the name', () => {
    // 当社株主に帰属する / 当期純利益 with its figures between the two lines, then <利益率>, in one ruled row.
    const xs = [50, 150, 250, 350];
    const runs = [
      text('科目', 55, 105),
      text('2014', 155, 105),
      text('2015', 255, 105),
      text('当社株主に帰属する', 55, 123, 7),
      text('当期純利益', 55, 131, 7),
      text('5,227', 155, 126, 8),
      text('5,250', 255, 126, 8),
      text('<利益率>', 55, 143, 7),
      text('<4.1%>', 155, 143, 8),
      text('<3.6%>', 255, 143, 8),
    ];
    const [table] = find(grid(xs, [100, 120, 155, 175]), runs);
    expect(rowsOf(table!).slice(0, 3)).toEqual([
      ['科目', '2014', '2015'],
      ['当社株主に帰属する当期純利益', '5,227', '5,250'],
      ['<利益率>', '<4.1%>', '<3.6%>'],
    ]);
  });

  it('writes the text of a cell as one: Japanese without spaces, even where it was spaced out; a sign against its figure', () => {
    const runs = [
      text('種 別', 55, 105),
      text('数量', 155, 105),
      // Letters and figures set one by one, spaced out: 「D19」.
      text('鉄筋 D 1 9', 255, 105),
      text('コンクリート', 55, 122),
      text('量', 55, 132),
      text('0.39', 155, 125),
      text('m3', 255, 125),
      text('71 A 1', 55, 145),
      // △ set apart from its figure.
      text('△', 155, 145),
      text('0.4', 170, 145),
      // m², the 2 raised and right against the m.
      text('m', 255, 145),
      { ...text('2', 260.5, 143, 6) },
    ];
    const [table] = find(grid(XS, YS), runs);
    expect(rowsOf(table!)).toEqual([
      ['種別', '数量', '鉄筋 D19'],
      ['コンクリート量', '0.39', 'm3'],
      ['71 A 1', '△0.4', 'm2'],
    ]);
  });

  it('leaves a figure times another as it is written, and joins what was spaced out also there', () => {
    const [table] = find(grid(XS, YS), [
      text('Tag', 55, 105),
      text('Quantity', 155, 105),
      text('Size', 255, 105),
      text('SD-2 x 6', 55, 125),
      text('2 x 4', 155, 125),
      text('5 0 x 5 0', 255, 125),
      text('SD-3', 55, 145),
      text('3 x 2 x 2', 155, 145),
      text('B S 4', 255, 145),
    ]);
    expect(rowsOf(table!).slice(1)).toEqual([
      ['SD-2 x 6', '2 x 4', '50x50'],
      ['SD-3', '3 x 2 x 2', 'BS4'],
    ]);
  });

  it('takes in the columns at the sides of a table with no rule down its left and right', () => {
    // Rules across from 50 to 350, the columns parted at 150 and 250 only: the way standard drawings rule a table.
    const open = [...YS.map((y) => line(50, y, 350, y)), line(150, 100, 150, 160), line(250, 100, 250, 160)];
    const [table, ...others] = find(open, FRUIT);
    expect(others).toEqual([]);
    expect(rowsOf(table!)).toEqual(FRUIT_ROWS);
    expect(table!.box).toEqual({ x: 50, y: 100, width: 300, height: 60 });
    expect(table!.edges).toEqual(XS);
    // The same table as with the rules drawn.
    expect(table).toEqual(find(grid(XS, YS), FRUIT)[0]);
    // Open on one side only, whichever; and with a single rule down it.
    expect(rowsOf(find([...open, line(50, 100, 50, 160)], FRUIT)[0]!)).toEqual(FRUIT_ROWS);
    expect(rowsOf(find([...open, line(350, 100, 350, 160)], FRUIT)[0]!)).toEqual(FRUIT_ROWS);
    const two = FRUIT.filter((run) => run.bbox.x < 250);
    expect(rowsOf(find([...YS.map((y) => line(50, y, 250, y)), line(150, 100, 150, 160)], two)[0]!)).toEqual(FRUIT_ROWS.map((row) => row.slice(0, 2)));
  });

  it('takes in a cell over several rows at the open side of a table', () => {
    // 「電気式」 set down the page over both rows, its column open at the left; a note in the column open at the right.
    const strokes = [
      ...[100, 120, 220].map((y) => line(50, y, 350, y)),
      line(90, 170, 350, 170),
      line(90, 100, 90, 220),
      line(250, 100, 250, 220),
    ];
    const runs = [
      text('区分', 55, 105),
      text('形式', 100, 105),
      text('用途', 260, 105),
      ...['電', '気', '式'].map((char, n) => text(char, 65, 152 + 12 * n)),
      text('室内形', 100, 140),
      text('加湿器の制御', 260, 140),
      text('挿入形', 100, 190),
      text('加湿弁の制御', 260, 190),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!)).toEqual([
      ['区分', '形式', '用途'],
      ['電気式', '室内形', '加湿器の制御'],
      ['電気式', '挿入形', '加湿弁の制御'],
    ]);
    expect(cellAt(table!, 1, 0).rows).toBe(2);
  });

  it('takes in the column at the side where the rules across stop short of the last rule down, either side of it', () => {
    // Each cell with rules of its own, a gap of 2.4 points where the rule at 250 runs down, most of it right of that.
    const across = YS.flatMap((y) => [line(50, y, 149.8, y), line(150.2, y, 249.7, y), line(252.1, y, 350, y)]);
    const [table] = find([...across, line(150, 100, 150, 160), line(250, 100, 250, 160)], FRUIT);
    expect(rowsOf(table!)).toEqual(FRUIT_ROWS);
  });

  it('does not take the last piece of the rule under a table for the line under the words in its last cell', () => {
    // Each cell with rules of its own, 3 points apart at the rule down; nothing down the right side. The pieces on
    // the right stand a little higher or lower than those they go on from.
    const runs = [
      text('Item', 55, 105),
      text('Cover', 155, 105),
      text('VC-1', 55, 125),
      text('B1', 155, 125),
      text('VC-5', 55, 148),
      text('MHA-P450 or larger', 155, 148),
    ];
    for (const off of [0, 0.1, -0.1]) {
      const across = YS.flatMap((y) => [line(50, y, 148.5, y), line(151.5, y + off, 250, y + off)]);
      const [table] = find([...across, line(150, 100, 150, 160)], runs);
      expect(table && rowsOf(table), `${off}`).toEqual([
        ['Item', 'Cover'],
        ['VC-1', 'B1'],
        ['VC-5', 'MHA-P450 or larger'],
      ]);
    }
  });

  it('takes in a cell over all the rows at the open side of a table that is open at the bottom too', () => {
    // 「1,200以下」 for every row; the last row has no rule under it, and those under the others end at the column before.
    const strokes = [
      ...[100, 120].map((y) => line(50, y, 350, y)),
      ...[140, 160].map((y) => line(50, y, 250, y)),
      line(150, 100, 150, 180),
      line(250, 100, 250, 180),
    ];
    const runs = [
      ...['記号', '種類', 'H'].map((name, c) => text(name, XS[c]! + 5, 105)),
      ...['ST', '45Y', 'DR'].map((name, r) => text(name, 55, 125 + 20 * r)),
      ...['直', '合流', '落差'].map((name, r) => text(name, 155, 125 + 20 * r)),
      text('1,200以下', 255, 145),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!)).toEqual([
      ['記号', '種類', 'H'],
      ['ST', '直', '1,200以下'],
      ['45Y', '合流', '1,200以下'],
      ['DR', '落差', '1,200以下'],
    ]);
  });

  it('takes in the last row of a table with no rule under it, and the first with none over it', () => {
    const upper = [...YS.slice(0, 3).map((y) => line(50, y, 350, y)), ...XS.map((x) => line(x, 100, x, 160))];
    expect(find(upper, FRUIT)[0]).toEqual(find(grid(XS, YS), FRUIT)[0]);
    const lower = [...YS.slice(1).map((y) => line(50, y, 350, y)), ...XS.map((x) => line(x, 100, x, 160))];
    expect(find(lower, FRUIT)[0]).toEqual(find(grid(XS, YS), FRUIT)[0]);
    // Open on every side: the rules between the cells and no others.
    const hash = [line(50, 120, 350, 120), line(50, 140, 350, 140), line(150, 100, 150, 160), line(250, 100, 250, 160)];
    expect(find(hash, FRUIT)[0]).toEqual(find(grid(XS, YS), FRUIT)[0]);
  });

  it('does not take in what only hangs over: a rule or two with nothing between, or that end apart', () => {
    // The rules go on past the last column, and nothing stands there.
    expect(rowsOf(find([...YS.map((y) => line(50, y, 390, y)), ...XS.map((x) => line(x, 100, x, 160))], FRUIT)[0]!)).toEqual(FRUIT_ROWS);
    // One rule does (a line across the page over the table), with a note under it.
    const note = text('Note', 400, 110);
    expect(rowsOf(find([...grid(XS, YS), line(50, 100, 500, 100)], [...FRUIT, note])[0]!)).toEqual(FRUIT_ROWS);
    // Two do, each to an end of its own.
    expect(rowsOf(find([...grid(XS, YS), line(50, 100, 500, 100), line(50, 160, 440, 160)], [...FRUIT, note])[0]!)).toEqual(FRUIT_ROWS);
  });

  it('keeps a name set down the page in one cell, though a character of it stands in each row', () => {
    // 「比例」 beside two rows ruled off to the right of it: one name, not two.
    const strokes = [
      ...[100, 120, 160].map((y) => line(50, y, 350, y)),
      line(150, 140, 350, 140),
      ...XS.map((x) => line(x, 100, x, 160)),
    ];
    const words = [text('動作', 55, 105), text('記号', 155, 105), text('範囲', 255, 105)];
    const right = [text('T1', 155, 125), text('0~40', 255, 125), text('T2', 155, 145), text('0~80', 255, 145)];
    const [name] = find(strokes, [...words, text('比', 95, 125), text('例', 95, 145), ...right]);
    expect(rowsOf(name!)).toEqual([
      ['動作', '記号', '範囲'],
      ['比例', 'T1', '0~40'],
      ['比例', 'T2', '0~80'],
    ]);
    expect(cellAt(name!, 1, 0).rows).toBe(2);
    // Two names, a line each: a cell for each (one file draws the rule between them, the other does not).
    const [names] = find(strokes, [...words, text('二位置', 55, 125), text('比例制御', 55, 145), ...right]);
    expect(rowsOf(names!)).toEqual([
      ['動作', '記号', '範囲'],
      ['二位置', 'T1', '0~40'],
      ['比例制御', 'T2', '0~80'],
    ]);
  });

  it('does not part a row by the characters of names set down the page', () => {
    // 「室内形」 and 「二位置」 set down the page side by side, and a note on three lines beside them: one row.
    const strokes = grid([50, 90, 130, 230, 350], [100, 120, 170, 220]);
    const down = (word: string, x: number, top: number) => [...word].map((char, n) => text(char, x, top + 14 * n));
    const runs = [
      ...['形式', '動作', '機能', '用途'].map((word, n) => text(word, [55, 95, 135, 235][n]!, 105)),
      ...down('室内形', 65, 125),
      ...down('二位置', 105, 125),
      text('加湿専用', 135, 139),
      ...['加湿器、加湿弁、', 'パッケージ形', '空調機等の制御用'].map((word, n) => text(word, 235, 125 + 14 * n)),
      ...down('挿入形', 65, 175),
      ...down('二位置', 105, 175),
      text('除湿専用', 135, 189),
      ...['加湿器、加湿弁、', 'パッケージ形', '空調機等の制御用'].map((word, n) => text(word, 235, 175 + 14 * n)),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!)).toEqual([
      ['形式', '動作', '機能', '用途'],
      ['室内形', '二位置', '加湿専用', '加湿器、加湿弁、パッケージ形空調機等の制御用'],
      ['挿入形', '二位置', '除湿専用', '加湿器、加湿弁、パッケージ形空調機等の制御用'],
    ]);
    // Beside rows that have no rule between them, it is over them all.
    const lines = [
      ...['形式', '動作', '記号', '範囲'].map((word, n) => text(word, [55, 95, 135, 235][n]!, 105)),
      ...down('室内形', 65, 125),
      ...down('比例', 105, 132),
      ...['T1', 'T2', 'T3'].flatMap((name, n) => [text(name, 135, 125 + 15 * n), text(`0~${n + 4}0`, 235, 125 + 15 * n)]),
      ...down('挿入形', 65, 175),
      ...down('比例', 105, 182),
      text('T4', 135, 190),
      text('0~90', 235, 190),
    ];
    const [rows] = find(strokes, lines);
    expect(rowsOf(rows!)).toEqual([
      ['形式', '動作', '記号', '範囲'],
      ['室内形', '比例', 'T1', '0~40'],
      ['室内形', '比例', 'T2', '0~50'],
      ['室内形', '比例', 'T3', '0~60'],
      ['挿入形', '比例', 'T4', '0~90'],
    ]);
    expect(cellAt(rows!, 1, 0).rows).toBe(3);
  });

  it('reads text turned a quarter the way it runs, and keeps it in one cell beside the rows it is over', () => {
    /** Text running down the page (vertical writing) or up it: the box as high as the text is long. */
    const turned = (str: string, x: number, top: number, angle: 90 | -90): TextRun => {
      const flat = text(str, x, top);
      return { ...flat, bbox: { x, y: top, width: flat.bbox.height, height: flat.bbox.width }, angle };
    };
    const strokes = grid([50, 90, 130, 230, 330], [100, 120, 170, 220]);
    const words = [
      ...['区分', '形式', '記号', '範囲'].map((word, n) => text(word, [55, 95, 135, 235][n]!, 105)),
      ...['T1', 'T2', 'T3'].flatMap((name, n) => [text(name, 135, 125 + 15 * n), text(`0~${n + 4}0`, 235, 125 + 15 * n)]),
      text('T4', 135, 190),
      text('0~90', 235, 190),
    ];
    // Down the page, a line follows the one on its right; up the page, the one on its left.
    const [table] = find(strokes, [
      ...words,
      turned('電気式', 72, 128, 90),
      turned('温度用', 58, 128, 90),
      turned('室内形', 105, 128, 90),
      turned('Room', 58, 180, -90),
      turned('sensor', 72, 180, -90),
      turned('Wall', 105, 180, -90),
    ]);
    expect(rowsOf(table!)).toEqual([
      ['区分', '形式', '記号', '範囲'],
      ['電気式温度用', '室内形', 'T1', '0~40'],
      ['電気式温度用', '室内形', 'T2', '0~50'],
      ['電気式温度用', '室内形', 'T3', '0~60'],
      ['Room sensor', 'Wall', 'T4', '0~90'],
    ]);
    expect(cellAt(table!, 1, 0)).toMatchObject({ rows: 3, lines: 2, ink: { top: 128, bottom: 158 } });
  });

  it('takes two rules closer than a character is wide as one: the rule under a header a little off the one below it', () => {
    // The last column rule stands at 250 in the header, at 256 in the rows.
    const strokes = [
      ...YS.map((y) => line(50, y, 350, y)),
      ...[50, 150, 350].map((x) => line(x, 100, x, 160)),
      line(250, 100, 250, 120),
      line(256, 120, 256, 160),
    ];
    const [table] = find(strokes, FRUIT);
    expect(table!.columns).toBe(3);
    expect(rowsOf(table!)).toEqual(FRUIT_ROWS);
    // Not where a character stands between them: a narrow column of marks.
    const marks = [text('○', 247, 125, 8), text('×', 247, 145, 8)];
    const narrow = [...YS.map((y) => line(50, y, 350, y)), ...[50, 150, 246, 256, 350].map((x) => line(x, 100, x, 160))];
    const [marked] = find(narrow, [...FRUIT.map((run) => (run.bbox.x === 255 ? { ...run, bbox: { ...run.bbox, x: 258 } } : run)), ...marks]);
    expect(rowsOf(marked!)).toEqual([
      ['Item', 'Old', '', 'New'],
      ['Apples', '10', '○', '12'],
      ['Pears', '5', '×', '7'],
    ]);
  });

  it('keeps a name in one cell, a line of it in each of two rows, where the rows have names of their own beside it', () => {
    // 「鋼製イン／サート金物」 over 「埋込深さ」 and 「引抜荷重」: ruled apart but for the name of the two.
    const strokes = [
      ...[100, 120, 160, 200].map((y) => line(50, y, 330, y)),
      ...[140, 180].map((y) => line(130, y, 330, y)),
      ...[50, 130, 230, 330].map((x) => line(x, 100, x, 200)),
    ];
    const runs = [
      text('呼び径', 55, 105),
      text('項目', 135, 105),
      text('M10', 235, 105),
      text('鋼製イン', 60, 125),
      text('サート金物', 60, 145),
      text('おねじ形メカ', 60, 165),
      text('ニカルアンカ', 60, 185),
      ...['埋込深さ', '引抜荷重', '埋込深さ', '引抜荷重'].map((word, n) => text(word, 135, 125 + 20 * n)),
      ...['28', '2,000', '45', '2,500'].map((figure, n) => text(figure, 235, 125 + 20 * n)),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!)).toEqual([
      ['呼び径', '項目', 'M10'],
      ['鋼製インサート金物', '埋込深さ', '28'],
      ['鋼製インサート金物', '引抜荷重', '2,000'],
      ['おねじ形メカニカルアンカ', '埋込深さ', '45'],
      ['おねじ形メカニカルアンカ', '引抜荷重', '2,500'],
    ]);
  });

  it('keeps notes beside several rows in one cell, though a line of them stands in each', () => {
    const strokes = [
      ...[100, 120, 160].map((y) => line(50, y, 500, y)),
      line(50, 140, 250, 140),
      ...[50, 150, 250, 500].map((x) => line(x, 100, x, 160)),
    ];
    const runs = [
      ...['名称', '記号', '記事'].map((word, n) => text(word, [55, 155, 255][n]!, 105)),
      text('スリット形', 55, 125),
      text('シャッター付き', 55, 145),
      text('GV', 155, 125),
      text('GVS', 155, 145),
      text('(ア) GVは垂直固定羽根とする。', 255, 125),
      text('(イ) 表示は、記号とする。', 255, 145),
    ];
    const [table] = find(strokes, runs);
    expect(rowsOf(table!)).toEqual([
      ['名称', '記号', '記事'],
      ['スリット形', 'GV', '(ア) GVは垂直固定羽根とする。 (イ) 表示は、記号とする。'],
      ['シャッター付き', 'GVS', '(ア) GVは垂直固定羽根とする。 (イ) 表示は、記号とする。'],
    ]);
  });

  it('takes names in the middle beside two lines of the other cells as one row with them', () => {
    // A row ruled off, wide apart: 「TED1」 and 「制御」 stand between the two lines of the cells beside them.
    const xs = [50, 100, 200, 300, 400, 500];
    const runs = [
      ...['記号', '適用', '検出範囲', '機能', '出力'].map((word, n) => text(word, xs[n]! + 5, 105)),
      text('TED1', 55, 138.9, 8),
      text('外気、', 105, 130.3, 9),
      text('ダクト用', 105, 146.3, 9),
      text('※', 205, 129.8),
      text('-20~50', 215, 145.8),
      text('制御又は計測', 305, 137.9),
      text('電流値又は', 405, 129.8),
      text('抵抗値', 415, 145.8),
      ...['TED2', 'ユニット形', '0~50', '制御又は計測', '抵抗値'].map((word, n) => text(word, xs[n]! + 5, 178)),
    ];
    const [table] = find(grid(xs, [100, 120, 165, 200]), runs);
    expect(rowsOf(table!)).toEqual([
      ['記号', '適用', '検出範囲', '機能', '出力'],
      ['TED1', '外気、ダクト用', '※ -20~50', '制御又は計測', '電流値又は抵抗値'],
      ['TED2', 'ユニット形', '0~50', '制御又は計測', '抵抗値'],
    ]);
  });

  it('does not part a row of sentences by their lines, whatever figures stand in them', () => {
    const cell = '(1) 評価を受けた測定器により、';
    const runs = [
      ...['項目', '方法', '回数'].map((word, n) => text(word, [55, 125, 305][n]!, 105)),
      text('塩化物量', 60, 125),
      // The figures in the sentences are runs of their own.
      text(cell, 125, 125),
      text('試験値は同一試料における', 125, 137),
      text('3', 250, 137),
      text('回の', 260, 137),
      text('測定の平均値とする。', 125, 149),
      text('種類が異なるごとに', 305, 125),
      text('1', 400, 125),
      text('日に', 305, 137),
      text('2', 328, 137),
      text('回以上とし、打', 336, 137),
      text('込みの当初に行う。', 305, 149),
    ];
    const [table] = find(grid([50, 120, 290, 410], [100, 120, 165]), runs);
    expect(rowsOf(table!)).toEqual([
      ['項目', '方法', '回数'],
      ['塩化物量', `${cell}試験値は同一試料における 3 回の測定の平均値とする。`, '種類が異なるごとに 1 日に 2 回以上とし、打込みの当初に行う。'],
    ]);
  });

  it('is not there where the rules do not make a grid: a box, a single row, a frame round the page', () => {
    const box = [line(50, 100, 350, 100), line(350, 100, 350, 200), line(350, 200, 50, 200), line(50, 200, 50, 100)];
    expect(find(box, [text('Note: all sizes are in millimetres.', 60, 110)])).toEqual([]);
    // A single row is at most the end of a table on the page before (see below).
    expect(find(grid(XS, [100, 120]), FRUIT.slice(0, 3)).map((table) => table.single)).toEqual([true]);
    // A frame with a title block: two cells in all, over the whole page.
    const frame = [
      line(20, 20, 575, 20),
      line(20, 780, 575, 780),
      line(20, 822, 575, 822),
      line(20, 20, 20, 822),
      line(575, 20, 575, 822),
      line(300, 780, 300, 822),
    ];
    const body = Array.from({ length: 30 }, (_, n) => text(`Line ${n + 1} of the text on this page.`, 40, 40 + 20 * n));
    expect(find(frame, [...body, text('Drawn by', 30, 790), text('Sheet 2', 310, 790)])).toEqual([]);
  });

  it('keeps a row ruled into cells at the top of a page apart, as maybe the end of a table before', () => {
    const row = [...grid(XS, [60, 80])];
    const runs = [text('Plums', 55, 65), text('8', 155, 65), text('9', 255, 65)];
    const [single] = find(row, runs);
    expect(single).toMatchObject({ single: true, rows: 1, caption: null });
    // Not below a table: there it is a box round a line.
    const below = find([...grid(XS, YS), ...grid(XS, [200, 220])], [...FRUIT, text('Plums', 55, 205), text('8', 155, 205)]);
    expect(below).toHaveLength(1);
    expect(below[0]!.single).toBeUndefined();
  });

  it('finds the tables of a page from the top down; the text between them is in neither', () => {
    const lower = YS.map((y) => y + 150);
    const runs = [...FRUIT, text('Between the two tables.', 50, 200), ...FRUIT.map((run) => ({ ...run, bbox: { ...run.bbox, y: run.bbox.y + 150 } }))];
    const tables = find([...grid(XS, lower), ...grid(XS, YS)], runs);
    expect(tables.map((table) => table.box.y)).toEqual([100, 250]);
    expect(tables[0]!.runs).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(tables[1]!.runs).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  it('takes the figures beside a table, in rules of their own on the same rows, as more of its columns', () => {
    // 3 months on the left with the names of the rows, 12 months on the right.
    const right = [360, 460, 560];
    const runs = [
      ...FRUIT,
      text('Year', 365, 105),
      text('Total', 465, 105),
      text('120', 365, 125),
      text('144', 465, 125),
      text('60', 365, 145),
      text('84', 465, 145),
    ];
    const tables = find([...grid(XS, YS), ...grid(right, YS)], runs);
    expect(tables).toHaveLength(1);
    expect(rowsOf(tables[0]!)).toEqual([
      ['Item', 'Old', 'New', 'Year', 'Total'],
      ['Apples', '10', '12', '120', '144'],
      ['Pears', '5', '7', '60', '84'],
    ]);
    expect(tables[0]!.box).toEqual({ x: 50, y: 100, width: 510, height: 60 });
    // Names of their own: two tables.
    const named = [...FRUIT, ...FRUIT.map((run) => ({ ...run, bbox: { ...run.bbox, x: run.bbox.x + 310 } }))];
    expect(find([...grid(XS, YS), ...grid(XS.map((x) => x + 310), YS)], named)).toHaveLength(2);
  });

  it('keeps the inner table where rules frame the page around it', () => {
    const frame = [line(20, 20, 575, 20), line(20, 822, 575, 822), line(20, 20, 20, 822), line(575, 20, 575, 822), line(20, 780, 575, 780), line(300, 780, 300, 822)];
    const tables = find([...frame, ...grid(XS, YS)], FRUIT);
    expect(tables).toHaveLength(1);
    expect(rowsOf(tables[0]!)).toEqual(FRUIT_ROWS);
  });

  it('finds the tables ruled against the frame of a drawing on their own, the drawing in none of them', () => {
    const A3 = { width: 1190, height: 842 };
    const frame = [line(28, 28, 1162, 28), line(28, 814, 1162, 814), line(28, 28, 28, 814), line(1162, 28, 1162, 814)];
    const titleBlock = [line(830, 694, 1162, 694), line(830, 734, 1162, 734), line(830, 774, 1162, 774), line(830, 694, 830, 814), line(1000, 734, 1000, 814)];
    const block = [text('Drawing office', 840, 706), text('Base', 840, 750), text('JG-01', 1010, 750), text('Rev. B', 840, 790)];
    // On the right rule of the frame, and in its upper right corner.
    for (const [right, top] of [
      [1162, 500],
      [1162, 28],
    ] as const) {
      const [dx, dy] = [right - 350, top - 100];
      const list = grid(XS.map((x) => x + dx), YS.map((y) => y + dy));
      const words = FRUIT.map((run) => ({ ...run, bbox: { ...run.bbox, x: run.bbox.x + dx, y: run.bbox.y + dy } }));
      const tables = findTables([...frame, ...titleBlock, ...list], [...block, ...words], 0, A3, params, true);
      const [fruit] = tables.filter((table) => rowsOf(table)[0]!.includes('Item'));
      expect(rowsOf(fruit!)).toEqual(FRUIT_ROWS);
      expect(fruit!.box).toEqual({ x: 50 + dx, y: top, width: 300, height: 60 });
      expect(fruit!.head).toBe(1);
      expect(tables.every((table) => table.box.width < 400)).toBe(true);
    }
  });

  it('finds the frame of a sheet where a table goes a little past it, and the table as it is ruled', () => {
    const A3 = { width: 1190, height: 842 };
    const frame = [line(28, 28, 1162, 28), line(28, 814, 1162, 814), line(28, 28, 28, 814), line(1162, 28, 1162, 814)];
    // Its last column ends ten points beyond the frame, which goes through it.
    const [dx, dy] = [1172 - 350, 332];
    const list = grid(XS.map((x) => x + dx), YS.map((y) => y + dy));
    const words = FRUIT.map((run) => ({ ...run, bbox: { ...run.bbox, x: run.bbox.x + dx, y: run.bbox.y + dy } }));
    const beam = [line(110, 212, 684, 212), line(110, 542, 684, 542), line(110, 212, 110, 542), line(684, 212, 684, 542)];
    const [fruit, ...others] = findTables([...frame, ...list, ...beam], [...words, text('Beam', 380, 370)], 0, A3, params, true);
    expect(others).toEqual([]);
    expect(rowsOf(fruit!)).toEqual(FRUIT_ROWS);
    expect(fruit!.box).toEqual({ x: 50 + dx, y: 100 + dy, width: 300, height: 60 });
  });

  it('finds the tables ruled against the frame of a sheet, however much text there is beside them', () => {
    const A3 = { width: 1190, height: 842 };
    const frame = [line(28, 28, 1162, 28), line(28, 814, 1162, 814), line(28, 28, 28, 814), line(1162, 28, 1162, 814)];
    // In the upper left corner of the frame; its own rules are the inner ones, that on its right and the one under it.
    const [dx, dy] = [28 - 50, 28 - 100];
    const list = grid(XS, YS).slice(1).filter((_, n) => n !== 3).map(({ pts, ...rest }) => ({ ...rest, pts: pts.map((v, n) => v + (n % 2 ? dy : dx)) }));
    const words = FRUIT.map((run) => ({ ...run, bbox: { ...run.bbox, x: run.bbox.x + dx, y: run.bbox.y + dy } }));
    const notes = Array.from({ length: 30 }, (_, n) => text('Notes on the works', 600, 60 + 20 * n));
    const [fruit, ...others] = findTables([...frame, ...list], [...words, ...notes], 0, A3, params, true);
    expect(others).toEqual([]);
    expect(rowsOf(fruit!)).toEqual(FRUIT_ROWS);
    expect(fruit!.box).toEqual({ x: 28, y: 28, width: 300, height: 60 });
  });

  it('finds a table nearly as large as the frame of its sheet, and the title block under it, as two', () => {
    const A3 = { width: 1190, height: 842 };
    const frame = [line(28, 28, 1162, 28), line(28, 814, 1162, 814), line(28, 28, 28, 814), line(1162, 28, 1162, 814)];
    // Its rules begin at the frame on the left and at the top; on the right and below it ends a little short of it.
    const [xs, ys] = [[28, 300, 600, 1153], Array.from({ length: 37 }, (_, n) => 28 + n * 20)];
    const rows = ys.slice(0, -1).flatMap((y, n) => [n === 0 ? 'Name' : `Post ${n}`, n === 0 ? 'Force' : `${n}.5`, n === 0 ? 'Fixing' : 'OK'].map((word, k) => text(word, xs[k]! + 10, y + 5)));
    const own = [...grid(xs, ys).slice(1)].filter(({ pts }) => pts[0] !== 28 || pts[2] !== 28);
    const block = [line(28, 760, 1162, 760), line(300, 760, 300, 814), line(700, 760, 700, 814), line(300, 787, 1162, 787)];
    const words = [text('Drawing office', 40, 780), text('Posts', 310, 768), text('S-05', 710, 768), text('1/100', 310, 795), text('Rev. B', 710, 795)];
    const tables = findTables([...frame, ...own, ...block], [...rows, ...words], 0, A3, params, true);
    expect(tables.map(({ rows: n, columns, box }) => [n, columns, box])).toEqual([
      [36, 3, { x: 28, y: 28, width: 1125, height: 720 }],
      [2, 3, { x: 28, y: 760, width: 1134, height: 54 }],
    ]);
    expect(tables[0]!.head).toBe(1);
    // Without a title block too: the strips between the table and the frame are none of its columns and rows.
    const [table, ...others] = findTables([...frame, ...own], rows, 0, A3, params, true);
    expect(others).toEqual([]);
    expect([table!.rows, table!.columns, table!.box]).toEqual([36, 3, tables[0]!.box]);
  });

  describe('tables of a sheet that stand on one another', () => {
    const LOADS = { xs: [50, 150, 250, 350, 500], ys: [180, 200, 220, 240, 260] };
    const loads = [
      ['Floor', 'Span', 'Load', 'Check'],
      ['2F', '3.64', '1.8', 'OK'],
      ['1F', '4.55', '2.4', 'OK'],
    ].flatMap((row, r) => row.map((word, c) => text(word, LOADS.xs[c]! + 5, 205 + 20 * r)));
    // Below its title, a row over the full width, the columns of the second table.
    const second = [...LOADS.ys.map((y) => line(50, y, 500, y)), line(50, 180, 50, 260), line(500, 180, 500, 260), ...LOADS.xs.slice(1, -1).map((x) => line(x, 200, x, 260))];
    const title = text('Table of loads', 55, 185);
    const widths = [50, 110, 170, 300];
    const first = (bottom: number) => grid(widths, [bottom - 80, bottom - 60, bottom - 40, bottom - 20, bottom]);
    const words = (bottom: number) =>
      [
        ['Post', 'Size', 'Fixing'],
        ['X1', '105', 'T'],
        ['X2', '120', 'H'],
        ['X3', '105', 'Z'],
      ].flatMap((row, r) => row.map((word, c) => text(word, widths[c]! + 5, bottom - 75 + 20 * r)));
    const read = (bottom: number) => findTables([...first(bottom), ...second], [...words(bottom), title, ...loads], 0, A4, params, true);

    it('are as many tables as where they stand apart', () => {
      const [a, b] = [read(170), read(179)];
      expect(a.map(rowsOf)).toEqual(b.map(rowsOf));
      expect(b).toHaveLength(2);
      expect(rowsOf(b[0]!)[1]).toEqual(['X1', '105', 'T']);
      expect(b[1]!.box).toMatchObject({ x: 50, width: 450 });
    });

    it('leave the title block under the lowest whole, whose rules hang on the line the table stands on', () => {
      const A3 = { width: 1190, height: 842 };
      const frame = [line(28, 28, 1162, 28), line(28, 814, 1162, 814), line(28, 28, 28, 814), line(1162, 28, 1162, 814)];
      const xs = [28, 300, 600, 1162];
      const list = (bottom: number) => {
        const ys = Array.from({ length: 31 }, (_, n) => bottom - 600 + n * 20);
        const cells = ys.slice(0, -1).flatMap((y, n) => [n === 0 ? 'Name' : `Post ${n}`, n === 0 ? 'Force' : `${n}.5`, n === 0 ? 'Fixing' : 'OK'].map((word, k) => text(word, xs[k]! + 10, y + 5)));
        return { rules: [...ys.map((y) => line(28, y, 1162, y)), line(300, ys[0]!, 300, bottom), line(600, ys[0]!, 600, bottom)], cells };
      };
      const block = [line(28, 760, 1162, 760), line(200, 760, 200, 814), line(28, 787, 200, 787), line(700, 760, 700, 814), line(700, 787, 1162, 787), line(900, 787, 900, 814)];
      const words = [text('Office', 40, 770), text('Osaka', 40, 795), text('House in Suita', 300, 780), text('Posts', 710, 768), text('S-05', 710, 795), text('1/100', 910, 795)];
      const read = (bottom: number) => {
        const { rules, cells } = list(bottom);
        return findTables([...frame, ...rules, ...block], [...cells, ...words], 0, A3, params, true).map((table) => [table.rows, table.columns, table.box.y]);
      };
      expect(read(740)).toEqual([
        [30, 3, 140],
        [2, 4, 760],
      ]);
      expect(read(760)).toEqual([
        [30, 3, 160],
        [2, 4, 760],
      ]);
    });

    it('are one where the rules down go on through the rule across, no side of a table that is open on the left and right', () => {
      // The names of the columns in two rows; under them a heading, which goes over some of the columns.
      const ys = [100, 117, 134, 151, 168, 185, 202];
      const paint = [...ys.map((y, n) => (n === 1 ? line(133, y, 412, y) : line(50, y, 465, y)))];
      paint.push(line(133, 100, 133, 202), line(412, 100, 412, 202));
      for (const x of [192, 317]) paint.push(line(x, 117, x, 134), line(x, 151, x, 202));
      paint.push(line(74, 151, 74, 202));
      const words = [
        ...[['Step', 55, 110], ['Paint', 250, 102], ['Amount', 420, 110], ['No.', 140, 120], ['Name', 200, 120], ['Kind', 325, 120], ['Primer', 55, 137], ['as in 18.3', 140, 137], ['none', 420, 137]],
        ...[['Sanding', 'P120', 'Paper', 'fine', 'none'], ['First coat', 'K 5659', 'Finish', 'Class 1', '0.14'], ['Last coat', 'K 5659', 'Finish', 'Class 2', '0.10']].flatMap((row, r) =>
          [String(r + 1), ...row].map((word, c) => [word, [55, 79, 140, 200, 325, 420][c]!, 154 + 17 * r]),
        ),
      ].map(([word, x, y]) => text(word as string, x as number, y as number));
      const [table, ...others] = findTables(paint, words, 0, A4, params, true);
      expect(others).toEqual([]);
      expect([table!.rows, table!.head, table!.box.y]).toEqual([6, 2, 100]);
      expect(rowsOf(table!)).toEqual(rowsOf(find(paint, words)[0]!));

      // The first of its columns in cells over two rows, the second parted from there on.
      const sleeves = [[100, 50], [117, 50], [134, 50], [151, 50], [168, 148], [185, 50], [202, 50], [219, 50]].map(([y, x]) => line(x!, y!, 420, y!));
      sleeves.push(line(148, 100, 148, 219), line(312, 151, 312, 185));
      const kinds = [
        ['Kind', 'Standard'],
        ['Steel', 'G 3452'],
        ['Vinyl', 'K 6741'],
        ['Plate', 'up to 200', '0.4 or more'],
        [null, 'up to 350', '0.6 or more'],
        ['Tube', 'as it comes'],
        ['Other', 'as drawn'],
      ].flatMap((row, r) => row.flatMap((word, c) => (word ? [text(word, [55, 153, 317][c]!, 103 + 17 * r)] : [])));
      expect(findTables(sleeves, kinds, 0, A4, params, true).map((one) => one.rows)).toEqual([7]);
    });

    it('are one where the columns go on below a row over the full width, or none of it is a list', () => {
      const ys = [100, 120, 140, 160, 180, 200, 220];
      const sections = [...ys.map((y) => line(50, y, 350, y)), line(50, 100, 50, 220), line(350, 100, 350, 220)];
      for (const x of [150, 250]) sections.push(line(x, 100, x, 140), line(x, 160, x, 220));
      const rows = [['Item', 'Old', 'New'], ['Pears', '5', '7'], ['Roots'], ['Beet', '3', '4'], ['Kale', '6', '6'], ['Leek', '1', '2']];
      const [whole, ...others] = findTables(sections, rows.flatMap((row, r) => row.map((word, c) => text(word, 55 + 100 * c, 105 + 20 * r))), 0, A4, params, true);
      expect(others).toEqual([]);
      expect(whole!.rows).toBe(6);
      // A form: each row has cells of its own.
      const form = [100, 120, 140, 160, 180].map((y) => line(50, y, 350, y));
      form.push(line(50, 100, 50, 180), line(350, 100, 350, 180), line(120, 100, 120, 120), line(200, 120, 200, 140), line(90, 140, 90, 160), line(280, 140, 280, 160), line(160, 160, 160, 180));
      const fields = [text('Name', 55, 105), text('Kim', 125, 105), text('Address', 55, 125), text('Osaka', 205, 125), text('No.', 55, 145), text('12', 95, 145), text('A', 285, 145), text('Date', 55, 165), text('May 1', 165, 165)];
      expect(findTables(form, fields, 0, A4, params, true).map((table) => table.rows)).toEqual([4]);
    });
  });

  describe('the title of a table of a sheet, ruled as its first row', () => {
    // 「荷重表」 and what its figures are in, over the full width; the names of the columns below.
    const [xs, ys] = [[50, 150, 250, 350], [100, 114, 134, 154]];
    const rules = [...ys.map((y) => line(50, y, 350, y)), line(50, 100, 50, 154), line(350, 100, 350, 154), line(150, 114, 150, 154), line(250, 114, 250, 154)];
    const names = ['階', '方向', '荷重'].map((word, c) => text(word, xs[c]! + 5, 119));
    const figures = ['2', 'X', '1.8'].map((word, c) => text(word, xs[c]! + 5, 139));
    const title = [text('荷重表', 55, 102), text('単位', 300, 102), text('kN', 326, 102)];
    const read = (strokes: VisibleStroke[], runs: TextRun[]) => findTables(strokes, runs, 0, A4, params, true);

    it('is its title, none of its rows; its rules are those of the table', () => {
      const [table, ...others] = read(rules, [...title, ...names, ...figures]);
      expect(others).toEqual([]);
      expect(rowsOf(table!)).toEqual([
        ['階', '方向', '荷重'],
        ['2', 'X', '1.8'],
      ]);
      expect([table!.head, table!.caption, table!.titled]).toEqual([1, '荷重表 単位 kN', true]);
      expect(table!.bounds).toEqual([114, 134, 154]);
      expect(table!.box).toEqual({ x: 50, y: 100, width: 300, height: 54 });
      // It is compared as other titles are: not with the cells.
      expect(table!.runs).toEqual([3, 4, 5, 6, 7, 8]);
      expect(table!.captionBox).toMatchObject({ x: 55, y: 102 });
      // In flowing text the first row of a table may be the rest of one that began on the page before.
      expect(find(rules, [...title, ...names, ...figures])[0]!.rows).toBe(3);
    });

    it('may be closed by the frame of the sheet', () => {
      const frame = [line(28, 86, 567, 86), line(28, 814, 567, 814), line(28, 86, 28, 814), line(567, 86, 567, 814)];
      // The table goes from side to side of the frame, its title between the names and the top of it.
      const own = [...[100, 120, 140].map((y) => line(28, y, 567, y)), line(200, 100, 200, 140), line(400, 100, 400, 140)];
      const words = [text('荷重表', 33, 88), ...['階', '方向', '荷重'].map((word, c) => text(word, [33, 205, 405][c]!, 105)), ...['2', 'X', '1.8'].map((word, c) => text(word, [33, 205, 405][c]!, 125))];
      const [table, ...others] = read([...frame, ...own], words);
      expect(others).toEqual([]);
      expect([table!.rows, table!.head, table!.caption, table!.titled]).toEqual([2, 1, '荷重表', true]);
      expect(table!.box).toEqual({ x: 28, y: 86, width: 539, height: 54 });
    });

    it('is not there where the title stands over the table: the first row says what the figures under it are of', () => {
      const period = [text('12ヵ月間', 180, 102), ...names, ...figures];
      const [table] = read(rules, [text('荷重表', 55, 86), ...period]);
      expect([table!.rows, table!.head, table!.caption, table!.titled]).toEqual([3, 2, '荷重表', undefined]);
      // A note of the unit over it is no title of its own.
      const [noted] = read(rules, [text('(単位:kN)', 290, 86), ...title, ...names, ...figures]);
      expect([noted!.rows, noted!.caption, noted!.unit, noted!.titled]).toEqual([2, '荷重表 単位 kN', '(単位:kN)', true]);
    });

    it('is none of the first of several tables side by side, one of them with the names of the rows of all', () => {
      const boxes = [[50, 150, 250], [262, 330, 400], [412, 480, 550]].map((at) => [...[100, 120, 140, 160, 180].map((y) => line(at[0]!, y, at[2]!, y)), line(at[0]!, 100, at[0]!, 180), line(at[2]!, 100, at[2]!, 180), line(at[1]!, 120, at[1]!, 180)]);
      const words = [
        ...[['日本', 130], ['北米', 320], ['欧州', 470]].map(([word, x]) => text(word as string, x as number, 105)),
        ...[['項目', 55], ['2019', 155], ['2018', 267], ['2019', 335], ['2018', 417], ['2019', 485]].map(([word, x]) => text(word as string, x as number, 125)),
        ...[['売上', '10', '7', '8', '3', '4'], ['利益', '2', '1', '2', '1', '1']].flatMap((row, r) => row.map((word, c) => text(word, [55, 155, 267, 335, 417, 485][c]!, 145 + 20 * r))),
      ];
      const [table, ...others] = read(boxes.flat(), words);
      expect(others).toEqual([]);
      expect(rowsOf(table!)).toEqual(rowsOf(find(boxes.flat(), words)[0]!));
      expect([table!.rows, table!.columns, table!.titled]).toEqual([4, 6, undefined]);
    });

    it('is not there where the first row is one of several over the full width, or says no name', () => {
      // 「1階」 and 「2階」: each over rows of its own.
      const floors = [100, 120, 140, 160, 180, 200];
      const parted = [...floors.map((y) => line(50, y, 350, y)), line(50, 100, 50, 200), line(350, 100, 350, 200), ...[150, 250].flatMap((x) => [line(x, 120, x, 140), line(x, 160, x, 200)])];
      const runs = [text('1階の柱', 55, 105), text('2階の柱', 55, 145), ...[125, 165, 185].flatMap((y) => ['P1', '105', 'OK'].map((word, c) => text(word, xs[c]! + 5, y)))];
      expect(read(parted, runs)[0]).toMatchObject({ rows: 5, caption: null });
      expect(read(rules, [text('6t', 55, 102), ...names, ...figures])[0]).toMatchObject({ rows: 3, caption: null });
    });
  });

  it('keeps a table as large as its sheet as it is, in a sheet of a drawing too', () => {
    const xs = [28, 300, 560];
    const ys = Array.from({ length: 24 }, (_, n) => 28 + n * 34);
    const words = ys.slice(0, -1).flatMap((y, n) => [text(n === 0 ? 'Room' : `Room ${n}`, 40, y + 10), text(n === 0 ? 'Floor' : 'Vinyl', 310, y + 10)]);
    const [table, ...others] = findTables(grid(xs, ys), words, 0, A4, params, true);
    expect(others).toEqual([]);
    expect(table!.rows).toBe(23);
    expect(table).toEqual(find(grid(xs, ys), words)[0]);
  });

  it('takes the line right above a table as its title, with a note of the unit beside it', () => {
    const titled = [text('表1 材料表', 50, 82), text('(単位:m)', 300, 88), ...FRUIT];
    const [table] = find(grid(XS, YS), titled);
    expect(table!.caption).toBe('表1 材料表 (単位:m)');
    expect(table!.runs).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // Where the two are: from the one to the other.
    const [title, unit] = [titled[0]!.bbox, titled[1]!.bbox];
    expect(table!.captionBox).toEqual({ x: 50, y: 82, width: unit.x + unit.width - 50, height: 88 + unit.height - 82 });
    expect(title.x).toBe(50);
    // Further up, it is the end of the paragraph before.
    const [alone] = find(grid(XS, YS), [text('The figures are as follows.', 50, 50), ...FRUIT]);
    expect([alone!.caption, alone!.captionBox]).toEqual([null, null]);
    // Figures are no title; a year in one is.
    const [figures] = find(grid(XS, YS), [text('291.30 円 + 17.76 円', 50, 88), ...FRUIT]);
    expect([figures!.caption, figures!.captionBox]).toEqual([null, null]);
    expect(find(grid(XS, YS), [text('2014年度損益状況', 50, 88), ...FRUIT])[0]!.caption).toBe('2014年度損益状況');
  });

  it('takes the number of a title with it, though that stands out to the left of the table', () => {
    const numbered = (number: TextRun) => find(grid(XS, YS), [number, text('ボルトの規格', 52, 88), ...FRUIT])[0]!;
    const table = numbered(text('(h)', 28, 88));
    expect(table.caption).toBe('(h) ボルトの規格');
    expect(table.captionBox).toMatchObject({ x: 28, y: 88 });
    // Under the title the unit alone; the number is that of the title.
    const [unit] = find(grid(XS, YS), [text('(h)', 28, 74), text('ボルトの規格', 52, 74), text('(単位:mm)', 300, 88), ...FRUIT]);
    expect(unit!.caption).toBe('(h) ボルトの規格 (単位:mm)');
    // Further off, on another line, or no number: of something else.
    expect(numbered(text('(h)', -20, 88)).caption).toBe('ボルトの規格');
    expect(numbered(text('(h)', 28, 98)).caption).toBe('ボルトの規格');
    expect(numbered(text('W1', 28, 88)).caption).toBe('ボルトの規格');
    expect(numbered(text('(mm)', 20, 88)).caption).toBe('ボルトの規格');
  });

  it('takes nothing of a drawing above a table for its title: a size, a level, text up the page', () => {
    const over = (...runs: TextRun[]) => {
      const [table] = find(grid(XS, YS), [...runs, ...FRUIT]);
      return [table!.caption, table!.unit];
    };
    for (const label of ['6t', 'G.L', 'A×B  A×B', 'R=1.6±0.8mm', 't1', '3F']) expect(over(text(label, 50, 88))).toEqual([null, null]);
    expect(over({ ...text('据付け寸法', 50, 88), angle: 90 })).toEqual([null, null]);
    for (const title of ['表1', '図 3', 'Table 2', 'Bolts']) expect(over(text(title, 50, 88))[0]).toBe(title);
    expect(over(text('材', 50, 88), text('料', 90, 88), text('表', 130, 88))[0]).toBe('材料表');
    // What the figures are in, in brackets alone.
    for (const unit of ['(億円)', '（千台）', '[mm]', '(US$)']) expect(over(text(unit, 300, 88))).toEqual([null, unit]);
    expect(over(text('2014年度損益状況', 50, 75), text('(億円)', 300, 88))).toEqual(['2014年度損益状況 (億円)', null]);
  });

  it('keeps the unit of a table where its title does not have it: a note alone above it, or one in the cell over its names', () => {
    // Alone above it: no title (the table may go on from the page before), but the unit of its figures.
    const [above] = find(grid(XS, YS), [text('(単位:百万円)', 300, 88), ...FRUIT]);
    expect(above!.caption).toBeNull();
    expect(above!.unit).toBe('(単位:百万円)');
    expect(titleOf(above!)).toBe('(単位:百万円)');
    expect(above!.captionBox).toMatchObject({ x: 300, y: 88 });
    // In the cell over the names, under a line of its own.
    const [corner] = find(grid(XS, YS), [text('表2 損益', 50, 88), text('科目 (単位:億円)', 55, 105), ...FRUIT.slice(1)]);
    expect(corner!.caption).toBe('表2 損益');
    expect(corner!.unit).toBe('(単位:億円)');
    expect(titleOf(corner!)).toBe('表2 損益 (単位:億円)');
    // The one in the table is not above it.
    expect(corner!.captionBox).toMatchObject({ x: 50, y: 88 });
    // Beside the title, it is in the title already.
    // A title that begins with the word is one all the same.
    const [prices] = find(grid(XS, YS), [text('Unit prices 2026', 50, 88), ...FRUIT]);
    expect([prices!.caption, prices!.unit]).toEqual(['Unit prices 2026', null]);
    const [euros] = find(grid(XS, YS), [text('Prices', 50, 78), text('(Unit: EUR)', 300, 88), ...FRUIT]);
    expect(euros!.caption).toBe('Prices (Unit: EUR)');
    const [titled] = find(grid(XS, YS), [text('表1 材料表', 50, 82), text('(単位:m)', 300, 88), ...FRUIT]);
    expect(titled!.unit).toBeNull();
    expect(titleOf(titled!)).toBe('表1 材料表 (単位:m)');
    expect(titleOf(find(grid(XS, YS), FRUIT)[0]!)).toBeNull();
  });
});

describe('the header of a table', () => {
  const headOf = (rows: string[][]) => {
    const xs = Array.from({ length: rows[0]!.length + 1 }, (_, n) => 50 + 100 * n);
    const ys = rows.map((_, n) => 100 + 20 * n);
    const runs = rows.flatMap((row, r) => row.map((value, c) => text(value, xs[c]! + 5, ys[r]! + 5)));
    return find(grid(xs, [...ys, 100 + 20 * rows.length]), runs)[0]!.head;
  };

  it('is the rows above the first row of figures', () => {
    expect(headOf([['Item', 'Old', 'New'], ['', 'kg', 'kg'], ['Apples', '10', '1,200'], ['Pears', '△5', '7.5%']])).toBe(2);
  });

  it('may be years', () => {
    expect(headOf([['', '2013', '2014'], ['Sales', '1,000', '1,200']])).toBe(1);
  });

  it('is the first row of a table of words', () => {
    expect(headOf([['Name', 'Role', 'Notes'], ['Smith', 'Chair', 'Since May'], ['Jones', 'Member', '—']])).toBe(1);
  });

  it('is nothing where the first row holds figures already', () => {
    expect(headOf([['Apples', '10', '12'], ['Pears', '5', '7']])).toBe(0);
  });

  it('is the sizes along the top, where sizes go down the side as well', () => {
    // How far apart two valves stand, by the size of each.
    const sizes = [
      ['Size of valve', '20', '25', '32', '40'],
      ['20', '190', '', '', ''],
      ['25', '195', '200', '', ''],
      ['32', '200', '205', '210', ''],
      ['40', '240', '245', '255', '295'],
    ];
    expect(headOf(sizes)).toBe(1);
    // Sales that grow from year to year are figures like the others below them.
    expect(headOf([['Sales', '1,000', '1,200', '1,450'], ['Costs', '900', '950', '990'], ['Profit', '100', '250', '460'], ['Tax', '30', '75', '138']])).toBe(0);
    // Sizes down the side only: the first row is one of them.
    expect(headOf([['20', '190', '210', '205'], ['25', '195', '200', '190'], ['32', '200', '205', '210'], ['40', '240', '245', '255']])).toBe(0);
  });

  it('goes on over a row that names the column of names, above figures', () => {
    const rows = [
      ['', '3 months', '3 months'],
      ['Business', '2013 actual', '2014 actual'],
      ['Total', '3,097,246', '3,353,728'],
      ['Japan', '620,175', '498,802'],
    ];
    expect(headOf(rows)).toBe(2);
  });

  it('ends above a row with a figure of its own, though the row is mostly words', () => {
    // A list of parts: how many there are of each is the only figure, up to a size that is one as well.
    const parts = [
      ['Name', 'Size', 'Steel', 'Pieces'],
      ['Base plate', 'PL-12', 'Q235B', '2'],
      ['Rib', 'PL-10', 'Q235B', '16'],
      ['Washer', '20', 'HV200', '8'],
    ];
    expect(headOf(parts)).toBe(1);
  });

  it('ends above a row that is numbered', () => {
    const parts = [
      ['No.', 'Name', 'Size', 'Pieces'],
      ['1', 'Base plate', 'PL-12', '2 pcs'],
      ['2', 'Rib', 'PL-10', '16 pcs'],
      ['3', '—', '20', '8'],
    ];
    expect(headOf(parts)).toBe(1);
  });

  it('goes as far down as the cell over the names of the rows, whatever numbers the columns have', () => {
    // 「機器名」 over three rows, beside it 「適用例」 over 「(1)」 and 「(2)」 over 「ア」 and 「イ」.
    const strokes = [
      ...[100, 145, 160, 175].map((y) => line(50, y, 350, y)),
      ...[115, 130].map((y) => line(150, y, 350, y)),
      ...[50, 150, 350].map((x) => line(x, 100, x, 175)),
      line(250, 115, 250, 175),
    ];
    const runs = [
      text('機器名', 55, 117),
      text('適用例', 230, 102),
      text('(1)', 190, 117),
      text('(2)', 290, 117),
      text('ア', 190, 132),
      text('イ', 290, 132),
      ...['送風機', '冷却塔'].flatMap((name, n) => [text(name, 55, 147 + 15 * n), text('○', 190, 147 + 15 * n), text('×', 290, 147 + 15 * n)]),
    ];
    const [table] = find(strokes, runs);
    expect(table!.head).toBe(3);
  });

  it('ends above a row that says one thing for all the columns', () => {
    const strokes = [
      ...[100, 120, 140, 160, 180].map((y) => line(50, y, 350, y)),
      ...[50, 150, 350].map((x) => line(x, 100, x, 180)),
      line(250, 100, 250, 120),
      line(250, 140, 250, 180),
    ];
    const runs = [
      ...['記号', '容量', 'L'].map((word, n) => text(word, XS[n]! + 5, 105)),
      text('WTS-2~15', 55, 125),
      text('(1)に同じ', 230, 125),
      ...['WTS-20', '20,000', '4,500'].map((word, n) => text(word, XS[n]! + 5, 145)),
      ...['WTS-25', '25,000', '5,000'].map((word, n) => text(word, XS[n]! + 5, 165)),
    ];
    const [table] = find(strokes, runs);
    expect(table!.head).toBe(1);
  });

  it('ends where a row has a name of its own, though it has no figures yet', () => {
    // 「種別」 over two rows; rows to be filled in below it.
    const strokes = [
      ...[100, 130, 145, 160, 175].map((y) => line(50, y, 350, y)),
      line(250, 115, 350, 115),
      ...[50, 150, 350].map((x) => line(x, 100, x, 175)),
      line(250, 100, 250, 175),
      line(300, 115, 300, 175),
    ];
    const runs = [
      text('種別', 55, 110),
      text('護岸勾配', 260, 102),
      text('1:0.5', 255, 117),
      text('1:1.0', 305, 117),
      text('W ( )', 55, 132),
      text('コンクリート', 55, 147),
      text('型枠', 55, 162),
      text('10.0', 255, 162),
      text('10.0', 305, 162),
    ];
    expect(find(strokes, runs)[0]!.head).toBe(2);
  });
});
