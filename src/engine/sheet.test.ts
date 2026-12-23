import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { notesPair, replottedPair, schedulePair } from '../../scripts/lib/sheet-samples.mjs';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from './pdfjsExtractor';

// The page by page comparison of tables, of notes and of drawings put out with
// other pens on real PDFs through real pdf.js, in Node. The sheets are generated on the spot
// (scripts/lib/sheet-samples.mjs says what they differ in).

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: {
    cMapUrl: dataDir('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: dataDir('standard_fonts'),
    verbosity: 0,
  },
}));

const compare = (pair: ReturnType<typeof schedulePair>) =>
  runPipeline(
    { name: 'old.pdf', bytes: buildPdf(pair.old) },
    { name: 'new.pdf', bytes: buildPdf(pair.new) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-22T00:00:00Z'), mode: 'fixed' },
  );

describe('notes on a drawing, real PDFs', () => {
  it('says what changed in what they say, and once that they are numbered anew, broken otherwise or stand elsewhere', async () => {
    const report = await compare(notesPair());
    expect(report.warnings).toEqual([]);
    const said = report.items.map(({ target, kind, oldValue, newValue, renumbered, relaid }) =>
      [target, kind, ...(renumbered ? ['renumbered'] : []), ...(relaid ? ['relaid'] : []), `${oldValue} → ${newValue}`].join(' '),
    );
    const free = '本図に記載のない事項は、標準仕様書及び監督職員の指示による。図中の寸法は、特記がなければ仕上がり寸法を示す。';
    const valves = '弁の番号は、機器表の番号に合わせる。番号を付けない弁は、常時開とし、札を掛けて表示する。';
    expect(said).toEqual([
      'text changed 25mmの → 40mmの',
      'text removed (3)貫通部の隙間は、モルタルで埋め戻し、表面を平らに仕上げる。 → null',
      'text changed renumbered (4)–(6) → (3)–(5)',
      'text removed なお、現場の状況により工場製品の架台を用いてもよい。 → null',
      'text added null → (6)防火区画を貫通する配管は、認定を受けた工法で施工し、その記録を提出する。',
      `text moved relaid ${free} → ${free}`,
      `text moved ${valves} → ${valves}`,
    ]);
    // The clause taken out has its place on the new sheet: before the one that has its number now.
    const removed = report.items.find((item) => item.oldValue?.startsWith('(3)'))!;
    const next = report.items.find((item) => item.renumbered)!;
    expect(removed.newBox).toBeNull();
    expect(removed.newSpans).toHaveLength(1);
    expect(removed.newSpans![0]!.box.width).toBe(0);
    expect(Math.abs(removed.newSpans![0]!.box.y - next.newSpans![0]!.box.y)).toBeLessThan(20);
  });
});

describe('tables on a drawing, real PDFs', () => {
  it('says what changed in them by their rows and columns, once each', async () => {
    const report = await compare(schedulePair());
    expect(report.warnings).toEqual([]);
    const first = (value: string | null) => value?.split('\n')[0] ?? null;
    const said = report.items.map(({ target, kind, table, oldValue, newValue }) =>
      table
        ? `${target} ${table.part} ${kind} ${table.caption} [${table.row.join('›')}] × [${table.column.join('›')}]: ${first(oldValue)} → ${first(newValue)}`
        : `${target} ${kind}: ${oldValue} → ${newValue}`,
    );
    expect(said).toEqual([
      'table column added 部材リスト [] × [質量]: null → 94.0 | 72.4 | 49.9 | 66.0 | 49.6 | 21.3',
      'table row added 部材リスト [C3] × []: null → C3 | 間柱 | H-150x150x7x10 | 49.9 | 6',
      'table cell changed 部材リスト [G2] × [数量]: 10 → 12',
      'table row removed 部材リスト [V1] × []: V1 | ブレース | L-65x65x6 | 8 → null',
      // Its title went along: it is said with the table, not once more.
      'table table moved ボルト孔 [] × []: 呼び | 孔径 | 縁端距離 | ピッチ → 呼び | 孔径 | 縁端距離 | ピッチ',
      'table row added 改訂履歴 [C] × []: null → C | 2026-02-16 | 部材リストを変更',
    ]);
    // What was put in or taken out has its place in the other file too: the line it would stand at.
    const row = report.items.find((item) => item.table?.row[0] === 'C3')!;
    expect([row.oldBox, row.oldSpans!.length, row.oldSpans![0]!.box.height]).toEqual([null, 1, 0]);
    expect(row.newSpans!.map((span) => Math.round(span.box.height))).toEqual([20]);
  });
});

describe('drawings printed again with other settings, real PDFs', () => {
  it('says of each sheet that its pens changed, and lists nothing but what was changed', async () => {
    const report = await compare(replottedPair());
    expect(report.warnings).toEqual([]);
    // The table has no dashed lines.
    expect(report.pages.map((page) => page.pens)).toEqual([
      { widths: true, dashes: true },
      { widths: true, dashes: false },
    ]);
    // The line that left room for its label goes on through it: the same line.
    expect(report.pages.map((page) => page.throughText)).toEqual([1, 0]);
    const said = report.items.map(({ page, target, kind, count, oldValue, newValue, table, parts }) =>
      [
        page + 1,
        table?.part ?? target,
        kind,
        ...(target === 'stroke' ? [`×${count}`] : []),
        ...(table?.part === 'cell' ? [`[${table.row.join('›')}]`, (parts ?? []).map((part) => `${part.column?.join('›')}: ${part.oldValue} → ${part.newValue}`).join(', ')] : []),
        ...(target === 'text' ? [`${oldValue} → ${newValue}`] : []),
      ].join(' '),
    );
    expect(said).toEqual([
      '1 text removed 2K25-L → null',
      // The mark that stands elsewhere on its wall now.
      '1 stroke changed ×3',
      // Set a little smaller, the one below it apart: once.
      '2 table moved',
      '2 cell changed [階1›X2.8›Y0] 仕様›柱頭: (ろ) → (ぬ), 仕様›柱脚: (ろ) → (ぬ)',
      '2 cell changed [階1›X1›Y5] 出隅柱›2F: - → x, 出隅柱›1F: x → -, N: -2.10 → -1.10',
      '2 cell changed [階2›X2.5›Y11] 出隅柱›2F: - → x, 出隅柱›1F: x → -, N: -0.60 → 0.40',
    ]);
    expect(report.items.find((item) => item.table?.part === 'table')!.table!.caption).toBe('柱接合部の判定表 横架材の上端の間は3.2m以下');
  });
});
