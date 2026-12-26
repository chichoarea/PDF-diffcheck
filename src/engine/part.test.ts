import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { partPair } from '../../scripts/lib/part-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from './pdfjsExtractor';

// The drawing of a machine part, before and after its revision, on real PDFs
// through real pdf.js, in Node (scripts/lib/part-samples.mjs). It is shown in
// the pictures of the READMEs: once a list here is another one, they have to be
// taken again.

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

const itemsOf = async (language: 'ja' | 'en' | 'zh') => {
  const pair = partPair(language);
  const file = (pages: typeof pair.old) => buildPdf(pages, { chinese: language === 'zh' });
  const { items } = await runPipeline(
    { name: 'old.pdf', bytes: file(pair.old) },
    { name: 'new.pdf', bytes: file(pair.new) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-26T00:00:00Z'), mode: 'fixed' },
  );
  return items;
};

describe('the drawing of a machine part', () => {
  it.each([
    ['ja', { hole: ['4-φ11通し', '6-φ11通し'], edge: 'C5', fit: 'φ50', note: '4.キー溝の深さは3.8 (JIS B 1301)' }],
    ['en', { hole: ['4X Ø11 THRU', '6X Ø11 THRU'], edge: '5 x 45°', fit: 'Ø50', note: '4. KEYWAY 3.8 DEEP, FOR 14 x 9 KEY' }],
    ['zh', { hole: ['4-Φ11通孔', '6-Φ11通孔'], edge: 'C5', fit: 'Φ50', note: '4.键槽深3.8,按GB/T 1095' }],
  ] as const)('%s: each change is one item, and all are explained', async (language, { hole, edge, fit, note }) => {
    const items = await itemsOf(language);
    const said = items.map(({ kind, target, oldCount, count, oldValue, newValue }) =>
      target === 'stroke' ? `${kind}: ${oldCount ?? 0} → ${count} lines` : `${kind}: ${oldValue ?? ''} → ${newValue ?? ''}`,
    );
    expect(said).toEqual([
      `changed: ${edge} → R5`,
      `changed: ${hole[0]} → ${hole[1]}`,
      'changed: 5 → 7 lines', // the edge of the flange, chamfered and then rounded
      'added:  → 14 JS9',
      'changed: 1 → 12 lines', // the keyway and its width, in the place of the top of the bore
      `changed: ${fit} P7 → ${fit} H7`,
      'added: 0 → 4 lines', // a bolt hole to the left,
      'added: 0 → 4 lines', // and one to the right
      `added:  → ${note}`,
      'changed: A → B',
    ]);
    // The second hole is the first one again.
    expect(items[7]!.alike).toBe(items[6]!.id);
  });
});
