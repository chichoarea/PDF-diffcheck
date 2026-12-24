import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { agreementPair, specificationPair, tablePair } from '../../scripts/lib/doc-samples.mjs';
import { A4, typesetDocument } from '../../scripts/lib/doc-writer.mjs';
import { Content, buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import type { ChangeItem } from '../core/report';
import { createPdfjsExtractor } from './pdfjsExtractor';

// The flowing-text comparison on real PDFs through real pdf.js, in Node.
// Every PDF here is generated on the spot (scripts/lib/doc-samples.mjs says
// what each pair differs in).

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

type Pages = Parameters<typeof buildPdf>[0];
const compare = (older: Pages, newer: Pages, mode: 'flow' | 'fixed' = 'flow') =>
  runPipeline(
    { name: 'old.pdf', bytes: buildPdf(older) },
    { name: 'new.pdf', bytes: buildPdf(newer) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-18T00:00:00Z'), mode },
  );
const brief = (items: ChangeItem[]) =>
  items.map(({ target, kind, oldValue, newValue, count }) => ({ target, kind, oldValue, newValue, count }));

describe('flowing text, real PDFs', () => {
  it('finds exactly what an agreement was changed in, though no line ends where it did', async () => {
    const pair = agreementPair();
    const report = await compare(pair.old, pair.new);
    expect(report.mode).toBe('flow');
    expect(report.warnings).toEqual([]);
    expect(brief(report.items)).toEqual([
      { target: 'header', kind: 'changed', oldValue: '2nd edition', newValue: '3rd edition', count: 1 },
      { target: 'text', kind: 'added', oldValue: null, newValue: pair.INSERTED, count: 1 },
      // A heading: text without a full stop.
      { target: 'text', kind: 'added', oldValue: null, newValue: 'and payment terms', count: 1 },
      // Two changes in one sentence.
      { target: 'text', kind: 'changed', oldValue: '30 days', newValue: '60 days', count: 2 },
      // A cell of a table.
      { target: 'text', kind: 'changed', oldValue: 'M8', newValue: 'M10', count: 1 },
      { target: 'text', kind: 'moved', oldValue: pair.MOVED, newValue: pair.MOVED, count: 1 },
      {
        target: 'text',
        kind: 'removed',
        oldValue: 'Deviations from the agreed specification are documented separately for lot 41.',
        newValue: null,
        count: 1,
      },
      // Moved and changed: one item for the two sentences that moved, of which one changed.
      { target: 'text', kind: 'moved', oldValue: pair.REWORKED, newValue: pair.REWORKED.replace('three', 'six'), count: 1 },
    ]);
    expect(report.items.find((item) => item.count === 2)!.parts).toEqual([
      { oldValue: '30 days', newValue: '60 days' },
      { oldValue: 'invoice', newValue: 'statement' },
    ]);
    // …and what changed in the text that moved.
    const [part, ...others] = report.items.at(-1)!.parts!;
    expect(others).toEqual([]);
    expect(part).toMatchObject({ oldValue: 'three', newValue: 'six' });
    // Its own place, in letters of 6 points: the word, not the sentences around it.
    expect(part!.oldSpans!.map(({ page, box }) => [page, Math.round(box.width)])).toEqual([[1, 30]]);
    expect(part!.newSpans!.map(({ page, box }) => [page, Math.round(box.width)])).toEqual([[2, 18]]);
    expect(report.items.filter((item) => item.parts)).toHaveLength(2);
    // Headers, the company's name at the foot and the page numbers are no part of the text.
    expect(report.flow!.old).toMatchObject({ headers: 2, footers: 1, pageNumbers: pair.old.length });
    expect(report.flow!.new).toMatchObject({ headers: 2, footers: 1, pageNumbers: pair.new.length });
    expect(report.flow!.coarse).toBe(0);
  });

  it('says where the changes are on the pages of each file', async () => {
    const pair = agreementPair();
    const report = await compare(pair.old, pair.new);
    const moved = report.items.find((item) => item.kind === 'moved')!;
    // Three or four lines in each file, further down in the new one.
    expect(moved.oldSpans!.length).toBeGreaterThanOrEqual(3);
    expect(moved.newSpans!.length).toBeGreaterThanOrEqual(3);
    const place = (span: { page: number; box: { y: number } }) => span.page * 10_000 + span.box.y;
    expect(place(moved.newSpans![0]!)).toBeGreaterThan(place(moved.oldSpans![0]!));
    for (const span of [...moved.oldSpans!, ...moved.newSpans!]) {
      expect(span.box.x).toBeGreaterThan(60);
      expect(span.box.x + span.box.width).toBeLessThan(A4.width - 60);
      expect(span.box.height).toBeGreaterThan(5);
    }
    // Two words: a small box inside a line.
    const days = report.items.find((item) => item.oldValue === '30 days')!;
    expect(days.oldSpans![0]!.box.width).toBeGreaterThan(30);
    expect(days.oldSpans![0]!.box.width).toBeLessThan(45);
    // The header: once for every page.
    const header = report.items.find((item) => item.target === 'header')!;
    expect(header.oldSpans!.map((span) => span.page)).toEqual(pair.old.map((_, n) => n));
    expect(header.newSpans!.map((span) => span.page)).toEqual(pair.new.map((_, n) => n));
  });

  it('compares Japanese, which has no spaces and breaks wherever the line is full', async () => {
    const pair = specificationPair();
    const report = await compare(pair.old, pair.new);
    expect(report.warnings).toEqual([]);
    expect(brief(report.items)).toEqual([
      { target: 'header', kind: 'changed', oldValue: '令和4年版', newValue: '令和7年版', count: 1 },
      { target: 'text', kind: 'changed', oldValue: '30日以内', newValue: '60日以内', count: 1 },
      { target: 'text', kind: 'added', oldValue: null, newValue: '工程表は、週単位で作成する。', count: 1 },
      { target: 'text', kind: 'removed', oldValue: '(2)コンクリートの配合報告書', newValue: null, count: 1 },
    ]);
  });

  it('compares tables ruled into cells cell by cell, one that goes on over a page break as one', async () => {
    const pair = tablePair();
    const report = await compare(pair.old, pair.new);
    expect(report.warnings).toEqual([]);
    expect(report.flow!.tables).toEqual({ old: 2, new: 2, compared: 2 });
    const said = report.items.map((item) =>
      item.target === 'table'
        ? `${item.id} ${item.table!.part} ${item.kind} [${item.table!.row.join('›')}]${item.table!.number ? ` #${item.table!.number}` : ''}: ` +
          (item.table!.part === 'row' ? [item] : (item.parts ?? [item])).map((part) => `${part.oldValue} → ${part.newValue}`).join(' / ')
        : `${item.id} ${item.target} ${item.kind}: ${item.oldValue} → ${item.newValue}`,
    );
    expect(said).toEqual([
      'c1 cell changed [B型]: 0.42 → 0.41 / 4.2 → 4.5',
      'c2 row added [F型]: null → F型 | 0.50 | 2.40 | 5.6',
      'c3 row added [補剛材1] #13: null → 13 | 補剛材1 | SM400 | 8',
      'c4 cell changed [横構5] #38: 3 → 6',
      't1 text changed: 2週間前 → 1週間前',
    ]);
    // A row put in: its cells, each with the names of its column.
    expect(report.items.find((item) => item.id === 'c2')!.parts!.map((part) => `${part.column!.join('›')}: ${part.newValue}`)).toEqual([
      '型式: F型',
      'コンクリート: 0.50',
      '型枠: 2.40',
      '鉄筋: 5.6',
    ]);
    // Each where it is: the cells of B型 on the first page, 横構5 on the second.
    const [b, , , quantity] = report.items;
    expect(b!.newSpans!.map((span) => span.page)).toEqual([0, 0]);
    expect(quantity!.newSpans).toHaveLength(1);
    expect(quantity!.newSpans![0]!.page).toBe(1);
    expect(quantity!.table!.column).toEqual(['数量']);
    expect(b!.table!.caption).toBe('表1 ブロック1個当り材料表 (単位:m3、m2、kg)');
  });

  it('reports nothing for one text set to two widths, with and without hyphenation', async () => {
    const text = Array.from({ length: 12 }, (_, n) => [
      { heading: `${n + 1} Considerations` },
      {
        p: 'Considerable simplifications notwithstanding, the administrative requirements remain extraordinarily comprehensive throughout. Nevertheless, straightforward implementations occasionally accomplish remarkable improvements without disproportionate organisational consequences.',
      },
      {
        p: 'Representatives acknowledge responsibilities; subcontractors, accordingly, demonstrate qualifications beforehand. Unquestionably, a well-known state-of-the-art procedure applies.',
      },
    ]).flat();
    const wide = typesetDocument(text);
    const narrow = typesetDocument(text, {
      hyphenate: true,
      margin: { left: 150, right: 150, top: 85, bottom: 80 },
    });
    // Words really are broken at line ends in the narrow one, and only there.
    const hyphenated = (pages: Pages) => pages.filter((page) => /[a-z]-\) Tj/.test(String(page.content))).length;
    expect(hyphenated(wide)).toBe(0);
    expect(hyphenated(narrow)).toBe(narrow.length);
    const report = await compare(wide, narrow);
    expect(report.flow!.new.pages.length).toBeGreaterThan(report.flow!.old.pages.length);
    expect(report.items).toEqual([]);
  });

  it('compares a file without text page by page instead', async () => {
    const drawing = new Content().lineWidth(1).line(100, 100, 400, 400);
    const report = await compare([{ ...A4, content: drawing }], typesetDocument([{ p: 'Some text.' }]));
    expect(report.mode).toBe('fixed');
    expect(report.compared.pixels).toBe(true);
    expect(report.warnings.join(' ')).toContain('no text');
    expect(report.items.length).toBeGreaterThan(0);
  });
});
