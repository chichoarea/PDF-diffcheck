import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { housePair, housePlan, type Revision } from '../../scripts/lib/house-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from './pdfjsExtractor';

// The plan of a house, revised and printed anew, on real PDFs through real
// pdf.js, in Node: one revision is one item, or as few as it takes to say it.
// The plan is generated on the spot (scripts/lib/house-samples.mjs).

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

const said = async (older: ReturnType<typeof housePlan>, newer: ReturnType<typeof housePlan>) => {
  const report = await runPipeline(
    { name: 'old.pdf', bytes: buildPdf([older]) },
    { name: 'new.pdf', bytes: buildPdf([newer]) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-23T00:00:00Z'), mode: 'fixed' },
  );
  return report.items.map(({ target, kind, oldCount, count, oldValue, newValue }) =>
    target === 'text' ? `${oldValue} → ${newValue}` : [target, kind, oldCount === undefined ? count : `${oldCount} → ${count}`].join(' '),
  );
};

describe('a plan that was revised, real PDFs', () => {
  const each: Record<Revision, string[]> = {
    // The end that stands elsewhere now, and the middle where the sashes pass.
    windowWider: ['stroke changed 4 → 3', 'stroke changed 1 → 1'],
    // The post in the middle of it stays: the two faces go on at either side of it.
    windowGone: ['stroke changed 5 → 5'],
    windowNew: ['stroke changed 3 → 5'],
    windowMoved: ['stroke changed 8 → 8'],
    doorOtherHand: ['stroke changed 16 → 16'],
    wallShorter: ['stroke changed 3 → 1'],
    // The two figures, the tick between them, and the wall.
    wallMoved: ['2,275 → 2,730', '3,185 → 2,730', 'stroke changed 1 → 1', 'stroke changed 2 → 2'],
    postNew: ['stroke added 6'],
    shaftDashed: ['stroke changed 4'],
    shelfThrough: ['stroke changed 1'],
    stairSteeper: ['stroke changed 13 → 12'],
    outletOther: ['stroke changed 2 → 2'],
    roomRenamed: ['玄関 → 納戸'],
  };
  it.each(Object.entries(each))('says of %s what it is, and no more', async (revision, items) => {
    expect(await said(housePlan(), housePlan([revision as Revision]))).toEqual(items);
  });

  it('says the same of all of them together, however it is printed', async () => {
    const [older] = housePair().old;
    const all = await said(older!, housePair().new[0]!);
    expect(all).toHaveLength(17);
    for (const settings of [{ dx: 7.33, dy: -3.71 }, { dot: 0.24 }, { scale: 1.03, dx: -17.9, dy: -12.6 }, { tall: 0.98 }, { wide: true }]) {
      expect(await said(older!, housePair(settings).new[0]!)).toEqual(all);
    }
  });

  it('says nothing of a plan that was only printed anew', async () => {
    for (const settings of [{ dx: 20.05, dy: -9.96 }, { scale: Math.SQRT1_2 }, { scale: 0.97, dx: 17.9, dy: 12.6 }, { tall: 1.01 }, { scale: 1.01, tall: 0.97, dx: -9, dy: 4 }, { dot: 0.24 }, { dot: 0.06 }, { wide: true }]) {
      expect(await said(housePlan(), housePlan([], settings))).toEqual([]);
    }
  });
});
