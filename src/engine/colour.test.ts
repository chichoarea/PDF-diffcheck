import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { colourPair } from '../../scripts/lib/colour-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from './pdfjsExtractor';

// A plan whose rooms stand square in rows, with the pipes that run through
// them, on real PDFs through real pdf.js, in Node: its walls make a grid, but
// what is written in the rooms is of the drawing, not of a table. The plan is
// generated on the spot (scripts/lib/colour-samples.mjs).

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

describe('a plan of rooms and pipes, real PDFs', () => {
  it('says what changed in its rooms as text of the drawing, not as cells or headers of a table', async () => {
    const { old: older, new: newer } = colourPair();
    const report = await runPipeline(
      { name: 'old.pdf', bytes: buildPdf(older) },
      { name: 'new.pdf', bytes: buildPdf(newer) },
      { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-26T00:00:00Z'), mode: 'fixed' },
    );
    expect(report.items.filter((item) => item.table)).toEqual([]);
    const texts = report.items.filter((item) => item.target === 'text').map((item) => `${item.oldValue} → ${item.newValue}`);
    expect(texts).toContain('洗面室 → 洗浄室');
  });
});
