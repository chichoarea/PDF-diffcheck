import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { cellAt, findTables, type Table, type TextRun } from './grid';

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

  it('takes the line right above a table as its title, with a note of the unit beside it', () => {
    const titled = [text('表1 材料表', 50, 82), text('(単位:m)', 300, 88), ...FRUIT];
    const [table] = find(grid(XS, YS), titled);
    expect(table!.caption).toBe('表1 材料表 (単位:m)');
    expect(table!.runs).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // Further up, it is the end of the paragraph before.
    expect(find(grid(XS, YS), [text('The figures are as follows.', 50, 50), ...FRUIT])[0]!.caption).toBeNull();
    // Figures are no title; a year in one is.
    expect(find(grid(XS, YS), [text('291.30 円 + 17.76 円', 50, 88), ...FRUIT])[0]!.caption).toBeNull();
    expect(find(grid(XS, YS), [text('2014年度損益状況', 50, 88), ...FRUIT])[0]!.caption).toBe('2014年度損益状況');
  });
});

describe('the header of a table', () => {
  const headOf = (rows: string[][]) => {
    const ys = rows.map((_, n) => 100 + 20 * n);
    const runs = rows.flatMap((row, r) => row.map((value, c) => text(value, XS[c]! + 5, ys[r]! + 5)));
    return find(grid(XS, [...ys, 100 + 20 * rows.length]), runs)[0]!.head;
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

  it('goes on over a row that names the column of names, above figures', () => {
    const rows = [
      ['', '3 months', '3 months'],
      ['Business', '2013 actual', '2014 actual'],
      ['Total', '3,097,246', '3,353,728'],
      ['Japan', '620,175', '498,802'],
    ];
    expect(headOf(rows)).toBe(2);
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
