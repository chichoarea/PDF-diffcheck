import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { letteredSheet } from '../../scripts/lib/lettering-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from './pdfjsExtractor';

// Sheets whose letters are drawn with the pen, on real PDFs through real
// pdf.js, in Node (scripts/lib/lettering-samples.mjs).

const dataDir = (name: string) => decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

const compare = async (older: ReturnType<typeof letteredSheet>, newer: ReturnType<typeof letteredSheet>) => {
  const { items, pages } = await runPipeline(
    { name: 'old.pdf', bytes: buildPdf([older]) },
    { name: 'new.pdf', bytes: buildPdf([newer]) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-24T00:00:00Z'), mode: 'fixed' },
  );
  return { items, page: pages[0]!, told: items.map(({ target, kind, oldValue, newValue }) => [target, kind, oldValue, newValue].join('|')).sort() };
};

const TEXTS = [
  `text|added||HOOK 12" MIN.`,
  `text|changed|4'-0"|4'-6"`,
  'text|moved|COLUMN BASE|COLUMN BASE',
  'text|removed|FIELD VERIFY|',
];

const PLATE = `text|changed|PL 1/2"X 22" SQ.|PL 5/8"X 22" SQ.`;
const isLine = (one: string) => one.startsWith('stroke|');

describe('a sheet whose letters are drawn with the pen, real PDFs', () => {
  it.each(['notes', 'under'] as const)('reads them by what is said of them, and takes none of them for lines: %s', async (how) => {
    const { told, page } = await compare(letteredSheet(how), letteredSheet(how));
    expect(told).toEqual([]);
    expect(page.textCount).toEqual({ old: 11, new: 11 });
    expect(page.strokeCount.old).toBeLessThan(60);
    expect(page.residual!.unexplained).toBe(0);
  });

  it('says what changed in text that is not painted under its letters', async () => {
    expect((await compare(letteredSheet('under'), letteredSheet('under', true))).told).toEqual([...TEXTS, PLATE].sort());
  });

  it('says what changed in what AutoCAD notes, and by its lines what that leaves out', async () => {
    const { told } = await compare(letteredSheet('notes'), letteredSheet('notes', true));
    expect(told.filter((one) => !isLine(one))).toEqual(TEXTS);
    expect(told.some(isLine)).toBe(true);
  });

  it('finds the thickness of the plate where the plate is noted', async () => {
    const { items } = await compare(letteredSheet('notes'), letteredSheet('notes', true));
    const lines = items.filter((item) => item.target === 'stroke');
    expect(lines.every(({ newBox, oldBox }) => { const { x, y } = (newBox ?? oldBox)!; return x > 614 && x < 670 && y > 330 && y < 350; })).toBe(true);
  });

  describe('where only one of the two files says what they are', () => {
    let lines: string[] = [];
    beforeAll(async () => {
      lines = (await compare(letteredSheet('nothing'), letteredSheet('nothing', true))).told;
    });

    it.each([['notes', 'nothing'], ['nothing', 'notes'], ['nothing', 'under'], ['under', 'nothing']] as const)('compares the lines: %s, %s', async (one, other) => {
      expect((await compare(letteredSheet(one), letteredSheet(other))).told).toEqual([]);
      expect((await compare(letteredSheet(one), letteredSheet(other, true))).told).toEqual(lines);
    });
  });

  it('reads both alike, whichever way they are said', async () => {
    expect((await compare(letteredSheet('notes'), letteredSheet('under'))).told).toEqual([]);
    expect((await compare(letteredSheet('notes'), letteredSheet('under', true))).told.filter((one) => !isLine(one))).toEqual(expect.arrayContaining(TEXTS));
  });
});
