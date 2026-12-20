import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { compareTables, pairTables, readsAsTable, tableItems, wholeTables, type TableChange, type Whole } from './compare';
import { findTables, type Table, type TextRun } from './grid';

const params = DEFAULT_PARAMS.tables;

const line = (x0: number, y0: number, x1: number, y1: number): VisibleStroke => ({
  kind: 'line',
  pts: [x0, y0, x1, y1],
  width: 0.5,
  color: '#000000',
});

/**
 * A table ruled all over, 100 points a column and 20 a row, from (50, top) of
 * page `page`; with `caption` 10 points above it. In a column of `joined`, no
 * rule parts the row after `row` from it: one cell over both, its text in the first.
 */
function ruled(
  rows: string[][],
  { page = 0, top = 100, caption, joined = [] }: { page?: number; top?: number; caption?: string; joined?: { row: number; column: number }[] } = {},
): Table {
  const columns = Math.max(...rows.map((row) => row.length));
  const xs = Array.from({ length: columns + 1 }, (_, n) => 50 + 100 * n);
  const ys = Array.from({ length: rows.length + 1 }, (_, n) => top + 20 * n);
  const strokes = [
    ...ys.flatMap((y, r) =>
      xs.slice(1).flatMap((x, c) => (joined.some((at) => at.row === r - 1 && at.column === c) ? [] : [line(xs[c]!, y, x, y)])),
    ),
    ...xs.map((x) => line(x, ys[0]!, x, ys.at(-1)!)),
  ];
  const runs: TextRun[] = rows.flatMap((row, r) =>
    row.flatMap((text, c) =>
      text === ''
        ? []
        : [{ text, bbox: { x: xs[c]! + 5, y: ys[r]! + 5, width: 5 * [...text].length, height: 10 }, angle: 0, size: 10 }],
    ),
  );
  if (caption) runs.unshift({ text: caption, bbox: { x: 50, y: top - 15, width: 5 * caption.length, height: 10 }, angle: 0, size: 10 });
  const [table] = findTables(strokes, runs, page, { width: 595, height: 842 }, params);
  return table!;
}

const whole = (...tables: Table[]): Whole[] => wholeTables(tables, params);
const one = (table: Table): Whole => whole(table)[0]!;

/** A change as one line: what, where, and the values. */
const said = (change: TableChange) =>
  `${change.part} ${change.kind} ${change.number ? `#${change.number} ` : ''}[${change.row.join('›')}] × [${change.column.join('›')}]: ${change.oldValue} → ${change.newValue}`;
const changes = (older: Table, newer: Table) => compareTables(one(older), one(newer), params).map(said);

const FRUIT = [
  ['Item', 'Old', 'New'],
  ['Apples', '10', '12'],
  ['Pears', '5', '7'],
  ['Plums', '8', '9'],
];

describe('compareTables', () => {
  it('finds nothing where nothing changed', () => {
    expect(changes(ruled(FRUIT), ruled(FRUIT, { page: 2, top: 300 }))).toEqual([]);
  });

  it('names the row and the column of a cell that changed, and where it is in each file', () => {
    const newer = FRUIT.map((row) => [...row]);
    newer[2]![2] = '6';
    const [change] = compareTables(one(ruled(FRUIT)), one(ruled(newer, { page: 1, top: 200 })), params);
    expect(said(change!)).toBe('cell changed [Pears] × [New]: 7 → 6');
    expect(change!.oldSpans).toEqual([{ page: 0, box: { x: 250, y: 140, width: 100, height: 20 } }]);
    expect(change!.newSpans).toEqual([{ page: 1, box: { x: 250, y: 240, width: 100, height: 20 } }]);
  });

  it('pays no heed to how the text of a cell is spaced', () => {
    const newer = FRUIT.map((row) => row.map((text) => (text === 'Apples' ? 'App les' : text)));
    expect(changes(ruled(FRUIT), ruled(newer))).toEqual([]);
  });

  it('reports a row put in as one, and pairs the rows after it as they were', () => {
    const newer = [...FRUIT.slice(0, 2), ['Grapes', '3', '4'], ...FRUIT.slice(2)];
    const all = compareTables(one(ruled(FRUIT)), one(ruled(newer)), params);
    expect(all.map(said)).toEqual(['row added [Grapes] × []: null → Grapes | 3 | 4']);
    // Where it would stand in the old table: under Apples.
    expect(all[0]!.oldSpans).toEqual([{ page: 0, box: { x: 50, y: 140, width: 300, height: 0 } }]);
    expect(all[0]!.newSpans).toEqual([{ page: 0, box: { x: 50, y: 140, width: 300, height: 20 } }]);
  });

  it('reports a row taken out, where the rows around it changed too', () => {
    const newer = [FRUIT[0]!, ['Apples', '10', '13'], FRUIT[3]!];
    expect(changes(ruled(FRUIT), ruled(newer))).toEqual([
      'cell changed [Apples] × [New]: 12 → 13',
      'row removed [Pears] × []: Pears | 5 | 7 → null',
    ]);
  });

  it('says nothing more of a cell over two rows that was two cells, the second empty', () => {
    const older = [
      ['Item', 'Profit', 'Change'],
      ['Profit', '1,119', '△533'],
      ['<Margin>', '<3.3%>', ''],
    ];
    const newer = [
      ['Item', 'Profit', 'Change'],
      ['Profit', '671', '△981'],
      ['<Margin>', '<2.0%>', ''],
    ];
    expect(changes(ruled(older), ruled(newer, { joined: [{ row: 1, column: 2 }] }))).toEqual([
      'cell changed [Profit] × [Profit]: 1,119 → 671',
      'cell changed [Profit] × [Change]: △533 → △981',
      'cell changed [Profit›<Margin>] × [Profit]: <3.3%> → <2.0%>',
    ]);
  });

  it('says nothing of a row that is only a cell over two rows going on', () => {
    const older = [
      ['Item', 'Plan'],
      ['Selling costs', '△900'],
      ['Research', '△440'],
    ];
    const newer = [['Item', 'Plan'], ['Selling costs', '△452'], ['', ''], ['Research', '△440']];
    // A rule in the new table under the first row's figure only: the name, over both rows, goes on into the second.
    const joined = [{ row: 1, column: 0 }];
    expect(changes(ruled(older), ruled(newer, { joined }))).toEqual(['cell changed [Selling costs] × [Plan]: △900 → △452']);
  });

  it('does not report the numbers of the rows after a row put in, which went up by one', () => {
    const older = [['No.', 'Layer', 'Kind'], ['1', 'Roads', 'line'], ['2', 'Rivers', 'line'], ['3', 'Towns', 'point'], ['4', 'Lakes', 'area']];
    const newer = [['No.', 'Layer', 'Kind'], ['1', 'Roads', 'line'], ['2', 'Rails', 'line'], ['3', 'Rivers', 'line'], ['4', 'Towns', 'point'], ['5', 'Lakes', 'area']];
    expect(changes(ruled(older), ruled(newer))).toEqual(['row added #2 [Rails] × []: null → 2 | Rails | line']);
  });

  it('reports a column put in as one', () => {
    const newer = FRUIT.map((row, r) => [...row.slice(0, 2), ['Mid', '11', '6', '8'][r]!, row[2]!]);
    expect(changes(ruled(FRUIT), ruled(newer))).toEqual(['column added [] × [Mid]: null → 11 | 6 | 8']);
  });

  it('pairs the columns by their names: the year both have, one taken out and one put in', () => {
    const older = [
      ['', '2013', '2014'],
      ['Sales', '1,000', '1,100'],
      ['Profit', '100', '120'],
    ];
    const newer = [
      ['', '2014', '2015'],
      ['Sales', '1,100', '1,250'],
      ['Profit', '120', '150'],
    ];
    expect(changes(ruled(older), ruled(newer))).toEqual([
      'column removed [] × [2013]: 1,000 | 100 → null',
      'column added [] × [2015]: null → 1,250 | 150',
    ]);
  });

  it('pairs the columns by their place where all of their names changed', () => {
    const older = [
      ['', 'Last year', 'This year'],
      ['Sales', '1,000', '1,100'],
      ['Profit', '100', '120'],
    ];
    const newer = [
      ['', 'Previous year', 'Current year'],
      ['Sales', '1,000', '1,250'],
      ['Profit', '100', '150'],
    ];
    expect(changes(ruled(older), ruled(newer))).toEqual([
      'head changed [] × [Previous year]: Last year → Previous year',
      'head changed [] × [Current year]: This year → Current year',
      'cell changed [Sales] × [Current year]: 1,100 → 1,250',
      'cell changed [Profit] × [Current year]: 120 → 150',
    ]);
  });

  it('reports a name that changed in its place as a change of that cell', () => {
    const newer = FRUIT.map((row) => row.map((text) => (text === 'Pears' ? 'Pear' : text)));
    expect(changes(ruled(FRUIT), ruled(newer))).toEqual(['cell changed [Pear] × [Item]: Pears → Pear']);
  });

  it('says a cell that was empty was filled in, and one that was emptied, was', () => {
    const older = FRUIT.map((row, r) => (r === 1 ? ['Apples', '', '12'] : row));
    const newer = FRUIT.map((row, r) => (r === 3 ? ['Plums', '8', ''] : row));
    expect(changes(ruled(older), ruled(newer))).toEqual([
      'cell added [Apples] × [Old]: null → 10',
      'cell removed [Plums] × [New]: 9 → null',
    ]);
  });
});

describe('wholeTables', () => {
  it('takes a table that goes on at the top of the next page, its header again, as one', () => {
    const first = ruled(FRUIT.slice(0, 3), { top: 700, caption: 'Table 1 Fruit' });
    const second = ruled([FRUIT[0]!, FRUIT[3]!], { page: 1, top: 60 });
    const [table] = whole(first, second);
    expect(table!.parts).toEqual([first, second]);
    expect(table!.names.rows.slice(1)).toEqual([['Apples'], ['Pears'], ['Plums']]);
    expect(table!.table.caption).toBe('Table 1 Fruit');
    // Each cell is where it is: the plums on the second page.
    const changed = FRUIT.map((row) => row.map((text) => (text === '9' ? '10' : text)));
    const [change] = compareTables(table!, one(ruled(changed)), params);
    expect(change!.oldSpans).toEqual([{ page: 1, box: { x: 250, y: 80, width: 100, height: 20 } }]);
  });

  it('takes the last row of a table, alone on the next page, as more of it; drops a row alone otherwise', () => {
    const first = ruled(FRUIT.slice(0, 3), { top: 700, caption: 'Table 1 Fruit' });
    const plums = findTables(
      [...[60, 80].map((y) => line(50, y, 350, y)), ...[50, 150, 250, 350].map((x) => line(x, 60, x, 80))],
      ['Plums', '8', '9'].map((text, c) => ({ text, bbox: { x: 55 + 100 * c, y: 65, width: 25, height: 10 }, angle: 0, size: 10 })),
      1,
      { width: 595, height: 842 },
      params,
    );
    expect(plums[0]!.single).toBe(true);
    const [table] = whole(first, ...plums);
    expect(table!.parts).toHaveLength(2);
    expect(table!.names.rows.slice(1)).toEqual([['Apples'], ['Pears'], ['Plums']]);
    expect(whole(...plums)).toEqual([]);
  });

  // A list of data in groups, the group in a cell over its rows with its name
  // in the middle; the last group on the first page goes on over the break.
  const merged = (rows: number[]) => rows.map((row) => ({ row, column: 0 }));
  const groupsBefore = () =>
    ruled(
      [
        ['类型', '名称'],
        ['', '地形'],
        ['基础数据', '坡度'],
        ['', '地表'],
        ['规划区划', '国土空间规划'],
      ],
      { top: 700, joined: merged([1, 2]) },
    );

  it('mends a cell of a group cut by the page break: its rest empty, or its text cut in two', () => {
    // All of the name before the break: the cell below it on the next page is empty.
    const empty = ruled(
      [
        ['类型', '名称'],
        ['', '能源规划'],
        ['', '产业规划'],
        ['', '水资源'],
        ['资源数据', '土地'],
        ['', '林地'],
      ],
      { page: 1, top: 60, joined: merged([1, 3, 4]) },
    );
    const [whole1] = whole(groupsBefore(), empty);
    expect(whole1!.names.rows.slice(1)).toEqual([
      ['基础数据', '地形'],
      ['基础数据', '坡度'],
      ['基础数据', '地表'],
      ['规划区划', '国土空间规划'],
      ['规划区划', '能源规划'],
      ['规划区划', '产业规划'],
      ['资源数据', '水资源'],
      ['资源数据', '土地'],
      ['资源数据', '林地'],
    ]);
    // Its text cut in two: 「规划区划」 before the break, 「数据」 at the top of
    // the rest, where the other groups have their names in the middle.
    const cut = ruled(
      [
        ['类型', '名称'],
        ['数据', '能源规划'],
        ['', '产业规划'],
        ['', '水资源'],
        ['资源数据', '土地'],
        ['', '林地'],
      ],
      { page: 1, top: 60, joined: merged([1, 3, 4]) },
    );
    const [whole2] = whole(groupsBefore(), cut);
    expect(whole2!.names.rows.slice(4, 7)).toEqual([
      ['规划区划数据', '国土空间规划'],
      ['规划区划数据', '能源规划'],
      ['规划区划数据', '产业规划'],
    ]);
    // So the cells say the same as a file where the break fell elsewhere.
    const elsewhere = ruled(
      [
        ['类型', '名称'],
        ['', '地形'],
        ['基础数据', '坡度'],
        ['', '地表'],
        ['', '国土空间规划'],
        ['规划区划数据', '能源规划'],
        ['', '产业规划'],
        ['', '水资源'],
        ['资源数据', '土地'],
        ['', '林地'],
      ],
      { joined: merged([1, 2, 4, 5, 7, 8]) },
    );
    expect(compareTables(whole2!, one(elsewhere), params).map(said)).toEqual([]);
  });

  it('leaves a group at the top of the next page its own where every group has its name at the top', () => {
    const before = ruled(
      [
        ['类型', '名称'],
        ['基础数据', '地形'],
        ['', '坡度'],
        ['', '地表'],
        ['规划区划', '国土空间规划'],
      ],
      { top: 700, joined: merged([1, 2]) },
    );
    const after = ruled(
      [
        ['类型', '名称'],
        ['资源数据', '土地'],
        ['', '林地'],
        ['', '草地'],
      ],
      { page: 1, top: 60, joined: merged([1, 2]) },
    );
    const [table] = whole(before, after);
    expect(table!.names.rows.slice(4)).toEqual([
      ['规划区划', '国土空间规划'],
      ['资源数据', '土地'],
      ['资源数据', '林地'],
      ['资源数据', '草地'],
    ]);
  });

  it('does not take a table with a title of its own on the next page as more of the one before', () => {
    const first = ruled(FRUIT, { top: 700 });
    const second = ruled(FRUIT, { page: 1, top: 60, caption: 'Table 2 More fruit' });
    expect(whole(first, second)).toHaveLength(2);
    // 「续表」 is the one before going on.
    const goesOn = ruled([FRUIT[0]!, FRUIT[3]!], { page: 1, top: 60, caption: '续表' });
    expect(whole(ruled(FRUIT.slice(0, 3), { top: 700 }), goesOn)).toHaveLength(1);
  });
});

describe('pairTables', () => {
  const sales = ruled([
    ['', '2013', '2014'],
    ['Sales', '1,000', '1,100'],
    ['Profit', '100', '120'],
  ]);
  const staff = ruled([
    ['Name', 'Role'],
    ['Smith', 'Chair'],
    ['Jones', 'Member'],
  ]);
  const plants = ruled([
    ['Plant', 'Place'],
    ['Kumamoto', 'Japan'],
    ['Ohio', 'USA'],
  ]);

  it('pairs the tables of the two files in order, by their names and their text', () => {
    const nextYear = ruled([
      ['', '2014', '2015'],
      ['Sales', '1,100', '1,250'],
      ['Profit', '120', '150'],
    ]);
    expect(pairTables(whole(sales, staff, plants), whole(nextYear, plants), params)).toEqual([
      [0, 0],
      [2, 1],
    ]);
  });

  it('pairs a table that moved, and of tables as alike, those in the same place', () => {
    expect(pairTables(whole(sales, staff, plants), whole(plants, staff, sales), params)).toEqual([
      [2, 0],
      [1, 1],
      [0, 2],
    ]);
    expect(pairTables(whole(staff, staff, plants), whole(staff, staff), params)).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('leaves a table unpaired that the other file does not have', () => {
    expect(pairTables(whole(staff), whole(plants), params)).toEqual([]);
  });

  it('pairs tables with the same names by their cells, whatever else one file has before them', () => {
    // The same table for each depth, a page each: the same title and names,
    // other figures. One file has a table more before them.
    const widths = (page: number, first: string, second: string) =>
      ruled(
        [
          ['管径', '管中心距離', '基準掘削幅'],
          ['φ250', first, second],
          ['φ300', `${first}5`, `${second}5`],
        ],
        { page, caption: '○雨水管が塩ビ管の場合' },
      );
    const older = whole(plants, widths(1, '1,600', '1,650'), widths(2, '1,700', '1,750'), widths(3, '1,800', '1,850'));
    const newer = whole(widths(1, '1,600', '1,650'), widths(2, '1,700', '1,750'), widths(3, '1,800', '1,850'));
    expect(pairTables(older, newer, params)).toEqual([
      [1, 0],
      [2, 1],
      [3, 2],
    ]);
  });

  it('of tables as alike, pairs those of the same shape, whatever else one file has before them', () => {
    // Two grids of a drawing on one page with the same figures in them, one
    // a column wider; one file has a table more before them.
    const narrow = (page: number) => ruled([['', '100'], ['600', ''], ['', '1000']], { page, top: 100 });
    const wide = (page: number) => ruled([['', '', '100'], ['600', '', ''], ['', '', '1000']], { page, top: 400 });
    expect(pairTables(whole(plants, narrow(4), wide(4)), whole(narrow(4), wide(4)), params)).toEqual([
      [1, 0],
      [2, 1],
    ]);
  });
});

describe('readsAsTable', () => {
  it('takes a table with text in half its cells, or words over most of its columns', () => {
    expect(readsAsTable(one(ruled(FRUIT)))).toBe(true);
    const marks = ruled([
      ['Item', 'North', 'South', 'East', 'West'],
      ['Apples', '○', '', '', ''],
      ['Pears', '', '', '○', ''],
      ['Plums', '', '', '', ''],
    ]);
    expect(readsAsTable(one(marks))).toBe(true);
  });

  it('leaves out a grid of a drawing: a few figures, no names', () => {
    const drawing = ruled([
      ['', '', '', '100'],
      ['', '600', '', ''],
      ['', '', '', ''],
      ['1000', '', '', 'h3'],
    ]);
    expect(readsAsTable(one(drawing))).toBe(false);
  });
});

describe('tableItems', () => {
  it('makes one item of the cells of a row, each a part with its column; one of a row put in, its cells each with its column', () => {
    const newer = [FRUIT[0]!, ['Apples', '11', '13'], ['Grapes', '3', '4'], FRUIT[2]!, ['Plums', '', '9']];
    const items = tableItems(compareTables(one(ruled(FRUIT)), one(ruled(newer)), params));
    expect(items.map(({ kind, count, oldValue, newValue, parts, table }) => ({ kind, count, oldValue, newValue, parts, table }))).toEqual([
      {
        kind: 'changed',
        count: 2,
        oldValue: '10',
        newValue: '11',
        parts: [
          { oldValue: '10', newValue: '11', column: ['Old'], short: ['Old'] },
          { oldValue: '12', newValue: '13', column: ['New'], short: ['New'] },
        ],
        table: { caption: null, part: 'cell', row: ['Apples'], column: [] },
      },
      {
        kind: 'added',
        count: 1,
        oldValue: null,
        newValue: 'Grapes | 3 | 4',
        parts: [
          { oldValue: null, newValue: 'Grapes', column: ['Item'], short: ['Item'] },
          { oldValue: null, newValue: '3', column: ['Old'], short: ['Old'] },
          { oldValue: null, newValue: '4', column: ['New'], short: ['New'] },
        ],
        table: { caption: null, part: 'row', row: ['Grapes'], column: [] },
      },
      {
        kind: 'removed',
        count: 1,
        oldValue: '8',
        newValue: null,
        parts: undefined,
        table: { caption: null, part: 'cell', row: ['Plums'], column: ['Old'], short: ['Old'] },
      },
    ]);
    // Each cell is shown where it is.
    expect(items[0]!.newSpans).toHaveLength(2);
  });

  it('gives a row taken out its cells that have text, each with its column', () => {
    const older = [...FRUIT, ['Figs', '', '2']];
    const [item] = tableItems(compareTables(one(ruled(older)), one(ruled(FRUIT)), params));
    expect(item!.parts).toEqual([
      { oldValue: 'Figs', newValue: null, column: ['Item'], short: ['Item'] },
      { oldValue: '2', newValue: null, column: ['New'], short: ['New'] },
    ]);
  });
});
