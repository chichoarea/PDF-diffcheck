import { describe, expect, it } from 'vitest';
import type { Rect } from '../geometry';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { findTables, type TextRun } from './grid';
import { namedTables, placeOf } from './place';

/** A cell of a table to draw: at row r, column c, over `rows` × `columns` places. */
interface Drawn {
  r: number;
  c: number;
  rows?: number;
  columns?: number;
  text: string;
}

const line = (x0: number, y0: number, x1: number, y1: number): VisibleStroke => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width: 0.5,
  color: '#000000',
});

const widthOf = (text: string) => [...text].reduce((w, ch) => w + (/[　-鿿]/u.test(ch) ? 10 : 5), 0);

/** Where the text of a cell is drawn: 5 points in from its top left. */
const boxOf = (cell: Drawn): Rect => ({ x: 55 + 100 * cell.c, y: 105 + 20 * cell.r, width: widthOf(cell.text), height: 10 });

/** A table drawn cell by cell, 100 points a column and 20 a row, from (50, 100); its title above it. */
function tablesOf(cells: Drawn[], caption?: string) {
  const strokes: VisibleStroke[] = [];
  const runs: TextRun[] = [];
  for (const cell of cells) {
    const [x0, y0] = [50 + 100 * cell.c, 100 + 20 * cell.r];
    const [x1, y1] = [x0 + 100 * (cell.columns ?? 1), y0 + 20 * (cell.rows ?? 1)];
    strokes.push(line(x0, y0, x1, y0), line(x1, y0, x1, y1), line(x0, y1, x1, y1), line(x0, y0, x0, y1));
    if (cell.text !== '') runs.push({ text: cell.text, bbox: boxOf(cell), angle: 0, size: 10 });
  }
  if (caption) runs.push({ text: caption, bbox: { x: 50, y: 84, width: widthOf(caption), height: 10 }, angle: 0, size: 10 });
  return findTables(strokes, runs, 0, { width: 842, height: 595 }, DEFAULT_PARAMS.tables);
}

/** Row after row of single cells, from column 0. */
const rows = (...texts: string[][]): Drawn[] => texts.flatMap((row, r) => row.map((text, c) => ({ r, c, text })));

// A table of quantities on a drawing: what each type of block takes.
const QUANTITIES = rows(
  ['種別', 'コンクリート量 V', '型枠面積 A'],
  ['71 A 1', '0.39', '1.31'],
  ['71 B 1', '0.36', '1.25'],
);
const at = (cells: Drawn[], text: string) => boxOf(cells.find((cell) => cell.text === text)!);

describe('placeOf', () => {
  it('names a text in a cell of a table by its row and its column, one in the header by its column', () => {
    const named = namedTables(tablesOf(QUANTITIES, '数量表'));
    expect(named).toHaveLength(1);
    expect(placeOf(named, at(QUANTITIES, '0.36'))).toEqual({
      caption: '数量表',
      part: 'cell',
      row: ['71 B 1'],
      column: ['コンクリート量 V'],
      short: ['コンクリート量 V'],
    });
    expect(placeOf(named, at(QUANTITIES, '型枠面積 A'))).toEqual({
      caption: '数量表',
      part: 'head',
      row: [],
      column: ['型枠面積 A'],
    });
  });

  it('names the table by its title and the unit of its figures, from the cell over its names', () => {
    const cells = rows(['(単位:m3)', 'コンクリート量 V', '型枠面積 A'], ['71 A 1', '0.39', '1.31'], ['71 B 1', '0.36', '1.25']);
    const named = namedTables(tablesOf(cells, '数量表'));
    expect(placeOf(named, at(cells, '0.36'))).toMatchObject({ caption: '数量表 (単位:m3)', row: ['71 B 1'] });
  });

  it('takes the names that the rows or the columns of a cell over several have in common', () => {
    const cells: Drawn[] = [
      { r: 0, c: 0, rows: 2, text: '種別' },
      { r: 0, c: 1, columns: 2, text: 'ブロック' },
      { r: 1, c: 1, text: '118型' },
      { r: 1, c: 2, text: '218型' },
      { r: 2, c: 0, text: 'コンクリート' },
      { r: 2, c: 1, columns: 2, text: '3.09' },
      { r: 3, c: 0, text: '鉄筋' },
      { r: 3, c: 1, text: '12.6' },
      { r: 3, c: 2, text: '15.3' },
    ];
    const named = namedTables(tablesOf(cells));
    expect(placeOf(named, at(cells, '3.09'))).toEqual({ caption: null, part: 'cell', row: ['コンクリート'], column: ['ブロック'], short: ['ブロック'] });
    expect(placeOf(named, at(cells, '15.3'))).toMatchObject({ row: ['鉄筋'], column: ['ブロック', '218型'] });
    expect(placeOf(named, at(cells, 'ブロック'))).toMatchObject({ part: 'head', column: ['ブロック'] });
  });

  it('names a text by the row of its own list, where two stand side by side in one table', () => {
    // How heavy each part may be, for the bolts of one size on the left and of the next on the right.
    const cells = rows(
      ['部材', '250 kg', '部材', '375 kg'],
      ['梁', '1,000', '柱', '1,500'],
      ['壁', '1,200', '床', '900'],
      ['屋根', '700', '基礎', '2,100'],
    );
    const named = namedTables(tablesOf(cells));
    expect(placeOf(named, at(cells, '900'))).toMatchObject({ row: ['床'], column: ['375 kg'] });
    expect(placeOf(named, at(cells, '1,200'))).toMatchObject({ row: ['壁'], column: ['250 kg'] });
  });

  it('names a text in one of the halves of a long list, set side by side under the same names', () => {
    // Each name is there twice, and one over two columns of each half.
    const halves = rows(['柱', '計算', '計算', '判定', '柱', '計算', '計算', '判定'], ['A1', '0.5×2', '1.0', 'OK', 'C1', '0.8×2', '1.6', 'OK'], ['B1', '0.4×2', '0.8', 'OK', 'D1', '0.7×2', '1.4', 'NG']);
    const named = namedTables(tablesOf(halves));
    expect(named).toHaveLength(1);
    expect(placeOf(named, at(halves, 'NG'))).toMatchObject({ row: ['D1'], column: ['判定'] });
  });

  it('names a text by its row alone, where words name the rows and nothing the columns', () => {
    const cells = rows(['管径', '40', '50', '65'], ['質量', '10', '15', '20'], ['保温有', '15', '19', '24']);
    const named = namedTables(tablesOf(cells, '配管質量表'));
    expect(placeOf(named, at(cells, '24'))).toEqual({ caption: '配管質量表', part: 'cell', row: ['保温有'], column: [] });
  });

  it('names a text by the two sizes it stands under and beside, in a table of one against the other', () => {
    const cells = rows(
      ['弁の呼び径', '20', '25', '32'],
      ['20', '190', '', ''],
      ['25', '195', '201', ''],
      ['32', '202', '205', '210'],
    );
    const named = namedTables(tablesOf(cells));
    expect(placeOf(named, at(cells, '205'))).toMatchObject({ row: ['32'], column: ['25'] });
  });

  it('names what is in a table of symbols, with little text in it but a name over every column', () => {
    const names = ['仕切弁', '逆止弁', '玉形弁', '電磁弁', '安全弁'];
    const cells = rows(['名称', '平面', '系統', '備考'], ...names.map((name) => [name, '', '', name === '玉形弁' ? '自動' : '']));
    const named = namedTables(tablesOf(cells, '記号'));
    expect(placeOf(named, at(cells, '自動'))).toMatchObject({ caption: '記号', row: ['玉形弁'], column: ['備考'] });
  });

  it('says nothing of a text outside the tables, or over two cells', () => {
    const named = namedTables(tablesOf(QUANTITIES));
    expect(placeOf(named, { x: 400, y: 125, width: 20, height: 10 })).toBeNull();
    expect(placeOf(named, { x: 130, y: 125, width: 50, height: 10 })).toBeNull();
  });

  it('names nothing by a grid of a drawing: figures over its columns, or hardly any text in it', () => {
    // Dimensions of a drawing that its lines box in.
    const figures = rows(['', '275', '275'], ['28', '30', '45'], ['175', '28', '60']);
    // Words over its columns, and nothing under most of them.
    const empty = rows(['管種', '内径', '外径'], ['', '', ''], ['', '', '30']);
    // The same word over every column: no column told from another.
    const same = rows(['', 'r=170', 'r=170'], ['28', '30', '45'], ['175', '28', '60']);
    // One name beside three rows of dimensions, not a name for each.
    const one: Drawn[] = [
      { r: 0, c: 0, rows: 3, text: '注油口' },
      ...[0, 1, 2].flatMap((r) => [{ r, c: 1, text: '360' }, { r, c: 2, text: '192' }]),
      ...['200', '360', '192'].map((text, c) => ({ r: 3, c, text })),
    ];
    for (const grid of [figures, empty, same, one]) {
      const tables = tablesOf(grid);
      expect(tables).toHaveLength(1);
      expect(namedTables(tables)).toEqual([]);
    }
  });

  it('names nothing in one row of labels and what they say, under another', () => {
    // 「質量」 is what 「109.7kg」 is, not 「載荷重」 or 「0.4MPa」.
    expect(namedTables(tablesOf(rows(['材質', 'FCD700', '内圧', '0.4MPa'], ['載荷重', 'T-25', '質量', '109.7kg'])))).toEqual([]);
  });
});
