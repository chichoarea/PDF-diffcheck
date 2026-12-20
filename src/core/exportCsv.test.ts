import { describe, expect, it } from 'vitest';
import { csvCell, reportToCsv, type CsvLabels } from './exportCsv';
import type { ChangeItem, PageReport } from './report';

const labels: CsvLabels = {
  header: ['番号', '旧ページ', '新ページ', '種別', '旧', '新', '状態', 'メモ'],
  kind: { added: '追加', removed: '削除', changed: '変更', moved: '移動のみ', unexplained: '未説明' },
  status: { unreviewed: '未確認', approved: '問題なし', rejected: '要対応', dismissed: '誤検出' },
  strokes: (count) => `線分 ${count}`,
  page: 'ページ',
  movedText: '移動',
  restyled: '書式変更',
  movedChanged: '移動・変更',
  renumbered: '番号変更',
  inHeader: (kind) => `ヘッダー ${kind}`,
  inFooter: (kind) => `フッター ${kind}`,
  inTable: (kind) => `表 ${kind}`,
  tableRow: (kind) => `表の行 ${kind}`,
  tableColumn: (kind) => `表の列 ${kind}`,
  tableNames: ['表', '行', '列'],
  tableHead: '見出し',
  several: (kind, count) => `${kind}（${count}か所）`,
  changes: '変更箇所',
  context: '前後の文',
  pageRuns: (runs) => runs.join('・'),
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

  it('writes the cells of a table that changed with their columns, and the table, row and column in columns of their own', () => {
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
            count: 2,
            parts: [
              { oldValue: '0.39', newValue: '0.4', column: ['コンクリート量', 'V(m3/m)'] },
              { oldValue: '1.31', newValue: '1.3', column: ['型枠面積', 'A(m2/m)'] },
            ],
            oldSpans: at(2),
            newSpans: at(2),
            table: table('cell', ['71 A 1'], []),
          }),
          item({ id: 'c2', target: 'table', oldValue: '3.09', newValue: '3.1', oldSpans: at(2), newSpans: at(2), table: table('cell', ['コンクリート'], ['ブロック', '118型']) }),
          item({ id: 'c3', target: 'table', kind: 'added', oldValue: null, newValue: '11 B 2 | 0.5', oldSpans: at(2), newSpans: at(2), table: table('row', ['11 B 2'], []) }),
          item({ id: 'c4', target: 'table', kind: 'removed', oldValue: '必需 | 可选', newValue: null, oldSpans: at(2), newSpans: at(2), table: { ...table('column', [], ['必需/', '可选']), caption: null } }),
          item({ id: 'c5', target: 'table', oldValue: '序', newValue: '序号', oldSpans: at(2), newSpans: at(2), table: table('head', [], ['序']) }),
          item({ id: 't1', oldValue: '2週間', newValue: '1週間', context: '2週間前までに届け出る。', oldSpans: at(3), newSpans: at(3) }),
        ],
      },
      labels,
    );
    expect(lines(csv)[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,変更箇所,前後の文,表,行,列,状態,メモ');
    expect(lines(csv).slice(1, 7)).toEqual([
      '1,3,3,表 変更（2か所）,0.39 / 1.31,0.4 / 1.3,コンクリート量 V(m3/m) 0.39 → 0.4 / 型枠面積 A(m2/m) 1.31 → 1.3,,数量表,71 A 1,コンクリート量 V(m3/m) / 型枠面積 A(m2/m),未確認,',
      '2,3,3,表 変更,3.09,3.1,ブロック 118型 3.09 → 3.1,,数量表,コンクリート,ブロック 118型,未確認,',
      '3,3,3,表の行 追加,,11 B 2 | 0.5,,,数量表,11 B 2,,未確認,',
      '4,3,3,表の列 削除,必需 | 可选,,,,,,必需/ 可选,未確認,',
      '5,3,3,表 変更,序,序号,序 → 序号,,数量表,見出し,序,未確認,',
      '6,4,4,変更,2週間,1週間,,2週間前までに届け出る。,,,,未確認,',
    ]);
    // Page by page too, after the values; and none where no change is in a table.
    const fixed = reportToCsv({ pages: [], items: [item({ table: table('cell', ['71 A 1'], ['数量']) })] }, labels);
    expect(lines(fixed)[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,表,行,列,状態,メモ');
    expect(lines(fixed)[1]).toBe('1,,,変更,910,1820,数量表,71 A 1,数量,未確認,');
    expect(lines(reportToCsv({ pages: [], items: [item({})] }, labels))[0]).toBe('番号,旧ページ,新ページ,種別,旧,新,状態,メモ');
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

  it('describes strokes, pages and unexplained regions on the side they are on, 未説明 first as in the list, 移動のみ last as numbered', () => {
    const csv = reportToCsv({
      pages: same,
      items: [
        item({ target: 'stroke', kind: 'added', count: 4, oldValue: null, newValue: null }),
        item({ target: 'stroke', kind: 'removed', count: 2, oldValue: null, newValue: null }),
        item({ target: 'stroke', kind: 'moved', count: 6, oldValue: null, newValue: null }),
        item({ target: 'page', kind: 'added', oldValue: null, newValue: null }),
        item({ target: 'region', kind: 'unexplained', oldValue: null, newValue: null }),
      ],
    }, labels);
    expect(lines(csv).slice(1, 6)).toEqual([
      '1,1,1,未説明,,,未確認,',
      '2,1,1,追加,,線分 4,未確認,',
      '3,1,1,削除,線分 2,,未確認,',
      '4,1,1,追加,,ページ,未確認,',
      '5,1,1,移動のみ,線分 6,線分 6,未確認,',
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
