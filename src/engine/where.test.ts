import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { placePairs } from '../../scripts/lib/place-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import type { ChangeItem } from '../core/report';
import { createPdfjsExtractor } from './pdfjsExtractor';

// What the place of a change is called on sheets of several kinds, on real
// PDFs through real pdf.js, in Node. The sheets are generated on the spot
// (scripts/lib/place-samples.mjs).

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

const pairs = placePairs();
const reportOf = (kind: keyof typeof pairs, turned = false) => {
  const [older, newer] = turned ? [pairs[kind]!.new, pairs[kind]!.old] : [pairs[kind]!.old, pairs[kind]!.new];
  return runPipeline(
    { name: 'old.pdf', bytes: buildPdf(older) },
    { name: 'new.pdf', bytes: buildPdf(newer) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-23T00:00:00Z'), mode: 'fixed' },
  );
};
const itemsOf = async (kind: keyof typeof pairs, turned = false): Promise<readonly ChangeItem[]> => (await reportOf(kind, turned)).items;
const told = (items: readonly ChangeItem[]) => items.map(({ target, newValue, where }) => [newValue ?? target, where]);

describe('what a sheet is called, real PDFs', () => {
  it('is read from its title block: the number and the title of the sheet, in each file', async () => {
    const { pages } = await reportOf('plans');
    expect(pages.map(({ sheet }) => sheet)).toEqual([{ old: { number: 'S-03', title: '構造図' }, new: { number: 'S-03', title: '構造図' } }]);
  });

  it('…the number alone where the block has no title in it', async () => {
    const { pages } = await reportOf('details');
    expect(pages.map(({ sheet }) => sheet)).toEqual([{ old: { number: 'S-501' }, new: { number: 'S-501' } }]);
  });

  it('…from what differs from sheet to sheet in the same place, in a set whose title strip has no words for it', async () => {
    const { pages } = await reportOf('set');
    expect(pages.map(({ sheet }) => sheet?.new)).toEqual([
      { number: 'A-101', title: 'FIRST FLOOR PLAN' },
      { number: 'A-102', title: 'SECOND FLOOR PLAN' },
      { number: 'A-201', title: 'BUILDING ELEVATIONS' },
      { number: 'A-301', title: 'WALL SECTIONS' },
    ]);
    expect(pages.map(({ sheet }) => sheet?.old)).toEqual(pages.map(({ sheet }) => sheet?.new));
  });

  it('…and of the pages of a book, the number printed at their foot', async () => {
    const { pages } = await reportOf('book');
    expect(pages.map(({ sheet }) => sheet)).toEqual(['12', '13', '14', '15', '16'].map((page) => ({ old: { page }, new: { page } })));
  });

  it('is not said of a sheet without a title block', async () => {
    for (const kind of ['circuit', 'rooms'] as const) {
      const { pages } = await reportOf(kind);
      expect(pages.map(({ sheet }) => sheet), kind).toEqual([undefined]);
    }
  });
});

describe('the place of a change, real PDFs', () => {
  it('is told by the plan and its axes', async () => {
    expect(told(await itemsOf('plans'))).toEqual([
      ['stroke', { figure: '1階構造図', axes: [['X1', 'X2'], ['Y0']], part: expect.anything() }],
      ['105x360', { figure: '2階構造図', axes: [['X2', 'X3'], ['Y1']], part: expect.anything() }],
      ['2026.12.01', { block: true, near: '日付', part: {} }],
    ]);
  });

  it('…by the title of the detail', async () => {
    expect(told(await itemsOf('details'))).toEqual([
      ['stroke', expect.objectContaining({ figure: '2 STAIR STRINGER' })],
      ['5/8" DIA. BOLT', expect.objectContaining({ figure: '3 RAILING POST' })],
    ]);
  });

  it('…by the field of the frame, and the part beside it', async () => {
    const items = await itemsOf('circuit');
    expect(told(items)).toEqual([
      ['stroke', expect.objectContaining({ field: ['A6', 'B6'] })],
      ['22k', expect.objectContaining({ field: ['B3'], near: 'R9' })],
    ]);
  });

  it('…by the name of the room', async () => {
    for (const { where } of await itemsOf('rooms')) expect(where).toMatchObject({ near: 'トイレ' });
  });

  it('…by the heading and the clause of the notes', async () => {
    expect(told(await itemsOf('notes'))).toEqual([[expect.stringContaining('5.0%'), { section: 'コンクリート工事', clause: '2', part: { x: 0, y: 0 } }]]);
  });

  it('…by names that AutoCAD drew as lines', async () => {
    const items = await itemsOf('drawn');
    expect(items.length).toBeGreaterThan(0);
    for (const { where } of items) expect(where?.axes).toEqual([['3'], ['A', 'B']]);
  });

  it('…and else by the part of the sheet', async () => {
    expect(told(await itemsOf('bare'))).toEqual([['stroke', { part: { x: 2, y: 0 } }]]);
  });

  it('is found for what is gone as well', async () => {
    expect(told(await itemsOf('plans', true))[0]).toEqual(['stroke', { figure: '1階構造図', axes: [['X1', 'X2'], ['Y0']], part: expect.anything() }]);
    expect(told(await itemsOf('bare', true))).toEqual([['stroke', { part: { x: 2, y: 0 } }]]);
  });
});
