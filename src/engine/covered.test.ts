import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { coveredPairs } from '../../scripts/lib/covered-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from './pdfjsExtractor';

// Text under a fill painted later that can be read on the paper all the same,
// on real PDFs through real pdf.js, in Node. The sheets are generated on the
// spot (scripts/lib/covered-samples.mjs says what is on them).

const dataDir = (name: string) => decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

async function said(kind: 'redrawn' | 'highlighted') {
  const pair = coveredPairs()[kind];
  const report = await runPipeline(
    { name: 'old.pdf', bytes: buildPdf(pair.old) },
    { name: 'new.pdf', bytes: buildPdf(pair.new) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-24T00:00:00Z'), mode: 'fixed' },
  );
  expect(report.warnings).toEqual([]);
  return report.items.map(({ target, kind, oldValue, newValue }) => `${target} ${kind}: ${oldValue} → ${newValue}`);
}

describe('text under a fill painted later, real PDFs', () => {
  it('compares what a white sheet covers where its letters are drawn again over it, and not what nobody can read', async () => {
    expect(await said('redrawn')).toEqual(['text changed: 1200 → 1350']);
  });

  it('compares what shows through a fill, and not what a white patch covers', async () => {
    expect((await said('highlighted')).sort()).toEqual([
      'text changed: C12 47nF → C12 100nF',
      'text changed: R7 10k → R7 22k',
      'text changed: VDD 1.5V → VDD 1.8V',
    ]);
  });
});
