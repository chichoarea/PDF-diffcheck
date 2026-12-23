import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { compareTables, pairTables, readsAsTable, tableItems, type TableChange } from './compare';
import { findTables, type Table, type TextRun } from './grid';
import { wholeTables, type Whole } from './whole';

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

/**
 * A table as a page sets it, 100 points a column, each row as high as its
 * lines take: the lines of a cell ('\n') 12 points apart, in the middle of the
 * cell, nothing on a blank one. A cell that begins with '^' goes on from the
 * one above it, one with '<' from the one on its left: no rule between them,
 * and no text of its own.
 */
function set(rows: string[][], { page = 0, top = 100 }: { page?: number; top?: number } = {}): Table {
  const at = (r: number, c: number) => rows[r]?.[c] ?? '|';
  const ys = [top];
  for (const row of rows) ys.push(ys.at(-1)! + 8 + 12 * Math.max(...row.map((text) => (text === '' ? 1 : text.split('\n').length))));
  const xs = Array.from({ length: rows[0]!.length + 1 }, (_, n) => 50 + 100 * n);
  const strokes = [line(xs[0]!, ys.at(-1)!, xs.at(-1)!, ys.at(-1)!), line(xs.at(-1)!, ys[0]!, xs.at(-1)!, ys.at(-1)!)];
  const runs: TextRun[] = [];
  rows.forEach((row, r) =>
    row.forEach((text, c) => {
      if (!text.startsWith('^')) strokes.push(line(xs[c]!, ys[r]!, xs[c + 1]!, ys[r]!));
      if (!text.includes('<')) strokes.push(line(xs[c]!, ys[r]!, xs[c]!, ys[r + 1]!));
      if (/^[\^<]*$/u.test(text)) return;
      let [down, right] = [1, 1];
      while (at(r + down, c).startsWith('^')) down++;
      while (/^\^?</u.test(at(r, c + right))) right++;
      const lines = text.split('\n');
      const [x, middle] = [(xs[c]! + xs[c + right]!) / 2, (ys[r]! + ys[r + down]!) / 2];
      lines.forEach((words, n) => {
        if (words.trim() === '') return;
        const width = [...words].reduce((w, ch) => w + (/[　-鿿]/u.test(ch) ? 10 : 5), 0);
        runs.push({ text: words, bbox: { x: x - width / 2, y: middle + 12 * (n - lines.length / 2) + 1, width, height: 10 }, angle: 0, size: 10 });
      });
    }),
  );
  const [table] = findTables(strokes, runs, page, { width: 842, height: 1190 }, params);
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

  it('names a row that shares its name by the cell beside it, but not by that one where it is what changed', () => {
    const pipes = (last: string, price: string) =>
      ruled([['Item', 'Size', 'Price'], ['Pipe', '100', '900'], ['Pipe', '200', '700'], ['Pipe', last, price], ['Valve', '50', '80']]);
    expect(changes(pipes('300', '800'), pipes('300', '850'))).toEqual(['cell changed [Pipe›300] × [Price]: 800 → 850']);
    expect(changes(pipes('300', '800'), pipes('350', '800'))).toEqual(['cell changed [Pipe] × [Size]: 300 → 350']);
    // The report says how many of the names are such cells.
    const items = [pipes('300', '850'), pipes('350', '800')].flatMap((newer) =>
      tableItems(compareTables(one(pipes('300', '800')), one(newer), params)),
    );
    expect(items.map(({ table }) => [table.row, table.beside])).toEqual([[['Pipe', '300'], 1], [['Pipe'], undefined]]);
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

  it('marks a row at its own height, beside the cell that goes on over other rows', () => {
    // 「Fruit」 is one cell over all of its rows: the frame of each row put in went round all of it.
    const older = [
      ['Kind', 'Item', 'Old'],
      ['Fruit', 'Apples', '10'],
      ['', 'Pears', '5'],
      ['', 'Plums', '8'],
      ['Nuts', 'Almonds', '3'],
    ];
    const newer = [...older.slice(0, 3), ['', 'Grapes', '3'], ['', 'Figs', '4'], ...older.slice(3)];
    const over = (...rows: number[]) => ({ joined: rows.map((row) => ({ row, column: 0 })) });
    const all = compareTables(one(ruled(older, over(1, 2))), one(ruled(newer, over(1, 2, 3, 4))), params);
    expect(all.map(({ part, kind, row }) => [part, kind, row.at(-1)])).toEqual([
      ['row', 'added', 'Grapes'],
      ['row', 'added', 'Figs'],
    ]);
    expect(all[0]!.newSpans).toEqual([{ page: 0, box: { x: 150, y: 160, width: 200, height: 20 } }]);
    expect(all[1]!.newSpans).toEqual([{ page: 0, box: { x: 150, y: 180, width: 200, height: 20 } }]);
    // …and where they would stand in the old table: under Pears, not under the last of the fruit.
    expect(all[0]!.oldSpans).toEqual([{ page: 0, box: { x: 150, y: 160, width: 200, height: 0 } }]);
    const back = compareTables(one(ruled(newer, over(1, 2, 3, 4))), one(ruled(older, over(1, 2))), params);
    expect(back[0]!.oldSpans).toEqual(all[0]!.newSpans);
    expect(back[0]!.newSpans).toEqual(all[0]!.oldSpans);
  });

  it('marks a column at its own width, whatever cell goes over it and the one beside it', () => {
    const older = [
      ['Item', 'Plan', 'Result'],
      ['Apples', '10', '12'],
      ['Pears', '5', '7'],
    ];
    const strokes = [
      ...[100, 120, 140, 160].map((y) => line(50, y, 450, y)),
      ...[50, 150, 250, 450].map((x) => line(x, 100, x, 160)),
      // One figure over the last two columns: no rule parts them in the row of the pears.
      line(350, 100, 350, 140),
    ];
    const texts = [
      ['Item', 'Plan', 'Result', 'Gross'],
      ['Apples', '10', '12', '14'],
      ['Pears', '5', '7', ''],
    ];
    const runs: TextRun[] = texts.flatMap((row, r) =>
      row.flatMap((text, c) =>
        text === '' ? [] : [{ text, bbox: { x: 55 + 100 * c, y: 105 + 20 * r, width: 5 * text.length, height: 10 }, angle: 0, size: 10 }],
      ),
    );
    const [newer] = findTables(strokes, runs, 0, { width: 595, height: 842 }, params);
    const added = compareTables(one(ruled(older)), one(newer!), params).find((change) => change.part === 'column');
    expect(added).toMatchObject({ kind: 'added' });
    expect(added!.newSpans).toEqual([{ page: 0, box: { x: 350, y: 100, width: 100, height: 60 } }]);
  });

  it('marks a column with the heading that is its own, not one over it and others that stay', () => {
    // Each row 20 points high: the table is at 100, its second line of headings at 120.
    const older = set([
      ['Item', 'Price', '<', 'Stock'],
      ['^', 'Old', 'New', '^'],
      ['Apples', '10', '12', '3'],
      ['Pears', '5', '7', '4'],
    ]);
    const newer = set([
      ['Item', 'Price', '<', '<', 'Stock'],
      ['^', 'Old', 'New', 'Net', '^'],
      ['Apples', '10', '12', '11', '3'],
      ['Pears', '5', '7', '6', '4'],
    ]);
    const [put, ...others] = compareTables(one(older), one(newer), params);
    expect(others).toEqual([]);
    expect(put).toMatchObject({ part: 'column', kind: 'added', column: ['Price', 'Net'], newValue: '11 | 6' });
    expect(put!.newSpans).toEqual([{ page: 0, box: { x: 350, y: 120, width: 100, height: 60 } }]);
    // Two under a heading that comes in with them: it is of both.
    const stocked = set([
      ['Item', 'Price', '<', 'Net', '<', 'Stock'],
      ['^', 'Old', 'New', 'Jan.', 'Feb.', '^'],
      ['Apples', '10', '12', '11', '10', '3'],
      ['Pears', '5', '7', '6', '8', '4'],
    ]);
    const both = compareTables(one(older), one(stocked), params);
    expect(both.map((change) => change.newSpans[0]!.box)).toEqual([
      { x: 350, y: 100, width: 100, height: 80 },
      { x: 450, y: 100, width: 100, height: 80 },
    ]);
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

  it('frames a row put in at the end of a group without the name of the group, and all of a group with it', () => {
    const doors = [['Kind', 'Code', 'Width'], ['Fire', 'FD1', '1000'], ['^', 'FD2', '1200'], ['^', 'FD3', '1500'], ['Plain', 'D1', '900'], ['^', 'D2', '950']];
    const span = (x: number, y: number, right: number, height: number) => [{ page: 0, box: { x, y, width: right - x, height } }];
    const all = one(set(doors));
    const [put] = compareTables(one(set(doors.filter((_, row) => row !== 3))), all, params);
    // What the row says is said whole: which group it is in, too.
    expect(put).toMatchObject({ part: 'row', kind: 'added', row: ['Fire', 'FD3'], newValue: 'Fire | FD3 | 1500' });
    expect([put!.oldSpans, put!.newSpans]).toEqual([span(150, 160, 350, 0), span(150, 160, 350, 20)]);
    const gone = compareTables(all, one(set(doors.slice(0, 4))), params);
    expect(gone.map((change) => change.oldSpans)).toEqual([span(50, 180, 350, 20), span(50, 200, 350, 20)]);
    expect(gone.map((change) => change.newSpans)).toEqual([span(50, 180, 350, 0), span(50, 180, 350, 0)]);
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

  it('pairs rows of the same name by what else is in them', () => {
    const rows = [
      ['Kind', 'Code', 'Range'],
      ['Room', 'T1', 'fifteen to thirty'],
      ['Room', 'T2', 'twenty to thirty'],
      ['Room', 'T3', 'ten to forty'],
    ];
    expect(changes(ruled(rows), ruled(rows.filter((_, n) => n !== 1)))).toEqual([
      'row removed [Room›T1] × []: Room | T1 | fifteen to thirty → null',
    ]);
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

describe('compareTables: two readings of one table', () => {
  it('does not part a row by its lines where the other file has it whole: a word more on a line of its own', () => {
    const rows = (work: string) => [
      ['呼び名', '形状', '工法', '所要量', '回数'],
      ['外装厚塗材C', '吹放し', '吹付け', '下塗材', '1'],
      ['外装厚塗材E', '平たん状\n凹凸状\nひき起こし', work, '下塗材\n主材\n上塗材', '1\n2\n2'],
    ];
    const [older, newer] = [set(rows('こて塗り\nローラー塗り')), set(rows('こて塗り\nローラー塗\nり'))];
    expect([older.rows, newer.rows]).toEqual([3, 5]);
    expect(changes(older, newer)).toEqual([]);
    expect(changes(newer, older)).toEqual([]);
  });

  it('takes a name on two lines beside a second line of a note as one row, where the other file has the name on one', () => {
    const rows = (name: string, note: string) => [
      ['種別', '記号', '備考'],
      ['継手', 'U', '同上'],
      [name, 'FJ' + '\n '.repeat(name.split('\n').length - 1), note],
    ];
    const older = set(rows('可とう継手', 'たわみ継手等'));
    const newer = set(rows('可とう\n継手', 'たわみ継手等\n種別を記入。'));
    expect(newer.rows).toBe(4);
    expect(changes(older, newer)).toEqual(['cell changed [可とう継手] × [備考]: たわみ継手等 → たわみ継手等種別を記入。']);
  });

  it('keeps the rows of figures on their lines though every one of them changed', () => {
    const rows = (figures: [string, string][]) => [
      ['科目', '前期', '当期'],
      ['売上高\n営業利益\n純利益', figures.map(([a]) => a).join('\n'), figures.map(([, b]) => b).join('\n')],
    ];
    const older = set(rows([['1,000', '1,250'], ['300', '360'], ['100', '125']]));
    const newer = set(rows([['1,250', '1,480'], ['360', '415'], ['125', '172']]));
    expect(changes(older, newer)).toHaveLength(6);
  });

  it('takes a row both files part by their lines, but at other words, as one with sentences in its cells', () => {
    const rows = (words: [string, string]) => [
      ['項目', '方法', '回数'],
      ['温度', '目視による。', '一回'],
      ['塩化\n物量', ...words],
    ];
    const older = set(rows(['次のいずれか\nの方法による。', '日に一回以\n上とする。']));
    const newer = set(rows(['次のいず\nれかの方法による。', '日に二\n回以上とする。']));
    expect([older.rows, newer.rows]).toEqual([4, 4]);
    expect(changes(older, newer)).toEqual(['cell changed [塩化物量] × [回数]: 日に一回以上とする。 → 日に二回以上とする。']);
  });

  it('keeps the rows of lines where a line more is a row more', () => {
    const rows = (lines: string[][]) => [
      ['一辺', 'V', 'A'],
      [0, 1, 2].map((c) => lines.map((row) => row[c]).join('\n')),
    ];
    const three = [
      ['1.00', '1044', '1077'],
      ['1.50', '1566', '1616'],
      ['2.00', '2088', '2154'],
    ];
    const added = 'row added [2.00] × []: null → 2.00 | 2088 | 2154';
    expect(changes(set(rows(three.slice(0, 2))), set(rows(three)))).toEqual([added]);
    expect(changes(set(rows(three.slice(0, 1))), set(rows(three)))).toEqual([
      'row added [1.50] × []: null → 1.50 | 1566 | 1616',
      added,
    ]);
  });

  it('keeps two rows whole that have a cell of lines each, where the other file has one such cell for both', () => {
    const rows = (...last: string[][]) => [
      ['呼び名', '形状', '工法', '所要量', '回数'],
      ['薄塗材', '砂壁状', '吹付け', '下塗材0.1\n主材1.0', '1\n1'],
      ...last,
    ];
    const lines = (figure: string) => [`下塗材0.1\n増塗材${figure}\n主材1.7`, '1\n1\n2'];
    const kinds = '防水形塗材CE\n防水形塗材RE\n防水形塗材E';
    const older = set(rows([kinds, '凹凸状', '吹付け', ...lines('0.9')], ['^', 'ゆず肌状', 'ローラー', '^', '^']));
    const newer = set(rows([kinds, '凹凸状', '吹付け', ...lines('0.6')], ['^', 'ゆず肌状', 'ローラー', ...lines('0.6')]));
    expect(newer.rows).toBeGreaterThan(older.rows);
    const both = (row: string) => `cell changed [防水形塗材CE 防水形塗材RE 防水形塗材E›${row}] × [所要量]: 下塗材0.1 増塗材0.9 主材1.7 → 下塗材0.1 増塗材0.6 主材1.7`;
    expect(changes(older, newer)).toEqual([both('凹凸状'), both('ゆず肌状')]);
  });

  it('keeps a note over several rows whole where the lines of the other file stand one in each', () => {
    // 「記事」 of the first kind over three rows: two lines in one file, three in the other.
    const rows = (note: string) => [
      ['記号', '寸法', '記事'],
      ['FA', '100', note],
      ['FB', '200', '^'],
      ['FC', '300', '^'],
      ['GA', '400', '別図による。'],
    ];
    const older = set(rows('Fは送風機付き。\n表示は記号とする。'));
    const newer = set(rows('Fは送風\n機付き。\n表示は記号とする。'));
    expect(changes(older, newer)).toEqual([]);
  });

  it('takes as many rows for the header in both files', () => {
    // 「記号」 over both rows of the header in the one, ruled off under itself in the other.
    const rows = (under: string, taken: number) => [
      ['名称', '<', '記号', '仕様', '<'],
      ['区分', '形式', under, '適用', '範囲'],
      ...[
        ['電気式', '室内形', 'T1', '暖房専用', '15~30'],
        ['電気式', '室内形', 'T2', '冷房専用', '20~30'],
        ['電気式', '挿入形', 'T3', '暖房専用', '15~45'],
      ].slice(taken),
    ];
    const [older, newer] = [set(rows('^', 0)), set(rows('', 1))];
    expect([older.head, newer.head]).toEqual([2, 1]);
    expect(changes(older, newer)).toEqual(['row removed [電気式›室内形›T1] × []: 電気式 | 室内形 | T1 | 暖房専用 | 15~30 → null']);
  });

  it('compares the names of the columns, not the cells they are parted into', () => {
    const parted = [
      ['記号', '容量', '板厚', '<'],
      ['^', '(L)', 't1', 't2'],
      ['A', '100', '3', '4'],
      ['B', '200', '3', '5'],
    ];
    const joined = [
      ['記号', '容量\n(L)', '板厚', '<'],
      ['^', '^', 't1', 't2'],
      ['A', '100', '3', '4'],
      ['B', '200', '3', '5'],
    ];
    expect(changes(set(parted), set(joined))).toEqual([]);
    // What changed is said once, whatever columns it is over; of the names, the cells that changed.
    const renamed = joined.map((row) => row.map((text) => (text === '板厚' ? '呼び厚さ' : text === 't2' ? 't3' : text)));
    expect(changes(set(parted), set(renamed))).toEqual([
      'head changed [] × [呼び厚さ]: 板厚 → 呼び厚さ',
      'head changed [] × [呼び厚さ›t3]: t2 → t3',
    ]);
  });

  it('gives a column taken out only the cells of its own, not one over all of the columns', () => {
    const rows = [
      ['記号', 'L', 'W', 'H'],
      ['A', '1,500', '1,600', '950'],
      ['B', '(1)に同じ', '<', '<'],
    ];
    const newer = [
      ['記号', 'L', 'H'],
      ['A', '1,500', '950'],
      ['B', '(1)に同じ', '<'],
    ];
    expect(changes(set(rows), set(newer))).toEqual(['column removed [] × [W]: 1,600 → null']);
  });

  it('names the rows of a table set in two halves side by side by the half they are in', () => {
    const rows = (last: string) => [
      ['支持質量', '寸法', '支持質量', '寸法'],
      ['240kg', '500', '60kg', '500'],
      ['500kg', '1000', '125kg', last],
    ];
    expect(changes(set(rows('1000')), set(rows('1500')))).toEqual(['cell changed [125kg] × [寸法]: 1000 → 1500']);
    // Changes of both halves on one line are two items: they are of two rows.
    const [older, newer] = [set(rows('1000')), set(rows('1500').map((row) => row.map((text) => (text === '1000' ? '1200' : text))))];
    expect(tableItems(compareTables(one(older), one(newer), params)).map((item) => item.table.row)).toEqual([['500kg'], ['125kg']]);
  });

  it('says only the rows put in to a table set in two halves, though the rows after them went over to the other half', () => {
    const half = (rows: string[][]) => {
      const lines = Math.ceil(rows.length / 2);
      return set([
        ['支持質量', '寸法', '支持質量', '寸法'],
        ...Array.from({ length: lines }, (_, n) => [...rows[n]!, ...(rows[lines + n] ?? ['', ''])]),
      ]);
    };
    const rows = [
      ['240kg', '500'],
      ['500kg', '1000'],
      ['60kg', '510'],
      ['125kg', '1010'],
    ];
    // 「500kg」 is the last of the first half in the one, the first of the second in the other.
    const newer = [rows[0]!, ['300kg', '700'], ['350kg', '800'], ...rows.slice(1)];
    expect(changes(half(rows), half(newer))).toEqual([
      'row added [300kg] × []: null → 300kg | 700',
      'row added [350kg] × []: null → 350kg | 800',
    ]);
  });

  it('marks a column put in to a table set in two halves in both of them', () => {
    const rows = [
      ['支持質量', '寸法', '支持質量', '寸法'],
      ['240kg', '500', '60kg', '510'],
      ['500kg', '1000', '125kg', '1010'],
    ];
    const newer = rows.map((row, n) => {
      const more = n === 0 ? ['質量', '質量'] : [`${n}.1`, `${n}.2`];
      return [row[0]!, row[1]!, more[0]!, row[2]!, row[3]!, more[1]!];
    });
    const [change, ...others] = compareTables(one(set(rows)), one(set(newer)), params);
    expect(others).toEqual([]);
    expect([change!.part, change!.kind, change!.column, change!.newValue]).toEqual(['column', 'added', ['質量'], '1.1 | 2.1 | 1.2 | 2.2']);
    expect(change!.newSpans).toHaveLength(2);
    const [left, right] = change!.newSpans.map((span) => span.box);
    expect(left!.x + left!.width).toBeLessThan(right!.x);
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

  it('names the table of a change by its title and the unit of its figures', () => {
    const older = [['(単位:億円)', 'Old', 'New'], ['Apples', '10', '12'], ['Pears', '5', '7']];
    const newer = [older[0]!, ['Apples', '10', '13'], older[2]!];
    const [change] = compareTables(one(ruled(older, { caption: '損益' })), one(ruled(newer, { caption: '損益' })), params);
    expect(change!.caption).toBe('損益 (単位:億円)');
  });

  it('gives a column put in its cells that have text, each with its row', () => {
    const newer = FRUIT.map((row, r) => [...row.slice(0, 2), ['Mid', '11', '6', ''][r]!, row[2]!]);
    const [item] = tableItems(compareTables(one(ruled(FRUIT)), one(ruled(newer)), params));
    expect(item!.table.part).toBe('column');
    expect(item!.parts).toEqual([
      { oldValue: null, newValue: '11', row: ['Apples'] },
      { oldValue: null, newValue: '6', row: ['Pears'] },
    ]);
  });

  it('names a cell over two rows of a column taken out by both of them, not by the first', () => {
    const older = [
      ['Item', 'Old', 'Note', 'New'],
      ['Apples', '10', 'same', '12'],
      ['Pears', '5', '', '7'],
      ['Plums', '8', 'stone', '9'],
    ];
    const [item] = tableItems(compareTables(one(ruled(older, { joined: [{ row: 1, column: 2 }] })), one(ruled(FRUIT)), params));
    expect(item!.parts).toEqual([
      { oldValue: 'same', newValue: null, row: ['Apples – Pears'] },
      { oldValue: 'stone', newValue: null, row: ['Plums'] },
    ]);
  });

  it('names a cell over several rows or columns by all of them, where it is over them in both files', () => {
    const rows = [
      ['Item', 'Old', 'Change', '<'],
      ['^', '^', 'amount', 'share'],
      ['Apples', '10', '2', '20%'],
      ['Pears', '5', 'none', '<'],
      ['Plums', '8', '1', '12%'],
      ['Figs', '6', '2', '33%'],
      ['Quinces', '4', 'by hand', '<'],
      ['Medlars', '3', '^', '^<'],
    ];
    const said = (newer: string[][]) =>
      tableItems(compareTables(one(set(rows)), one(set(newer)), params)).map(({ table, oldValue, newValue }) => [table.row, table.column, oldValue, newValue]);
    const change = (at: [number, number], text: string, more: [number, number, string][] = []) =>
      rows.map((cells, r) => cells.map((cell, c) => (r === at[0] && c === at[1] ? text : (more.find(([y, x]) => y === r && x === c)?.[2] ?? cell))));
    expect(said(change([3, 2], '0.4 pt'))).toEqual([[['Pears'], ['Change'], 'none', '0.4 pt']]);
    expect(said(change([6, 2], 'by post'))).toEqual([[['Quinces – Medlars'], ['Change'], 'by hand', 'by post']]);
    // Parted into two in the new file: each of them is what changed.
    const [parted] = tableItems(compareTables(one(set(rows)), one(set(change([3, 2], '1', [[3, 3, '20%']]))), params));
    expect(parted!.parts).toEqual([
      { oldValue: 'none', newValue: '1', column: ['Change', 'amount'], short: ['amount'] },
      { oldValue: 'none', newValue: '20%', column: ['Change', 'share'], short: ['share'] },
    ]);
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
