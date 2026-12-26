import { describe, expect, it } from 'vitest';
import { csvCell, reportToCsv, type CsvLabels } from './exportCsv';
import type { ChangeItem, PageReport } from './report';

const labels: CsvLabels = {
  header: ['番号', '旧ページ', '新ページ', '種別', '旧', '新', '状態', 'メモ'],
  kind: { added: '追加', removed: '削除', changed: '変更', moved: '移動のみ', unexplained: '未説明' },
  status: { unreviewed: '未確認', approved: '問題なし', rejected: '要対応', dismissed: '誤検出' },
  sheet: ['図番', '図名'],
  printed: ['旧の紙面ページ番号', '新の紙面ページ番号'],
  place: '位置',
  placeOf: ({ where }) => where?.figure ?? (where ? 'ページ右上' : ''),
  strokes: (count) => `線分 ${count}`,
  mark: (name) => `記号「${name}」`,
  markTurned: ({ turn, flipped }) => `${flipped ? '左右反転 ' : ''}${turn}°`,
  figure: (lines, texts) => `図（線分 ${lines}本、文字 ${texts}件）`,
  figureScaled: (percent) => `図の大きさ ${percent}%`,
  page: 'ページ',
  movedText: '移動',
  apart: (kind) => `${kind}（内容は別）`,
  restyled: '書式変更',
  // No-break spaces, as the texts of the screen have them.
  restyledTo: ({ size, turn }) =>
    `${size ? `${size[0]}\u00a0→\u00a0${size[1]}\u00a0pt` : ''}${turn === null ? '' : `turned ${turn}°`}`,
  movedChanged: '移動・変更',
  renumbered: '番号変更',
  inHeader: (kind) => `ヘッダー ${kind}`,
  inFooter: (kind) => `フッター ${kind}`,
  inTable: (kind) => `表 ${kind}`,
  tableRow: (kind) => `表の行 ${kind}`,
  tableColumn: (kind) => `表の列 ${kind}`,
  wholeTable: (kind) => `表全体 ${kind}`,
  relaid: 'レイアウト変更',
  tableNames: ['表', '行', '列'],
  tableHead: '見出し',
  several: (kind, count) => `${kind}（${count}か所）`,
  changes: '変更箇所',
  context: '前後の文',
  pageRuns: (runs) => runs.join('・'),
  history: ['変更内容', '変更前', '変更後', '記入'],
  writtenBy: { tool: 'ツール', ai: 'AI', unsure: 'AI（要確認）', person: '手入力' },
  part: {
    changed: (oldValue, newValue) => `${oldValue} → ${newValue}`,
    added: (value) => `「${value}」追加`,
    removed: (value) => `「${value}」削除`,
  },
};

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: '910',
  newValue: '1820',
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});

/** Page pairs as the Report lists them: each file's own page index, or null. */
const pages = (...pairs: [old: number | null, now: number | null][]) =>
  pairs.map(([old, now]) => ({ old, new: now }) as PageReport);
const same = pages([0, 0], [1, 1], [2, 2]);

const lines = (csv: string) => csv.replace(/^﻿/, '').split('\r\n');

describe('csvCell', () => {
  it('leaves plain values alone', () => {
    expect(csvCell('1820')).toBe('1820');
    expect(csvCell('筋かい')).toBe('筋かい');
    expect(csvCell('')).toBe('');
  });
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('2" pipe')).toBe('"2"" pipe"');
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(csvCell(' padded ')).toBe('" padded "');
  });
  it('keeps a spreadsheet from running a value as a formula', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('+cmd|x')).toBe("'+cmd|x");
    expect(csvCell('-A1')).toBe("'-A1");
    expect(csvCell('=a,b')).toBe('"\'=a,b"');
  });
  it('leaves numbers alone that a spreadsheet shows as they are written', () => {
    expect(csvCell('-10')).toBe('-10');
    expect(csvCell('-1,820')).toBe('"-1,820"');
    expect(csvCell('0')).toBe('0');
    expect(csvCell('0.5')).toBe('0.5');
    expect(csvCell('12.25')).toBe('12.25');
    expect(csvCell('5%')).toBe('5%');
  });
  // The preamble that a consolidated act leaves out: 45,000 characters, and a
  // cell of Excel holds 32,767.
  it('cuts a value short that is longer than a cell of Excel holds, and says so with …', () => {
    // What the cell holds, read back.
    const content = (cell: string) => (cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell);
    const cell = csvCell('Whereas the internal market … '.repeat(1500));
    expect(content(cell)).toHaveLength(32767);
    expect(cell.endsWith('…')).toBe(true);
    expect(cell.startsWith('Whereas the internal market')).toBe(true);
    // Guarded and quoted, the apostrophe counted in.
    const guarded = csvCell(`=${'"x", '.repeat(8000)}`);
    expect(guarded.startsWith(`"'=`)).toBe(true);
    expect(content(guarded)).toHaveLength(32767);
    // Not across the two halves of a character outside the BMP.
    expect(content(csvCell('x'.repeat(32765) + '𠮷'.repeat(3)))).toBe(`${'x'.repeat(32765)}…`);
    expect(csvCell('x'.repeat(32767))).toBe('x'.repeat(32767));
  });

  it('keeps a value as written where Excel would open it as another number, a date or a time', () => {
    // Opened in Excel these would be -1, -12.5, 3, 1.5, -0.5, 2%, 7, 0.5,
    // 100000, 1.23457E+11, 4 March, 2 January, a date, 10:30 as a time, TRUE.
    for (const value of [
      '(1)',
      '(12.5)',
      '3.0',
      '1.50',
      '-0.50',
      '2.0%',
      '007',
      '+0.5',
      '1E5',
      '123456789012',
      '3/4',
      '1-2',
      '2026-12-19',
      '10:30',
      'true',
    ]) {
      expect(csvCell(value)).toBe(`'${value}`);
    }
    expect(csvCell('(1,820)')).toBe(`"'(1,820)"`);
  });
});

describe('reportToCsv', () => {
  it('starts with a byte order mark and the header, and ends each row with CRLF', () => {
    const csv = reportToCsv({ items: [], pages: [] }, labels);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toBe('﻿番号,旧ページ,新ページ,種別,旧,新,状態,メモ\r\n');
  });

  it('writes one row per item: number, old page, new page, kind, old, new, status, note', () => {
    const csv = reportToCsv({
      pages: same,
      items: [
        item({ review: { status: 'approved', note: '寸法変更、了解' } }),
        item({ page: 2, kind: 'removed', oldValue: '筋かい', newValue: null }),
        item({ page: 2, kind: 'moved', oldValue: 'NOTE', newValue: 'NOTE', review: { status: 'rejected', note: 'a,b' } }),
      ],
    }, labels);
    expect(lines(csv).slice(1, 4)).toEqual([
      '1,1,1,変更,910,1820,問題なし,寸法変更、了解',
      '2,3,3,削除,筋かい,,未確認,',
      '3,3,3,移動のみ,NOTE,NOTE,要対応,"a,b"',
    ]);
  });

  it('gives every page of the same change on several pages, in each file, in runs', () => {
    const csv = reportToCsv({
      // The new file has a page more at the front.
      pages: pages([0, 1], [1, 2], [2, 3], [3, 4], [4, 5]),
      items: [item({ page: 0, repeats: [1, 2, 4], review: { status: 'approved', note: '' } }), item({ page: 3 })],
    }, labels);
    expect(lines(csv).slice(1, 3)).toEqual(['1,1–3・5,2–4・6,変更,910,1820,問題なし,', '2,4,5,変更,910,1820,未確認,']);
  });

  it('says where on its sheet a change is, next to the pages, where the report tells it of any', () => {
    const where = { part: { x: 2, y: 0 } } as const;
    const table = { part: 'cells', caption: '建具表', row: ['AW-1'], column: ['数量'] } as const;
    const items = [
      item({ where: { ...where, figure: '1階平面図' } }),
      item({ id: 'p1-2', target: 'table', oldValue: '3', newValue: '4', table: table as unknown as ChangeItem['table'], where }),
      item({ id: 'p2-1', page: 1, target: 'page', kind: 'added', oldValue: null, newValue: null }),
    ];
    const rows = lines(reportToCsv({ items, pages: pages([0, 0], [null, 1]) }, labels));
    expect(rows[0]).toBe('番号,旧ページ,新ページ,位置,種別,旧,新,表,行,列,状態,メモ');
    expect(rows[1]).toBe('1,1,1,1階平面図,変更,910,1820,,,,未確認,');
    // Of a change in a table too, a line for each cell of it; of a whole page there is nothing to tell.
    expect(rows[2]).toBe('2,1,1,ページ右上,表 変更,3,4,建具表,AW-1,数量,未確認,');
    expect(rows[3]).toBe('3,,2,,追加,,ページ,,,,未確認,');
  });

  it('gives the page number each file has for the page, and none where it has no such page', () => {
    const csv = reportToCsv({
      // Old page 2 was taken out; from there on the new file is one page behind.
      pages: pages([0, 0], [1, null], [2, 1], [null, 2]),
      items: [
        item({ page: 1, target: 'page', kind: 'removed', oldValue: null, newValue: null }),
        item({ page: 2 }),
        item({ page: 3, target: 'page', kind: 'added', oldValue: null, newValue: null }),
      ],
    }, labels);
    expect(lines(csv).slice(1, 4)).toEqual([
      '1,2,,削除,ページ,,未確認,',
      '2,3,2,変更,910,1820,未確認,',
      '3,,3,追加,,ページ,未確認,',
    ]);
  });

  it('writes a flowing-text Report by the page of each file an item is at', () => {
    const at = (page: number) => [{ page, box: { x: 0, y: 0, width: 10, height: 10 } }];
    const csv = reportToCsv({
      mode: 'flow',
      pages: [],
      items: [
        item({ id: 'h1', target: 'header', oldValue: '第2版', newValue: '第3版', oldSpans: at(0), newSpans: at(0) }),
        item({
          id: 't1',
          page: 4,
          oldValue: '30日',
          newValue: '60日',
          count: 3,
          parts: [
            { oldValue: '30日', newValue: '60日' },
            { oldValue: null, newValue: '原則として' },
            { oldValue: '2部', newValue: '3部' },
          ],
          oldSpans: at(3),
          newSpans: at(4),
          context: '提出は60日以内とし、原則として3部とする。',
        }),
        item({ id: 't2', page: 4, kind: 'removed', oldValue: '削った文。', newValue: null, oldSpans: at(3), newSpans: at(4) }),
        item({ id: 't3', page: 9, kind: 'moved', oldValue: '動いた文。', newValue: '動いた文。', oldSpans: at(2), newSpans: at(9) }),
        item({ id: 'h2', target: 'footer', kind: 'added', oldValue: null, newValue: '社外秘', oldSpans: [], newSpans: at(0) }),
      ],
    }, labels);
    // Two columns more than page by page: what changed, where the two values do
    // not show it; and the sentence it is in, where the value is only part of one.
    expect(lines(csv)[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,変更箇所,前後の文,状態,メモ');
    expect(lines(csv).slice(1, 6)).toEqual([
      '1,,,ヘッダー 変更,第2版,第3版,,,未確認,',
      '2,4,5,変更（3か所）,30日 /  / 2部,60日 / 原則として / 3部,,提出は60日以内とし、原則として3部とする。,未確認,',
      '3,4,5,削除,削った文。,,,,未確認,',
      '4,3,10,移動,動いた文。,動いた文。,,,未確認,',
      '5,,,フッター 追加,,社外秘,,,未確認,',
    ]);
  });

  it('writes a change to a table a line per cell: its value, its table, row and column in columns of their own', () => {
    const at = (page: number) => [{ page, box: { x: 0, y: 0, width: 10, height: 10 } }];
    const table = (part: 'cell' | 'head' | 'row' | 'column', row: string[], column: string[]) => ({
      caption: '数量表',
      part,
      row,
      column,
    });
    const csv = reportToCsv(
      {
        mode: 'flow',
        pages: [],
        items: [
          item({
            id: 'c1',
            target: 'table',
            oldValue: '0.39',
            newValue: '0.4',
            count: 3,
            parts: [
              { oldValue: '0.39', newValue: '0.4', column: ['コンクリート量', 'V(m3/m)'] },
              { oldValue: '1.31', newValue: '1.3', column: ['型枠面積', 'A(m2/m)'] },
              { oldValue: null, newValue: '2.5', column: ['鉄筋'] },
            ],
            oldSpans: at(2),
            newSpans: at(2),
            table: table('cell', ['71 A 1'], []),
          }),
          item({ id: 'c2', target: 'table', oldValue: '3.09', newValue: '3.1', oldSpans: at(2), newSpans: at(2), table: table('cell', ['コンクリート'], ['ブロック', '118型']) }),
          item({
            id: 'c3',
            target: 'table',
            kind: 'added',
            oldValue: null,
            newValue: '11 B 2 | 0.5',
            parts: [
              { oldValue: null, newValue: '11 B 2', column: ['型式'] },
              { oldValue: null, newValue: '0.5', column: ['コンクリート量'] },
            ],
            oldSpans: at(2),
            newSpans: at(2),
            table: table('row', ['11 B 2'], []),
          }),
          item({
            id: 'c4',
            target: 'table',
            kind: 'removed',
            oldValue: '必需 | 可选',
            newValue: null,
            parts: [
              { oldValue: '必需', newValue: null, row: ['底图数据'] },
              { oldValue: '可选', newValue: null, row: ['专题数据'] },
            ],
            oldSpans: at(2),
            newSpans: at(2),
            table: { ...table('column', [], ['必需/', '可选']), caption: null },
          }),
          item({ id: 'c5', target: 'table', oldValue: '序', newValue: '序号', oldSpans: at(2), newSpans: at(2), table: table('head', [], ['序']) }),
          item({ id: 't1', oldValue: '2週間', newValue: '1週間', context: '2週間前までに届け出る。', oldSpans: at(3), newSpans: at(3) }),
        ],
      },
      labels,
    );
    expect(lines(csv)[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,変更箇所,前後の文,表,行,列,状態,メモ');
    // A line for each cell, with the number of its item: a value a cell, which
    // Excel reads as it is, and the names of its row and column beside it. Each
    // says what was done to its cell; the values say it all, the two columns
    // after them stay empty.
    expect(lines(csv).slice(1, 11)).toEqual([
      '1,3,3,表 変更,0.39,0.4,,,数量表,71 A 1,コンクリート量 V(m3/m),未確認,',
      '1,3,3,表 変更,1.31,1.3,,,数量表,71 A 1,型枠面積 A(m2/m),未確認,',
      '1,3,3,表 追加,,2.5,,,数量表,71 A 1,鉄筋,未確認,',
      '2,3,3,表 変更,3.09,3.1,,,数量表,コンクリート,ブロック 118型,未確認,',
      '3,3,3,表の行 追加,,11 B 2,,,数量表,11 B 2,型式,未確認,',
      '3,3,3,表の行 追加,,0.5,,,数量表,11 B 2,コンクリート量,未確認,',
      '4,3,3,表の列 削除,必需,,,,,底图数据,必需/ 可选,未確認,',
      '4,3,3,表の列 削除,可选,,,,,专题数据,必需/ 可选,未確認,',
      '5,3,3,表 変更,序,序号,,,数量表,見出し,序,未確認,',
      '6,4,4,変更,2週間,1週間,,2週間前までに届け出る。,,,,未確認,',
    ]);
    // Page by page too, after the values; and none where no change is in a table.
    const fixed = reportToCsv({ pages: [], items: [item({ table: table('cell', ['71 A 1'], ['数量']) })] }, labels);
    expect(lines(fixed)[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,表,行,列,状態,メモ');
    expect(lines(fixed)[1]).toBe('1,,,変更,910,1820,数量表,71 A 1,数量,未確認,');
    expect(lines(reportToCsv({ pages: [], items: [item({})] }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,状態,メモ');
  });

  it('writes a change to a table of a sheet a line per cell too, and a whole table put in or taken out a line per row', () => {
    const table = (part: 'cell' | 'row' | 'table', row: string[] = []) => ({ caption: '部材リスト', part, row, column: [] });
    const text = '符号 | 数量\nC1 | 12';
    const look = (size: number) => ({ size, angle: 0 });
    const items = [
      item({
        target: 'table',
        oldValue: '10',
        newValue: '12',
        count: 2,
        parts: [
          { oldValue: '10', newValue: '12', column: ['数量'] },
          { oldValue: null, newValue: 'M20', column: ['備考'] },
        ],
        table: table('cell', ['G2']),
      }),
      item({
        target: 'table',
        kind: 'removed',
        oldValue: 'V1 | 6',
        newValue: null,
        parts: [
          { oldValue: 'V1', newValue: null, column: ['符号'] },
          { oldValue: '6', newValue: null, column: ['数量'] },
        ],
        table: table('row', ['V1']),
      }),
      item({ target: 'table', kind: 'added', oldValue: null, newValue: text, table: table('table') }),
      item({ target: 'table', oldValue: text, newValue: text, count: 6, oldAttrs: look(8), newAttrs: look(7), table: table('table') }),
      item({ target: 'table', kind: 'moved', oldValue: text, newValue: text, table: table('table') }),
      item({ target: 'table', kind: 'moved', oldValue: text, newValue: text, table: { ...table('table'), relaid: true } }),
      item({ target: 'table', kind: 'moved', oldValue: text, newValue: text.replace('12', '14'), table: table('table') }),
    ];
    expect(lines(reportToCsv({ pages: same, items }, labels)).slice(0, 11)).toEqual([
      '番号,旧ページ,新ページ,種別,旧,新,変更箇所,表,行,列,状態,メモ',
      '1,1,1,表 変更,10,12,,部材リスト,G2,数量,未確認,',
      '1,1,1,表 追加,,M20,,部材リスト,G2,備考,未確認,',
      '2,1,1,表の行 削除,V1,,,部材リスト,V1,符号,未確認,',
      '2,1,1,表の行 削除,6,,,部材リスト,V1,数量,未確認,',
      // All it says, a line for each of its rows.
      '3,1,1,表全体 追加,,符号 | 数量,,部材リスト,,,未確認,',
      '3,1,1,表全体 追加,,C1 | 12,,部材リスト,,,未確認,',
      // It says what it said: what stands at its top tells which it is.
      '4,1,1,表全体 書式変更,符号 | 数量,符号 | 数量,8 → 7 pt,部材リスト,,,未確認,',
      '5,1,1,表全体 移動のみ,符号 | 数量,符号 | 数量,,部材リスト,,,未確認,',
      '6,1,1,表全体 レイアウト変更,符号 | 数量,符号 | 数量,,部材リスト,,,未確認,',
      '7,1,1,表全体 移動（内容は別）,符号 | 数量,符号 | 数量,,部材リスト,,,未確認,',
    ]);
    // No look changed: no column for it.
    expect(lines(reportToCsv({ pages: same, items: items.slice(0, 2) }, labels)).slice(0, 2)).toEqual([
      '番号,旧ページ,新ページ,種別,旧,新,表,行,列,状態,メモ',
      '1,1,1,表 変更,10,12,部材リスト,G2,数量,未確認,',
    ]);
  });

  it('leaves a value column empty where every change of the sentence has nothing on that side', () => {
    const csv = reportToCsv({
      mode: 'flow',
      pages: [],
      items: [
        item({
          kind: 'removed',
          oldValue: '速やかに',
          newValue: null,
          count: 2,
          parts: [{ oldValue: '速やかに', newValue: null }, { oldValue: '書面で', newValue: null }],
        }),
      ],
    }, labels);
    expect(lines(csv)[1]).toBe('1,,,削除（2か所）,速やかに / 書面で,,,,未確認,');
  });

  it('writes a sentence that changed in many places whole, as it was and as it is', () => {
    const csv = reportToCsv({
      mode: 'flow',
      pages: [],
      items: [
        item({
          oldValue: '受注者は、30日以内に書面で報告する。',
          newValue: '受注者は、原則として60日以内に報告する。',
          count: 3,
          sentence: true,
          parts: [
            { oldValue: null, newValue: '原則として' },
            { oldValue: '30日', newValue: '60日' },
            { oldValue: '書面で', newValue: null },
          ],
        }),
      ],
    }, labels);
    // Two long sentences side by side do not show where they differ: that is said beside them.
    expect(lines(csv)[1]).toBe(
      '1,,,変更（3か所）,受注者は、30日以内に書面で報告する。,受注者は、原則として60日以内に報告する。,' +
        '「原則として」追加 / 30日 → 60日 / 「書面で」削除,,未確認,',
    );
  });

  it('writes a list that was numbered anew as one row: from which numbers to which', () => {
    const csv = reportToCsv({
      mode: 'flow',
      pages: [],
      items: [
        item({
          oldValue: '(4)–(10)',
          newValue: '(3)–(9)',
          count: 7,
          renumbered: true,
          parts: [{ oldValue: '(4)', newValue: '(3)' }, { oldValue: '(5)', newValue: '(4)' }],
        }),
      ],
    }, labels);
    expect(lines(csv)[1]).toBe('1,,,番号変更（7か所）,(4)–(10),(3)–(9),,,未確認,');
  });

  it('says of text that moved whether it also changed, and gives it as it was and as it is', () => {
    const csv = reportToCsv({
      mode: 'flow',
      pages: [],
      items: [
        item({
          kind: 'moved',
          oldValue: 'Within three days.',
          newValue: 'Within six days.',
          parts: [{ oldValue: 'three', newValue: 'six' }],
        }),
        item({
          kind: 'moved',
          oldValue: 'One and two.',
          newValue: 'Three and four.',
          parts: [{ oldValue: 'One', newValue: 'Three' }, { oldValue: 'two', newValue: 'four' }],
        }),
      ],
    }, labels);
    expect(lines(csv).slice(1, 3)).toEqual([
      '1,,,移動・変更,Within three days.,Within six days.,three → six,,未確認,',
      '2,,,移動・変更,One and two.,Three and four.,One → Three / two → four,,未確認,',
    ]);
  });

  it('says of text that only looks different (another size or place) that it was restyled', () => {
    const csv = reportToCsv({ pages: same, items: [item({ oldValue: '910', newValue: '910' })] }, labels);
    expect(lines(csv)[1]).toBe('1,1,1,書式変更,910,910,未確認,');
  });

  it('says what of its look changed in a column of its own, there where any text was restyled', () => {
    const look = (size: number, angle = 0) => ({ size, angle });
    const items = [
      item({}),
      item({ oldValue: '配管', newValue: '配管', oldAttrs: look(11.04), newAttrs: look(10.32) }),
      item({ oldValue: '20', newValue: '20', oldAttrs: look(10), newAttrs: look(10, -90) }),
    ];
    expect(lines(reportToCsv({ pages: same, items }, labels)).slice(0, 4)).toEqual([
      '番号,旧ページ,新ページ,種別,旧,新,変更箇所,状態,メモ',
      '1,1,1,変更,910,1820,,未確認,',
      '2,1,1,書式変更,配管,配管,11 → 10.3 pt,未確認,',
      '3,1,1,書式変更,20,20,turned -90°,未確認,',
    ]);
    // The columns do not depend on what is kept: the same file whatever the list was narrowed to.
    const narrowed = reportToCsv({ pages: same, items }, labels, (one) => one.oldValue === '910');
    expect(lines(narrowed).slice(0, 2)).toEqual(['番号,旧ページ,新ページ,種別,旧,新,変更箇所,状態,メモ', '1,1,1,変更,910,1820,,未確認,']);
    expect(lines(reportToCsv({ pages: same, items: items.slice(0, 1) }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,状態,メモ');
  });

  it('says of the notes of a sheet what flowing text says: how many places, new numbers, and the sentence around a change', () => {
    const items = [
      item({ oldValue: '25mm', newValue: '40mm', context: '保温の厚さは、40mmとする。' }),
      item({
        oldValue: '25mm',
        newValue: '40mm',
        count: 2,
        parts: [
          { oldValue: '25mm', newValue: '40mm', span: 0 },
          { oldValue: null, newValue: '鋼板', span: 1 },
        ],
      }),
      item({
        oldValue: 'A。',
        newValue: 'B。',
        count: 2,
        sentence: true,
        parts: [
          { oldValue: 'a', newValue: 'b' },
          { oldValue: 'c', newValue: null },
        ],
      }),
      item({ oldValue: '(イ)–(ハ)', newValue: '(ア)–(ウ)', count: 3, renumbered: true, parts: [{ oldValue: '(イ)', newValue: '(ア)', span: 0 }] }),
      item({ kind: 'moved', oldValue: '注1', newValue: '注1' }),
      item({ kind: 'moved', oldValue: '注2', newValue: '注2', relaid: true }),
      // Another text in the two columns is not 「only moved」: what changed in it has a line of its own.
      item({ kind: 'moved', oldValue: '注3 25mm', newValue: '注3 40mm' }),
      item({ kind: 'moved', oldValue: '注4 25mm', newValue: '注4 40mm', relaid: true }),
    ];
    expect(lines(reportToCsv({ pages: same, items }, labels)).slice(0, 9)).toEqual([
      '番号,旧ページ,新ページ,種別,旧,新,変更箇所,前後の文,状態,メモ',
      '1,1,1,変更,25mm,40mm,,保温の厚さは、40mmとする。,未確認,',
      '2,1,1,変更（2か所）,"25mm / ",40mm / 鋼板,,,未確認,',
      '3,1,1,変更（2か所）,A。,B。,a → b / 「c」削除,,未確認,',
      '4,1,1,番号変更（3か所）,(イ)–(ハ),(ア)–(ウ),,,未確認,',
      '5,1,1,移動のみ,注1,注1,,,未確認,',
      '6,1,1,レイアウト変更,注2,注2,,,未確認,',
      '7,1,1,移動（内容は別）,注3 25mm,注3 40mm,,,未確認,',
      '8,1,1,レイアウト変更（内容は別）,注4 25mm,注4 40mm,,,未確認,',
    ]);
    // One number that changed alone too: 「8.1」 to 「7.3」 would read as a value.
    const number = item({ oldValue: '8.1', newValue: '7.3', context: '7.3本工事は、沈下観測を行う。' });
    expect(lines(reportToCsv({ pages: same, items: [number] }, labels))[1]).toBe('1,1,1,番号変更,8.1,7.3,7.3本工事は、沈下観測を行う。,未確認,');
    expect(lines(reportToCsv({ mode: 'flow', pages: [], items: [number] }, labels))[1]).toBe('1,,,番号変更,8.1,7.3,,7.3本工事は、沈下観測を行う。,未確認,');
    // Each of the two columns only where it says something of any of them.
    expect(lines(reportToCsv({ pages: same, items: items.slice(0, 2) }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,前後の文,状態,メモ');
    expect(lines(reportToCsv({ pages: same, items: items.slice(2) }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,変更箇所,状態,メモ');
  });

  it('writes a row of leader dots as one', () => {
    const csv = reportToCsv({
      mode: 'flow',
      pages: [],
      items: [
        item({ kind: 'added', oldValue: null, newValue: '第1章 総則.................3' }),
        item({ oldValue: '1.1 適用・・・・・・・・2', newValue: '1.1 適用範囲・・・・・・・・2' }),
      ],
    }, labels);
    expect(lines(csv).slice(1, 3)).toEqual(['1,,,追加,,第1章 総則…3,,,未確認,', '2,,,変更,1.1 適用…2,1.1 適用範囲…2,,,未確認,']);
  });

  it('describes a figure that stands elsewhere, and how large it is now', () => {
    const figure = (changed?: true) => item({ target: 'stroke', kind: 'moved', count: 159, figure: { scale: 1.06, texts: 3, ...(changed && { changed }) }, oldValue: null, newValue: null });
    const csv = reportToCsv({ pages: same, items: [figure(), figure(true)] }, labels);
    expect(lines(csv)[1]).toContain('移動のみ,図（線分 159本、文字 3件）,図（線分 159本、文字 3件）');
    expect(lines(csv)[1]).toContain('図の大きさ 106%');
    // Not "only": what changed in it has rows of its own.
    expect(lines(csv)[2]).toContain('移動（内容は別）,図（');
  });

  it('describes strokes, pages and unexplained regions on the side they are on, 未説明 first as in the list, 移動のみ last as numbered', () => {
    const csv = reportToCsv({
      pages: same,
      items: [
        item({ target: 'stroke', kind: 'added', count: 4, oldValue: null, newValue: null }),
        item({ target: 'stroke', kind: 'removed', count: 2, oldValue: null, newValue: null }),
        item({ target: 'stroke', kind: 'moved', count: 6, oldValue: null, newValue: null }),
        // Lines in the place of others: how many on each side.
        item({ target: 'stroke', kind: 'changed', count: 6, oldCount: 4, oldValue: null, newValue: null }),
        item({ target: 'page', kind: 'added', oldValue: null, newValue: null }),
        item({ target: 'region', kind: 'unexplained', oldValue: null, newValue: null }),
      ],
    }, labels);
    expect(lines(csv).slice(1, 7)).toEqual([
      '1,1,1,未説明,,,未確認,',
      '2,1,1,追加,,線分 4,未確認,',
      '3,1,1,削除,線分 2,,未確認,',
      '4,1,1,変更,線分 4,線分 6,未確認,',
      '5,1,1,追加,,ページ,未確認,',
      '6,1,1,移動のみ,線分 6,線分 6,未確認,',
    ]);
  });

  it('writes a mark of the legend by all that the sheet says of it', () => {
    const mark = { target: 'stroke', count: 4, oldValue: null, newValue: null } as const;
    const [smoke, heat] = [['煙感知器', '光電式2種'], ['熱感知器']];
    const csv = reportToCsv({
      pages: same,
      items: [
        item({ ...mark, kind: 'added', known: { mark: { old: null, new: smoke } } }),
        item({ ...mark, kind: 'changed', known: { mark: { old: smoke, new: heat } } }),
        item({ ...mark, kind: 'changed', known: { mark: { old: smoke, new: smoke }, turn: 90 } }),
        // The values are what one sees on the sheet; what it stands for is beside them.
        item({ oldValue: 'S', newValue: 'H', known: { mark: { old: smoke, new: heat } } }),
      ],
    }, labels);
    expect(lines(csv).slice(0, 5)).toEqual([
      '番号,旧ページ,新ページ,種別,旧,新,変更箇所,状態,メモ',
      '1,1,1,追加,,記号「煙感知器／光電式2種」,,未確認,',
      '2,1,1,変更,記号「煙感知器／光電式2種」,記号「熱感知器」,,未確認,',
      '3,1,1,変更,記号「煙感知器／光電式2種」,記号「煙感知器／光電式2種」,90°,未確認,',
      '4,1,1,変更,S,H,記号「煙感知器／光電式2種」 → 記号「熱感知器」,未確認,',
    ]);
  });

  it('writes the rows in the order of the list, and numbers them as the list does', () => {
    const csv = reportToCsv({
      pages: same,
      items: [
        item({ id: 'a', oldValue: 'A', newValue: 'A2' }),
        item({ id: 'r', oldValue: 'R', newValue: 'R2', repeats: [1, 2] }),
        item({ id: 'b', page: 1, oldValue: 'B', newValue: 'B2' }),
        item({ id: 'u', page: 1, target: 'region', kind: 'unexplained', oldValue: null, newValue: null }),
      ],
    }, labels);
    expect(lines(csv).slice(1, 5).map((row) => row.split(',').slice(0, 5).join(','))).toEqual([
      '1,1–3,1–3,変更,R',
      '2,1,1,変更,A',
      '3,2,2,未説明,',
      '4,2,2,変更,B',
    ]);
  });

  it('writes only what is kept, each with the number it has among all', () => {
    const csv = reportToCsv(
      {
        pages: same,
        items: [
          item({ id: 'a', kind: 'added', oldValue: null, newValue: 'A' }),
          item({ id: 'b', kind: 'removed', oldValue: 'B', newValue: null }),
          item({ id: 'c', kind: 'added', oldValue: null, newValue: 'C' }),
        ],
      },
      labels,
      (it) => it.kind === 'added',
    );
    expect(lines(csv)).toEqual(['番号,旧ページ,新ページ,種別,旧,新,状態,メモ', '1,1,1,追加,,A,未確認,', '3,1,1,追加,,C,未確認,', '']);
  });
});

describe('what the sheets are called', () => {
  const sheets: PageReport[] = [
    { old: 0, new: 0, sheet: { old: { number: 'A-01', title: '配置図' }, new: { number: 'A-01', title: '配置図' } } },
    { old: 1, new: 1, sheet: { old: { number: 'A-02', title: '1階平面図' }, new: { number: 'A-02', title: '1階平面図（改）' } } },
    { old: 2, new: null, sheet: { old: { number: 'A-03' } } },
    { old: null, new: 2 },
  ].map((page) => page as PageReport);

  it('has a column for the number of the sheet and one for its title, after the pages', () => {
    const csv = lines(reportToCsv({ items: [item({}), item({ id: 'p2-1', page: 1 })], pages: sheets }, labels));
    expect(csv[0]).toBe('番号,旧ページ,新ページ,図番,図名,種別,旧,新,状態,メモ');
    expect(csv[1]).toBe('1,1,1,A-01,配置図,変更,910,1820,未確認,');
    // As the new file has it.
    expect(csv[2]).toBe('2,2,2,A-02,1階平面図（改）,変更,910,1820,未確認,');
  });

  it('takes the old file for a sheet the new one does not have, and leaves empty what no sheet says', () => {
    const csv = lines(reportToCsv({ items: [item({ id: 'p3-1', page: 2, kind: 'removed', target: 'page' }), item({ id: 'p4-1', page: 3, kind: 'added', target: 'page' })], pages: sheets }, labels));
    expect(csv[1]).toBe('1,3,,A-03,,削除,ページ,,未確認,');
    expect(csv[2]).toBe('2,,3,,,追加,,ページ,未確認,');
  });

  it('names every sheet the same change on several pages is on, each once', () => {
    const csv = lines(reportToCsv({ items: [item({ repeats: [1, 3] })], pages: sheets }, labels));
    expect(csv[1]).toBe('1,1–2,1–3,A-01・A-02,配置図・1階平面図（改）,変更,910,1820,未確認,');
  });

  it('has the number printed on the pages of each file where pages without a title block have one', () => {
    const book: PageReport[] = [
      { old: 23, new: 24, sheet: { old: { page: '24' }, new: { page: '25' } } },
      { old: 24, new: 25, sheet: { old: { page: '5-3' }, new: { page: '5-3' } } },
    ].map((page) => page as PageReport);
    const csv = lines(reportToCsv({ items: [item({}), item({ id: 'p2-1', page: 1 })], pages: book }, labels));
    expect(csv[0]).toBe('番号,旧ページ,新ページ,旧の紙面ページ番号,新の紙面ページ番号,種別,旧,新,状態,メモ');
    expect(csv[1]).toBe('1,24,25,24,25,変更,910,1820,未確認,');
    // Excel would read 5-3 as a date.
    expect(csv[2]).toBe("2,25,26,'5-3,'5-3,変更,910,1820,未確認,");
  });

  it('writes the printed numbers of the same change on several pages in runs, as the pages are', () => {
    const book: PageReport[] = [0, 1, 2, 3, 4, 5].map(
      (page) => ({ old: page, new: page, sheet: page === 3 ? { old: { page: 'ii' }, new: { page: 'ii' } } : { old: { page: `${page + 10}` }, new: { page: `${page + 10}` } } }) as PageReport,
    );
    const csv = lines(reportToCsv({ items: [item({ repeats: [1, 2, 4, 5] })], pages: book }, labels));
    expect(csv[1]).toBe("1,1–3・5–6,1–3・5–6,10–12・14–15,10–12・14–15,変更,910,1820,未確認,");
    // A number that is not a plain one is named by itself, where it stands.
    const mixed = lines(reportToCsv({ items: [item({ repeats: [1, 2, 3, 4] })], pages: book }, labels));
    expect(mixed[1]).toBe('1,1–5,1–5,10–12・ii・14,10–12・ii・14,変更,910,1820,未確認,');
  });

  it('has no columns for the printed numbers where each is the one the page has in its file', () => {
    const book: PageReport[] = [0, 1].map((page) => ({ old: page, new: page, sheet: { old: { page: `${page + 1}` }, new: { page: `${page + 1}` } } }) as PageReport);
    expect(lines(reportToCsv({ items: [item({})], pages: book }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,状態,メモ');
  });

  it('has the printed numbers in flowing text too, of the page of each file an item is at', () => {
    const at = (page: number) => [{ page, box: { x: 0, y: 0, width: 10, height: 10 } }];
    const file = (first: number) => ({
      pages: [0, 1, 2].map((page) => ({ size: { width: 595, height: 842 }, textCount: 9, strokeCount: 0, furnitureCount: 1, hidden: { texts: 0, strokes: 0 }, ...(page > 0 && { printed: `${first + page}` }) })),
      tokens: 9,
      headers: 0,
      footers: 0,
      pageNumbers: 2,
    });
    const flow = { old: file(11), new: file(12), coarse: 0 };
    const items = [
      item({ id: 't1', oldValue: '30日', newValue: '60日', oldSpans: at(2), newSpans: at(1) }),
      item({ id: 't2', kind: 'added', oldValue: null, newValue: '追記', oldSpans: [], newSpans: at(0) }),
    ];
    const csv = lines(reportToCsv({ mode: 'flow', pages: [], flow, items }, labels));
    expect(csv[0]).toBe('番号,旧ページ,新ページ,旧の紙面ページ番号,新の紙面ページ番号,種別,旧,新,変更箇所,前後の文,状態,メモ');
    expect(csv[1]!.startsWith('1,3,2,13,13,変更,')).toBe(true);
    // The first page has no number printed on it.
    expect(csv[2]!.startsWith('2,,1,,,追加,')).toBe(true);
    // Each the one of the page in the file: nothing to add.
    const same = { old: file(1), new: file(1), coarse: 0 };
    expect(lines(reportToCsv({ mode: 'flow', pages: [], flow: same, items }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,変更箇所,前後の文,状態,メモ');
  });

  it('has none of these columns where no sheet says what it is called, nor in flowing text', () => {
    expect(lines(reportToCsv({ items: [item({})], pages: same }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,状態,メモ');
    expect(lines(reportToCsv({ items: [item({})], pages: sheets, mode: 'flow' }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,変更箇所,前後の文,状態,メモ');
  });
});

describe('the change history', () => {
  const same: PageReport[] = [{ old: 0, new: 0 } as PageReport];
  const text = { what: '柱を追加', before: 'なし', after: '柱 105×105', by: 'ai' as const };

  it('has columns of its own once anything is written, before the review', () => {
    const items = [
      item({ history: text, review: { status: 'approved', note: 'ok' } }),
      item({ id: 'p1-2', history: { ...text, what: '=1+1', by: 'unsure' } }),
      item({ id: 'p1-3', history: { ...text, by: 'person' } }),
      item({ id: 'p1-4' }),
      item({ id: 'p1-5', history: { ...text, by: 'tool' } }),
    ];
    const csv = lines(reportToCsv({ items, pages: same }, labels));
    expect(csv[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,変更内容,変更前,変更後,記入,状態,メモ');
    expect(csv[1]).toBe('1,1,1,変更,910,1820,柱を追加,なし,柱 105×105,AI,問題なし,ok');
    // What a model wrote is not run by Excel either.
    expect(csv[2]).toBe("2,1,1,変更,910,1820,'=1+1,なし,柱 105×105,AI（要確認）,未確認,");
    expect(csv[3]).toContain(',手入力,');
    expect(csv[4]).toBe('4,1,1,変更,910,1820,,,,,未確認,');
    expect(csv[5]).toContain(',ツール,');
  });

  it('has them for each cell of a table too, and none where nothing is written', () => {
    const table = { caption: '柱リスト', part: 'row' as const, row: ['C1'], column: [] };
    const parts = [
      { oldValue: 'a', newValue: 'b', column: ['寸法'] },
      { oldValue: 'c', newValue: 'd', column: ['主筋'] },
    ];
    const csv = lines(reportToCsv({ items: [item({ target: 'table', table, parts, history: text })], pages: same }, labels));
    expect(csv[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,表,行,列,変更内容,変更前,変更後,記入,状態,メモ');
    expect(csv.slice(1, 3).every((line) => line.endsWith('柱を追加,なし,柱 105×105,AI,未確認,'))).toBe(true);
    expect(lines(reportToCsv({ items: [item({})], pages: same }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,状態,メモ');
  });
});
