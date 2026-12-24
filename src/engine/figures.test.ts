import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { figureSheet } from '../../scripts/lib/figure-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from './pdfjsExtractor';

// A sheet of details, each put in its place anew, on real PDFs through real
// pdf.js, in Node (scripts/lib/figure-samples.mjs).

const dataDir = (name: string) => decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

const compare = (older: ReturnType<typeof figureSheet>, newer: ReturnType<typeof figureSheet>) =>
  runPipeline(
    { name: 'old.pdf', bytes: buildPdf([older]) },
    { name: 'new.pdf', bytes: buildPdf([newer]) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-24T00:00:00Z'), mode: 'fixed' },
  );

describe('a sheet of details that were each put in place anew, real PDFs', () => {
  it('says of each that it went, and nothing else', async () => {
    const { items, pages } = await compare(figureSheet(), figureSheet(true, false));
    expect(items.map(({ kind, figure }) => [kind, figure?.scale]).sort()).toEqual([['moved', 0.88], ['moved', 1], ['moved', 1.14]]);
    expect(pages[0]!.apart).toHaveLength(3);
  });

  it('finds the two changes in one of them, at their places on either sheet', async () => {
    const { items } = await compare(figureSheet(), figureSheet(true));
    expect(items.filter((item) => item.figure?.changed).map((item) => item.figure!.scale)).toEqual([1.14]);
    const changes = items.filter((item) => item.kind !== 'moved');
    expect(changes.map(({ kind, target, oldValue, newValue }) => [kind, target, oldValue, newValue]).sort()).toEqual([
      ['added', 'stroke', null, null],
      ['changed', 'text', '450', '500'],
    ]);
    expect(changes.every((item) => item.where?.figure === '布基礎詳細図')).toBe(true);
  });
});
