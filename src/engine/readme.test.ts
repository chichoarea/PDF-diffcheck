import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { readmeSamples } from '../../scripts/lib/readme-samples.mjs';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from './pdfjsExtractor';

// What the pictures of the READMEs show, on real PDFs through real pdf.js, in
// Node (scripts/lib/readme-samples.mjs). Once a list here is another one, the
// pictures have to be taken again.

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

const said = async (old: Uint8Array, revised: Uint8Array, mode: 'fixed' | 'flow') => {
  const report = await runPipeline(
    { name: 'old.pdf', bytes: old },
    { name: 'new.pdf', bytes: revised },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-23T00:00:00Z'), mode },
  );
  return report.items.map(({ target, oldCount, count, oldValue, newValue }) =>
    target === 'stroke' ? `${oldCount} → ${count} lines` : `${oldValue ?? ''} → ${newValue ?? ''}`,
  );
};

describe('the samples in the pictures of the READMEs', () => {
  const lines = ['1 → 1 lines', '3 → 5 lines', '2 → 2 lines'];
  it.each([
    ['ja', ['2,275 → 2,730', '3,185 → 2,730', ...lines, '玄関 → 納戸', '16 → 16 lines', '5 → 6', '105mm → 120mm', ' → 4.納戸の壁は合板9mmを張る', '2026.10.02 → 2026.12.18']],
    ['en', ['2275 → 2730', '3185 → 2730', ...lines, 'ENTRY → STORE', '16 → 16 lines', '5 → 6', '100 mm → 120 mm', ' → 4. Line the store with 9 mm plywood', 'A → B']],
    ['zh', ['2275 → 2730', '3185 → 2730', ...lines, '门厅 → 储藏', '16 → 16 lines', '5 → 6', '80mm → 100mm', ' → 4.储藏间墙面贴9mm胶合板', 'A → B']],
  ] as const)('the plan (%s): each change is one item', async (language, items) => {
    const files = readmeSamples(language);
    expect(await said(files['plan-old'], files['plan-new'], 'fixed')).toEqual(items);
  });

  it.each([
    ['ja', ['案1 → 案2', ' → 書面によらない変更の費用は、受注者の負担とする。', '30日以内 → 60日以内', '支払いが遅れたときは、遅れた日数に応じて年3パーセントの利息を付ける。 → ', '2年以内 → 1年以内']],
    ['en', ['Draft 1 → Draft 2', " → Variations that were not agreed in writing are at the Contractor's cost.", '30 days → 60 days', 'Overdue amounts bear interest at 3% a year. → ', 'two years → one year']],
    ['zh', ['第一稿 → 第二稿', ' → 没有书面约定的变更,费用由承包人承担。', '30天内 → 60天内', '逾期付款的,按年利率3%支付利息。 → ', '两年内发现的 → 一年内发现的']],
  ] as const)('the contract (%s): a sentence more, and what follows is not listed', async (language, items) => {
    const files = readmeSamples(language);
    expect(await said(files['contract-old'], files['contract-new'], 'flow')).toEqual(items);
  });

  // The table that only moved comes after these, then the row more in the revisions.
  it.each([
    ['ja', '間柱', 'ブレース'],
    ['en', 'Post', 'Brace'],
    ['zh', '小柱', '支撑'],
  ] as const)('the members (%s): a column, two rows and a cell of the schedule', async (language, post, brace) => {
    const files = readmeSamples(language);
    const listed = await said(files['members-old'], files['members-new'], 'fixed');
    expect(listed.slice(0, 4)).toEqual([
      ' → 94.0 | 72.4 | 49.9 | 66.0 | 49.6 | 21.3',
      ` → C3 | ${post} | H-150x150x7x10 | 49.9 | 6`,
      '10 → 12',
      `V1 | ${brace} | L-65x65x6 | 8 → `,
    ]);
    expect(listed).toHaveLength(6);
  });
});
