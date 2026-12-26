import { describe, expect, it } from 'vitest';
import type { RawText } from '../engine';
import { IDENTITY } from '../geometry';
import { DEFAULT_PARAMS } from '../params';
import { uniform } from '../registration';
import type { VisibleStroke } from '../visibility';
import type { StrokeChange } from '../diffStrokes';
import { normalizeStrokes, type StrokeEntity } from '../strokes';
import { compareSheetTables, isRuleOf, linesBeside, linesOfTables, readSheets, tablesOfSheets, textBeside, untold, type Sheet, type SheetItem } from './sheet';

const params = DEFAULT_PARAMS;

const widthOf = (text: string, size: number) => [...text].reduce((w, ch) => w + (/[　-鿿]/u.test(ch) ? size : size / 2), 0);

/** A text whose box starts at (x, top). */
const raw = (str: string, x: number, top: number, size = 10): RawText => ({
  str,
  x,
  y: top + 0.8 * size,
  bbox: { x, y: top, width: widthOf(str, size), height: size },
  angle: 0,
  size,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
});

const line = (x0: number, y0: number, x1: number, y1: number): VisibleStroke => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width: 0.5,
  color: '#000000',
});

interface Drawn {
  rows: string[][];
  x?: number;
  top?: number;
  /** How wide its columns are: 80 points each, if not given. */
  widths?: number[];
  /** How large its text is. */
  size?: number;
}

/** Tables ruled all over on a sheet, 20 points a row, the text of each cell 5 points in; and other text beside them. */
function sheet(tables: Drawn[], texts: RawText[] = [], strokes: VisibleStroke[] = []): Sheet {
  const out: Sheet = { page: 0, size: { width: 842, height: 595 }, texts: [...texts], strokes: [...strokes] };
  const [all, lines] = [out.texts as RawText[], out.strokes as VisibleStroke[]];
  for (const { rows, x = 50, top = 100, widths = rows[0]!.map(() => 80), size = 10 } of tables) {
    const xs = [x];
    for (const width of widths) xs.push(xs.at(-1)! + width);
    const ys = Array.from({ length: rows.length + 1 }, (_, n) => top + 20 * n);
    lines.push(...ys.map((y) => line(xs[0]!, y, xs.at(-1)!, y)), ...xs.map((at) => line(at, ys[0]!, at, ys.at(-1)!)));
    rows.forEach((row, r) =>
      row.forEach((text, c) => {
        if (text !== '') all.push(raw(text, xs[c]! + 5, ys[r]! + 5, size));
      }),
    );
  }
  return out;
}

const compare = (older: Sheet, newer: Sheet, registration = uniform(IDENTITY)) => {
  const read = readSheets(older, newer, params);
  const tables = tablesOfSheets(read, registration, params);
  return { read, tables, ...compareSheetTables(tables, read.sheets.old.sheet, read.sheets.new.sheet, registration, params) };
};

/** An item as one line: what it is, where, and its values. */
const said = (item: SheetItem) =>
  [
    `${item.table?.part ?? item.target} ${item.kind}`,
    item.table?.row.join('›') || null,
    ...(item.table?.part === 'table' ? [] : (item.parts ?? [item]).map((part) => `${part.oldValue} → ${part.newValue}`)),
  ]
    .filter((text) => text !== null)
    .join(' ');

// The pumps of a sheet: what each is for and what it does.
const PUMPS = [
  ['記号', '用途', '揚程', '備考'],
  ['P-1', '給水', '20', '自動'],
  ['P-2', '排水', '15', '手動'],
  ['P-3', '冷却水', '32', '自動'],
];
const without = (rows: string[][], column: number) => rows.map((row) => row.filter((_, n) => n !== column));

describe('the tables of two sheets', () => {
  it('says nothing of a table that is the same, and lets its text go', () => {
    const [older, newer] = [sheet([{ rows: PUMPS }]), sheet([{ rows: PUMPS }])];
    const { tables, items, rects, same } = compare(older, newer);
    expect(items).toEqual([]);
    expect(tables.aside.old.size).toBe(16);
    expect(tables.aside.new.size).toBe(16);
    // Every text is where it was: the pictures there are compared as they are.
    expect(rects).toEqual([]);
    expect(same).toHaveLength(16);
  });

  it('compares by the names of rows and columns, not by where a cell lies', () => {
    // The use of the pumps gone, the head of one changed: the figures now lie where the uses were.
    const newer = without(PUMPS, 1);
    newer[2]![1] = '18';
    const { items, tables } = compare(sheet([{ rows: PUMPS }]), sheet([{ rows: newer }]));
    expect(items.map(said)).toEqual(['column removed 給水 → null 排水 → null 冷却水 → null', 'cell changed P-2 15 → 18']);
    expect(tables.named).toEqual({ old: [], new: [] });
    const [column, cell] = items;
    expect(column).toMatchObject({ target: 'table', newBox: null, table: { column: ['用途'] } });
    // Where the column was, and where it would stand now.
    // With its heading, as it is read; and a line where it stood, as high as the table.
    expect(column!.oldBox).toEqual({ x: 130, y: 100, width: 80, height: 80 });
    expect(column!.newSpans).toEqual([{ page: 0, box: { x: 130, y: 100, width: 0, height: 80 } }]);
    expect(cell).toMatchObject({ oldBox: { x: 210, y: 140 }, newBox: { x: 130, y: 140 } });
  });

  it('compares a text that goes over several cells cell by cell, cut where the rules stand', () => {
    // As a CAD program writes a row: one text for three cells, spaces between the values.
    const over = (top: number, values: string[]): RawText => {
      const str = values.map((value) => value.padEnd(16)).join('').trimEnd();
      return { ...raw(str, 135, top), edges: Array.from({ length: str.length + 1 }, (_, n) => n / str.length) };
    };
    const names = [['柱', '出隅', '入隅', 'N'], ['X1Y1', '', '', ''], ['X2Y1', '', '', '']];
    const posts = (rows: string[][]) => sheet([{ rows: names }], rows.map((values, n) => over(125 + 20 * n, values)));
    const { items, tables } = compare(posts([['x', '-', '-1.60'], ['-', 'x', '0.40']]), posts([['-', 'x', '-0.60'], ['-', 'x', '0.40']]));
    expect(items.map(said)).toEqual(['cell changed X1Y1 x → - - → x -1.60 → -0.60']);
    expect(items[0]).toMatchObject({ oldBox: { x: 130, y: 120, width: 240, height: 20 }, newBox: { x: 130, y: 120, width: 240, height: 20 } });
    // None of it is compared by its place as well.
    expect([tables.aside.old.size, tables.aside.new.size]).toEqual([12, 12]);
  });

  it('gives a row put in as one item, and does not say that those below it moved', () => {
    const newer = [...PUMPS.slice(0, 2), ['P-1A', '雨水', '9', '自動'], ...PUMPS.slice(2)];
    const { items, rects, ruledAnew } = compare(sheet([{ rows: PUMPS }]), sheet([{ rows: newer }]));
    expect(items.map(said)).toEqual(['row added P-1A null → P-1A null → 雨水 null → 9 null → 自動']);
    // The two rows below it, where they were and where they are, and the new one: not to be found again in the pictures.
    expect(rects).toHaveLength(8 + 8 + 4);
    expect(ruledAnew).toHaveLength(1);
  });

  it('puts the cells of a row that changed together, and marks an empty column taken out', () => {
    const older = PUMPS.map((row) => [...row, '']);
    older[0]![4] = '検印';
    const newer = PUMPS.map((row) => [...row]);
    newer[2]![1] = '雑排水';
    newer[2]![3] = '自動';
    const { items } = compare(sheet([{ rows: older }]), sheet([{ rows: newer }]));
    expect(items.map(said)).toEqual(['column removed null → null', 'cell changed P-2 排水 → 雑排水 手動 → 自動']);
    const [column, row] = items;
    expect(column).toMatchObject({ table: { column: ['検印'] }, oldBox: { x: 370, y: 100, width: 80, height: 80 }, newBox: null });
    // From the first of the cells to the last; each of them on its own in the spans.
    expect(row).toMatchObject({ count: 2, newBox: { x: 130, y: 140, width: 240, height: 20 } });
    expect(row!.newSpans!.map((span) => span.box.x)).toEqual([130, 290]);
  });

  it('says once that a table moved or was ruled otherwise, whatever it holds', () => {
    const moved = compare(sheet([{ rows: PUMPS }]), sheet([{ rows: PUMPS, x: 300, top: 250 }]));
    expect(moved.items.map(said)).toEqual(['table moved']);
    expect(moved.items[0]).toMatchObject({
      target: 'table',
      oldBox: { x: 50, y: 100, width: 320, height: 80 },
      newBox: { x: 300, y: 250, width: 320, height: 80 },
    });
    expect(moved.items[0]!.newValue!.split('\n')[1]).toBe('P-1 | 給水 | 20 | 自動');
    // Its columns set wider or narrower.
    const anew = compare(sheet([{ rows: PUMPS }]), sheet([{ rows: PUMPS, widths: [60, 100, 80, 90] }]));
    expect(anew.items.map(said)).toEqual(['table moved']);
    expect(anew.ruledAnew).toHaveLength(1);
    // Moved and a cell changed: both.
    const other = PUMPS.map((row) => [...row]);
    other[1]![2] = '22';
    expect(compare(sheet([{ rows: PUMPS }]), sheet([{ rows: other, top: 250 }])).items.map(said)).toEqual(['cell changed P-1 20 → 22', 'table moved']);
  });

  it('tells a table that moved from one that is laid out otherwise', () => {
    const relaid = (older: Drawn, newer: Drawn, registration = uniform(IDENTITY)) =>
      compare(sheet([older]), sheet([newer]), registration).items.map((item) => [said(item), item.table?.relaid]);
    const pumps = { rows: PUMPS };
    expect(relaid(pumps, { rows: PUMPS, x: 300, top: 250 })).toEqual([['table moved', undefined]]);
    // Moved with the drawing around it but for a little: still as it was.
    expect(relaid(pumps, { rows: PUMPS, x: 80, top: 130 }, uniform({ scale: 1, dx: 20, dy: 20 }))).toEqual([['table moved', undefined]]);
    // One column wider, where it was and elsewhere.
    const widths = [80, 120, 80, 80];
    expect(relaid(pumps, { rows: PUMPS, widths })).toEqual([['table moved', true]]);
    expect(relaid(pumps, { rows: PUMPS, widths, x: 300, top: 250 })).toEqual([['table moved', true]]);
    // Its rules as they were, the text elsewhere in the cells.
    const [older, newer] = [sheet([pumps]), sheet([pumps])];
    newer.texts = newer.texts.map((text) => (text.str === '給水' ? { ...text, x: text.x + 20, bbox: { ...text.bbox, x: text.bbox.x + 20 } } : text));
    expect(compare(older, newer).items.map((item) => [said(item), item.table?.relaid])).toEqual([['table moved', true]]);
    // With a row more, and elsewhere: it moved; that it is higher is said by the row.
    const more = [...PUMPS, ['P-4', '雨水', '9', '自動']];
    expect(relaid(pumps, { rows: more, x: 300, top: 250 }).at(-1)).toEqual(['table moved', undefined]);
  });

  it('leaves a table that stayed on the sheet while the drawing moved', () => {
    const [older, newer] = [sheet([{ rows: PUMPS }]), sheet([{ rows: PUMPS }])];
    const { items, ruledAnew, same, rects } = compare(older, newer, uniform({ scale: 1, dx: 20, dy: 10 }));
    expect(items).toEqual([]);
    expect(ruledAnew).toEqual([]);
    // The old picture, moved with the drawing, shows its text elsewhere: that is no difference.
    expect(same).toEqual([]);
    expect(rects).toHaveLength(32);
  });

  it('gives text that is only set larger or smaller as such; three cells and more of one table as one item', () => {
    // One cell in smaller type.
    const older = sheet([{ rows: PUMPS }]);
    const one = sheet([{ rows: PUMPS }]);
    const at = one.texts.findIndex((text) => text.str === '冷却水');
    (one.texts as RawText[])[at] = raw('冷却水', 135, 165, 8);
    const [item, ...others] = compare(older, one).items;
    expect(others).toEqual([]);
    expect(item).toMatchObject({ target: 'text', kind: 'changed', oldValue: '冷却水', newValue: '冷却水', table: { row: ['P-3'], column: ['用途'] } });
    expect([item!.oldAttrs!.size, item!.newAttrs!.size]).toEqual([10, 8]);

    // All of the table.
    const all = compare(older, sheet([{ rows: PUMPS, size: 9 }])).items;
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ target: 'table', kind: 'changed', count: 16, table: { part: 'table' } });
    expect(all[0]!.oldValue).toBe(all[0]!.newValue);
    expect([all[0]!.oldAttrs!.size, all[0]!.newAttrs!.size]).toEqual([10, 9]);
    // Where they are: the cells themselves, not only the text in them.
    expect([all[0]!.oldBox, all[0]!.newBox]).toEqual([
      { x: 50, y: 100, width: 320, height: 80 },
      { x: 50, y: 100, width: 320, height: 80 },
    ]);
  });

  it('takes a name set down the page a character at a time for the one written down the page', () => {
    const rows = [['区分', '形式', '用途'], ['', '室内形', '制御'], ['', '挿入形', '警報']];
    const older = sheet([{ rows }]);
    const newer = sheet([{ rows }]);
    // 「電気式」 over both rows: characters one under the other in the old file, vertical writing in the new.
    const strokes = (all: Sheet) => {
      const lines = all.strokes as VisibleStroke[];
      lines.splice(
        lines.findIndex((one) => one.pts[1] === 140 && one.pts[3] === 140),
        1,
        line(130, 140, 290, 140),
      );
    };
    strokes(older);
    strokes(newer);
    (older.texts as RawText[]).push(...['電', '気', '式'].map((char, n) => raw(char, 85, 124 + 11 * n)));
    (newer.texts as RawText[]).push({ ...raw('電気式', 85, 124), bbox: { x: 85, y: 124, width: 10, height: 32 }, angle: 90 });
    expect(compare(older, newer).items).toEqual([]);
  });

  it('gives a table only one of the sheets has as one item, with all it says', () => {
    const FANS = [
      ['記号', '風量', '静圧'],
      ['F-1', '1,200', '150'],
      ['F-2', '3,400', '220'],
    ];
    const { items, tables, rects } = compare(sheet([{ rows: PUMPS }]), sheet([{ rows: PUMPS }, { rows: FANS, top: 300 }]));
    expect(items.map(said)).toEqual(['table added']);
    expect(items[0]).toMatchObject({
      target: 'table',
      oldValue: null,
      newValue: '記号 | 風量 | 静圧\nF-1 | 1,200 | 150\nF-2 | 3,400 | 220',
      oldBox: null,
      newBox: { x: 50, y: 300, width: 240, height: 60 },
      table: { row: [], column: [] },
    });
    expect(tables.aside.new.size).toBe(16 + 9);
    expect(rects).toHaveLength(9);
    // And taken out, with another put where it was: neither is read as changed into the other.
    const swapped = compare(sheet([{ rows: FANS }]), sheet([{ rows: PUMPS }]));
    expect(swapped.items.map(said).sort()).toEqual(['table added', 'table removed']);
  });

  it('compares a table by its place where the other sheet has its rules, but not its text', () => {
    // The text drawn as lines, or a picture of it: the table is there still.
    const older = sheet([{ rows: PUMPS }]);
    const { items, tables } = compare(older, { ...older, texts: [] });
    expect(items).toEqual([]);
    expect(tables.lone).toEqual({ old: [], new: [] });
    expect(tables.named.old).toHaveLength(1);
    expect(tables.aside.old.size).toBe(0);
  });

  it('compares a table by its place where another one has the same rows and columns there', () => {
    // Every word of it another, in the same grid: each cell has its counterpart.
    const other = [
      ['区分', '階', '面積', '定員'],
      ['事務室', '1', '120', '18'],
      ['会議室', '2', '45', '12'],
      ['倉庫', '3', '30', '-'],
    ];
    const { items, tables } = compare(sheet([{ rows: PUMPS }]), sheet([{ rows: other }]));
    expect(items).toEqual([]);
    expect(tables.lone).toEqual({ old: [], new: [] });
    expect([tables.named.old.length, tables.named.new.length]).toEqual([1, 1]);
  });

  it('compares a table by its place where the other sheet has its text, but no table', () => {
    // The same text without the rules down between the columns.
    const older = sheet([{ rows: PUMPS }]);
    const newer = sheet([{ rows: PUMPS }]);
    const open = { ...newer, strokes: newer.strokes.filter((one) => one.pts[0] !== one.pts[2]) };
    const { items, tables } = compare(older, open);
    expect(items).toEqual([]);
    expect(tables.aside.old.size).toBe(0);
    // What changed in it is still named.
    expect(tables.named.old).toHaveLength(1);
  });

  it('compares labels beside what they say by their place, but a header over one row where a column went', () => {
    const labels = [['材質', 'FCD700', '内圧', '0.4MPa'], ['載荷重', 'T-25', '質量', '109.7kg']];
    const other = [labels[0]!, ['載荷重', 'T-25', '質量', '112kg']];
    expect(compare(sheet([{ rows: labels }]), sheet([{ rows: other }])).tables.pairs).toEqual([]);
    const row = [['名称', '記号', '出力信号', '用途', '備考'], ['液面調節器', 'LR', '接点', '警報出力', '-']];
    const { items } = compare(sheet([{ rows: row }]), sheet([{ rows: without(row, 4), widths: [100, 80, 100, 120] }]));
    expect(items.map(said)).toEqual(['column removed - → null']);
  });
});

describe('readSheets', () => {
  it('says which text and which lines are beside the tables both sheets have', () => {
    const [note, other] = [raw('注記', 50, 50), raw('凡例', 600, 50)];
    const alone = [['番号', '改訂'], ['A', '初版'], ['B', '寸法']];
    const read = readSheets(sheet([{ rows: PUMPS }], [note]), sheet([{ rows: PUMPS }, { rows: alone, x: 500 }], [other]), params);
    expect(textBeside(read).old).toEqual([note]);
    // A table only one of them has says no more of where the sheet lies than any text that was put in.
    expect(textBeside(read).new).toHaveLength(7);
    expect(textBeside(readSheets(sheet([], [note]), sheet([], [other]), params))).toEqual({ old: [note], new: [other] });

    // A wall, and what is drawn in a cell; the rules of the one table and of the other.
    const [wall, drawn] = [line(50, 400, 500, 400), line(60, 125, 80, 135)];
    const rules = (tables: Drawn[]) => [...sheet(tables).strokes];
    const both = rules([{ rows: PUMPS }]);
    expect(linesBeside(read, 'old', [wall, ...both, drawn], params.tables)).toEqual([wall]);
    const lone = rules([{ rows: alone, x: 500 }]);
    expect(linesBeside(read, 'new', [...both, ...lone, wall], params.tables)).toEqual([...lone, wall]);
  });

  it('takes the rooms of a plan for the drawing they are, not for a table', () => {
    const ROOMS = [
      ['教室', '教室', '会議室', '階段'],
      ['廊下', '便所', '湯沸室', '倉庫'],
      ['教室', '教室', '職員室', '玄関'],
    ];
    // A door in each room: a leaf that stands open, 20 points a row and 80 a column.
    const doors = ROOMS.flatMap((row, r) => row.map((_, c) => line(50 + 80 * c + 60, 100 + 20 * r + 18, 50 + 80 * c + 68, 100 + 20 * r + 6)));
    const newer = ROOMS.map((row) => row.map((room) => (room === '倉庫' ? '書庫' : room)));
    const plan = compare(sheet([{ rows: ROOMS }], [], doors), sheet([{ rows: newer }], [], doors));
    expect(plan.items).toEqual([]);
    expect(plan.tables).toMatchObject({ pairs: [], lone: { old: [], new: [] }, named: { old: [], new: [] } });
    expect(plan.tables.aside.new.size).toBe(0);
    // The same set as close as in a table, with nothing in the rooms but their names, is one, as far as one can see.
    expect(compare(sheet([{ rows: ROOMS }]), sheet([{ rows: newer }])).items).toHaveLength(1);
  });

  /** A grid of its own rows and columns, a name 8 points into each place; what is said there on several lines, 12 points apart. */
  const ruled = (xs: number[], ys: number[], rows: string[][], strokes: VisibleStroke[] = []) =>
    sheet(
      [],
      rows.flatMap((row, r) => row.flatMap((said, c) => (said === '' ? [] : said.split('\n').map((str, n) => raw(str, xs[c]! + 8, ys[r]! + 5 + 12 * n))))),
      [...ys.map((y) => line(xs[0]!, y, xs.at(-1)!, y)), ...xs.map((x) => line(x, ys[0]!, x, ys.at(-1)!)), ...strokes],
    );
  const nothing = { pairs: [], lone: { old: [], new: [] }, named: { old: [], new: [] } };

  it('takes rooms with nothing in them but their names for a drawing, by the room round the names', () => {
    const plan = (room: string) => ruled([50, 170, 310, 400, 520], [80, 170, 240, 330], [['厨房', '洗面室', '倉庫', '事務室'], ['廊下', '廊下', '便所', '玄関'], ['機械室', room, '会議室', '湯沸室']]);
    const { items, tables } = compare(plan('書庫'), plan('倉庫'));
    expect(items).toEqual([]);
    expect(tables).toMatchObject(nothing);
    expect(tables.aside.new.size).toBe(0);
  });

  it('counts what runs through the walls into the rooms of a plan', () => {
    // Rooms no larger than their names need, and pipes from one into the next below it.
    const [xs, ys] = [[50, 130, 210, 290, 370], [100, 140, 180, 220]];
    const pipes = [90, 170, 250, 330].flatMap((x) => [line(x, 125, x + 15, 160), line(x + 15, 165, x, 205)]);
    const plan = (room: string) => ruled(xs, ys, [['厨房', '洗面室', '倉庫', '事務室'], ['廊下', '廊下', '便所', '玄関'], ['機械室', room, '会議室', '湯沸室']], pipes);
    const { items, tables } = compare(plan('書庫'), plan('倉庫'));
    expect(items).toEqual([]);
    expect(tables).toMatchObject(nothing);
  });

  it('takes rooms with their areas for a drawing, however close they are set', () => {
    // At a small scale the rooms are no larger than what is written in them.
    const [xs, ys] = [[50, 130, 210, 290], [100, 135, 170, 205]];
    for (const area of ['45.20㎡', '12.5 m²', '1,250 SF', '8帖', '20.5平方米', '310 sq ft']) {
      const plan = (room: string) => ruled(xs, ys, [['厨房', '洗面室', '倉庫'], ['便所', '玄関', '会議室'], ['機械室', room, '湯沸室']].map((row) => row.map((name) => `${name}\n${area}`)));
      const { items, tables } = compare(plan('書庫'), plan('倉庫'));
      expect(items, area).toEqual([]);
      expect(tables).toMatchObject(nothing);
    }
    // A table of rooms says what is in its columns by names, though half its cells hold an area; and so does one with no names over them, whose cells give areas alone.
    const list = (area: string) => [['階', '専有面積', '共用面積'], ['1階', '45.20㎡', '12.00㎡'], ['2階', area, '12.00㎡'], ['3階', '38.75㎡', '9.50㎡']];
    expect(compare(sheet([{ rows: list('45.20㎡') }]), sheet([{ rows: list('52.80㎡') }])).items.map(said)).toEqual(['cell changed 2階 45.20m2 → 52.80m2']);
    const bare = (area: string) => list(area).slice(1);
    expect(compare(sheet([{ rows: bare('45.20㎡') }]), sheet([{ rows: bare('52.80㎡') }])).tables.pairs).toHaveLength(1);
  });

  it('takes a table for one though its rows are high, its cells crossed out or its text set far apart', () => {
    const rows = (kW: string) => [['記号', '名称', 'kW'], ['P-1', '加圧給水ポンプ', '15'], ['P-2', '消火ポンプ', kW], ['P-3', '排水ポンプ', '2.2']];
    const said15 = (older: Sheet, newer: Sheet) => compare(older, newer).items.map(said);
    // Room below what each row says, for what is drawn or written there later; the header is as high as its text.
    const [xs, high] = [[50, 130, 290, 370], [100, 120, 200, 280, 360]];
    expect(said15(ruled(xs, high, rows('15')), ruled(xs, high, rows('18')))).toEqual(['cell changed P-2 15 → 18']);
    // Crossed out from corner to corner, on both sheets and on the new one alone: the lines go through 5 of its 9 cells.
    const [even, close] = [[50, 150, 250, 350], [100, 120, 140, 160]];
    const cross = [line(50, 100, 350, 160), line(50, 160, 350, 100)];
    const three = (kW: string, strokes: VisibleStroke[] = []) => ruled(even, close, rows(kW).slice(0, 3), strokes);
    expect(said15(three('15', cross), three('18', cross))).toEqual(['cell changed P-2 15 → 18']);
    expect(said15(three('15'), three('18', cross))).toEqual(['cell changed P-2 15 → 18']);
    // A header set as high as a title, and wide columns: room beside the text is no room round it.
    const [wide, tall] = [[50, 250, 550, 750], [100, 150, 170, 190, 210]];
    expect(said15(ruled(wide, tall, rows('15')), ruled(wide, tall, rows('18')))).toEqual(['cell changed P-2 15 → 18']);
  });

  it('counts the rooms of a plan, not the lines of text in them', () => {
    const plan = (last: string) => {
      const [texts, strokes]: [RawText[], VisibleStroke[]] = [[], []];
      const ROOMS = ['Toilets', 'Tea point 2.14', 'Print room 2.09', last, 'Open office', 'Open office', 'Meeting 2.17', 'Stair 2'];
      for (const at of [0, 1, 2]) strokes.push(line(50, 100 + 80 * at, 450, 100 + 80 * at));
      for (const at of [0, 1, 2, 3, 4]) strokes.push(line(50 + 100 * at, 100, 50 + 100 * at, 260));
      ROOMS.forEach((room, n) => {
        const [x, y] = [50 + 100 * (n % 4), 100 + 80 * Math.floor(n / 4)];
        // What the room is, and a fan in it, its sign at the end of a line from the wall.
        texts.push(raw(room, x + 10, y + 20), raw(`EF-2-0${n + 1}`, x + 22, y + 55, 7));
        strokes.push(line(x + 20, y + 80, x + 20, y + 55));
      });
      return sheet([], texts, strokes);
    };
    const { items, tables } = compare(plan('Archive 2.22'), plan('Server room 2.22'));
    expect(items).toEqual([]);
    expect(tables).toMatchObject({ pairs: [], named: { old: [], new: [] } });
  });

  it('takes a table with something drawn in a few of its cells, or with dotted rules or text underlined, for a table', () => {
    const newer = PUMPS.map((row) => row.map((cell) => (cell === '15' ? '18' : cell)));
    const at = (r: number, c: number) => [50 + 80 * c, 100 + 20 * r] as const;
    const cells = PUMPS.flatMap((row, r) => row.map((_, c) => at(r, c)));
    // What each pump looks like, beside its sign.
    const signs = [1, 2, 3].map((r) => at(r, 0)).map(([x, y]) => line(x + 40, y + 4, x + 60, y + 16));
    // Dots across every cell, close to its lower rule; and a line under every text.
    const dots = cells.flatMap(([x, y]) => Array.from({ length: 12 }, (_, n) => line(x + 10 + 5 * n, y + 13, x + 11.5 + 5 * n, y + 13)));
    const under = PUMPS.flatMap((row, r) => row.map((text, c) => line(at(r, c)[0] + 5, at(r, c)[1] + 15.5, at(r, c)[0] + 5 + widthOf(text, 10), at(r, c)[1] + 15.5)));
    for (const drawn of [signs, dots, under]) {
      const { items } = compare(sheet([{ rows: PUMPS }], [], drawn), sheet([{ rows: newer }], [], drawn));
      expect(items.map(said)).toEqual(['cell changed P-2 15 → 18']);
    }
  });
});

describe('isRuleOf', () => {
  const { pairs } = readSheets(sheet([{ rows: PUMPS }]), sheet([{ rows: PUMPS }]), params);
  const table = pairs[0]!.old.parts[0]!;

  it('knows the lines a table is made of from others in it and beside it', () => {
    const rule = (...pts: number[]) => isRuleOf(table, pts, params.tables);
    expect(rule(50, 120, 370, 120)).toBe(true);
    // A piece of one, and one down.
    expect(rule(130, 120, 210, 120)).toBe(true);
    expect(rule(130, 180, 130, 100)).toBe(true);
    // In a cell, a slash through one, a line of the drawing along the table and past it.
    expect(rule(140, 130, 200, 130)).toBe(false);
    expect(rule(130, 120, 210, 140)).toBe(false);
    expect(rule(0, 100, 800, 100)).toBe(false);
  });
});

describe('the lines of a table that is ruled otherwise', () => {
  // A table of symbols: what each stands for, and the symbol. A row is put in at its top.
  const VALVES = [
    ['名称', '記号', '備考'],
    ['仕切弁', '', '常時開'],
    ['逆止弁', '', '縦形'],
    ['排水弁', '', '常時閉'],
  ];
  const newer = [VALVES[0]!, ['玉形弁', '', '新設'], ...VALVES.slice(1)];
  /** Two triangles tip to tip, `width` wide, their middle at (x, y). */
  const valve = (x: number, y: number, width = 20, height = 10) => {
    const [w, h] = [width / 2, height / 2];
    return [line(x - w, y - h, x + w, y + h), line(x - w, y + h, x + w, y - h), line(x - w, y - h, x - w, y + h), line(x + w, y - h, x + w, y + h)];
  };
  const entities = (strokes: readonly VisibleStroke[]) => strokes as StrokeEntity[];
  const lines = (a: Sheet, b: Sheet) => {
    const { ruledAnew, tables } = compare(a, b);
    return linesOfTables(ruledAnew, tables, entities(a.strokes), entities(b.strokes), uniform(IDENTITY), params);
  };
  const told = (a: Sheet, b: Sheet) => lines(a, b).left;

  it('takes them out, and the drawing of a cell that is the same drawing', () => {
    // A dot of a rule, too.
    const a = sheet([{ rows: VALVES }], [], [...valve(170, 130), ...valve(170, 150), line(50, 160, 50.3, 160)]);
    // Set a little smaller, as a table that is set anew is; and elsewhere in the cell.
    const b = sheet([{ rows: newer }], [], [...valve(172, 150, 19, 9.5), ...valve(166, 170, 19, 9.5)]);
    expect(told(a, b)).toEqual({ old: [], new: [] });
  });

  it('leaves a drawing that is another one, and lines outside the table', () => {
    const outside = line(500, 100, 600, 100);
    const a = sheet([{ rows: VALVES }], [], [...valve(170, 130), ...valve(170, 150), outside]);
    // The second symbol has a stem now.
    const stem = line(170, 162, 170, 170);
    const b = sheet([{ rows: newer }], [], [...valve(170, 150), ...valve(170, 170), stem, outside]);
    const left = told(a, b);
    expect(left.old).toEqual([...valve(170, 150), outside]);
    expect(left.new).toEqual([...valve(170, 170), stem, outside]);
  });

  it('leaves a rule that is the frame of the sheet or of another table as well, where the other sheet still has it', () => {
    // The table ends on the frame below it in the one, and a little above it in the other.
    const frame = [line(20, 180, 500, 180), line(50, 180, 290, 180)];
    const a = sheet([{ rows: VALVES }], [], frame);
    const b = sheet([{ rows: VALVES, top: 94 }], [], frame);
    expect(told(a, b)).toEqual({ old: [frame[0], line(50, 180, 290, 180), frame[1]], new: frame });
  });

  // Two tables one under the other, their sides one line and a rule they have
  // in common, as lines that go on are joined; the upper one alone is set higher.
  const PIPES = [
    ['呼び', '外径'],
    ['25A', '34.0'],
    ['50A', '60.5'],
  ];
  const pipes = (top: number): Drawn => ({ rows: PIPES, top, widths: [60, 100] });
  const joined = (tables: Drawn[], strokes: VisibleStroke[] = []): Sheet => {
    const one = sheet(tables, [], strokes);
    return { ...one, strokes: normalizeStrokes(one.strokes, params.strokes) };
  };
  const ends = (strokes: readonly VisibleStroke[]) => strokes.map(({ pts }) => pts.map(Math.round).join(' ')).sort();

  it('leaves the stretch of a line that is a rule of another table, where that is where it was', () => {
    const [a, b] = [joined([{ rows: VALVES }, pipes(180)]), joined([{ rows: VALVES, top: 94 }, pipes(180)])];
    expect(ends(a.strokes)).toEqual(expect.arrayContaining(['50 100 50 240', '50 180 290 180']));
    const left = told(a, b);
    expect(ends(left.old)).toEqual(ends(joined([pipes(180)]).strokes));
    expect(ends(left.new)).toEqual(ends(joined([pipes(180)]).strokes));
  });

  it('takes out a rule where a line of something drawn in the table happens to be in its place now', () => {
    // The table 10 points lower; the symbol in a cell went 8 down, its foot on what was a rule, and has a stem now.
    const funnel = (foot: number) => [line(160, foot - 6, 170, foot), line(180, foot - 6, 170, foot), line(160, foot, 180, foot)];
    const [was, now] = [funnel(132), [...funnel(140), line(170, 134, 170, 137)]];
    const left = told(sheet([{ rows: VALVES }], [], was), sheet([{ rows: VALVES, top: 110 }], [], now));
    expect(ends(left.old)).toEqual(ends(was));
    expect(ends(left.new)).toEqual(ends(now));
  });

  it('takes out a rule along a line of a drawing beside the table, though that is ruled like a table', () => {
    // A box of six fields with two sizes in it; the table stands 40 points to the right now to make room.
    const box: Drawn = { rows: [['', ''], ['', '75'], ['30', '']], x: 20, widths: [30, 30] };
    const [a, b] = [sheet([{ rows: VALVES }]), sheet([{ rows: VALVES, x: 90 }, box])];
    expect(readSheets(a, b, params).sheets.new.tables).toHaveLength(2);
    const left = told(a, b);
    expect(ends(left.old)).toEqual([]);
    expect(ends(left.new)).toEqual(ends(sheet([box]).strokes));
  });

  it('takes out a line that is a rule of two tables, both of them set anew', () => {
    const [a, b] = [joined([{ rows: VALVES }, pipes(180)]), joined([{ rows: VALVES, top: 94 }, pipes(190)])];
    expect(told(a, b)).toEqual({ old: [], new: [] });
  });

  it('leaves a line whole that goes on beyond the table, where the rest of it is not where it was', () => {
    // The side of the table is the frame of the sheet, and all of it stands 6 points to the right now.
    const [a, b] = [0, 6].map((off) => joined([{ rows: VALVES, x: 50 + off }], [line(50 + off, 20, 50 + off, 500)])) as [Sheet, Sheet];
    const left = told(a, b);
    expect(ends(left.old)).toEqual(['50 20 50 500']);
    expect(ends(left.new)).toEqual(['56 20 56 500']);
  });

  it('tells which rule of the one table is which of the other', () => {
    const [a, b] = [sheet([{ rows: VALVES }]), sheet([{ rows: VALVES, top: 94 }])];
    const { rules } = lines(a, { ...b, strokes: b.strokes.map((stroke) => ({ ...stroke, width: 1 })) });
    // Five across and four down.
    expect(rules).toHaveLength(9);
    for (const [was, now] of rules) expect([now.width, now.pts]).toEqual([1, was.pts.map((v, n) => (n % 2 === 0 ? v : v - 6))]);
  });

  it('tells what is drawn in a row put in with the row, and in a table with the table', () => {
    const a = sheet([{ rows: VALVES }]);
    const b = sheet([{ rows: newer }], [], valve(170, 130));
    const { put } = compare(a, b);
    expect(put.new).toEqual([{ x: 50, y: 120, width: 240, height: 20 }]);
    const change = (kind: StrokeChange['kind'], was: number[] | null, now: number[] | null): StrokeChange => ({ kind, was, now, width: 1 });
    const inRow = valve(170, 130)[0]!.pts;
    const beside = [400, 100, 420, 100];
    expect(untold([change('added', null, inRow), change('added', null, beside)], put, params)).toEqual([change('added', null, beside)]);
    // Moved into the row from elsewhere: there it is gone.
    expect(untold([change('moved', beside, inRow)], put, params)).toEqual([change('removed', beside, null)]);
    // Only drawn thicker.
    expect(untold([change('changed', inRow, inRow)], put, params)).toEqual([change('changed', inRow, inRow)]);
    // Unless what it was in was taken out, and what it is in put in there: a rule of the one table, and one of the other.
    expect(untold([change('changed', inRow, inRow)], { old: put.new, new: put.new }, params)).toEqual([]);
  });
});
