import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { electricPair } from '../../scripts/lib/electric-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { draftOf } from '../core/draft';
import { runPipeline } from '../core/pipeline';
import { draftLanguage, messages } from '../i18n';
import { createPdfjsExtractor } from './pdfjsExtractor';

// The lighting and power plan in the pictures of the READMEs, on real PDFs
// through real pdf.js, in Node (scripts/lib/electric-samples.mjs): each change
// is one item, and the tool says itself what became of each symbol, with its
// name from the legend. Once a list here is another one, the pictures have to
// be taken again.

const dataDir = (name: string) => decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

/** Each item: what kind it is of what, and what the tool writes of it. */
const listed = async (language: 'ja' | 'en' | 'zh') => {
  const pair = electricPair(language);
  const file = (sheets: typeof pair.old) => buildPdf(sheets, { chinese: language === 'zh' });
  const report = await runPipeline(
    { name: 'old.pdf', bytes: file(pair.old) },
    { name: 'new.pdf', bytes: file(pair.new) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-26T00:00:00Z'), mode: 'fixed' },
  );
  const words = messages[draftLanguage(report.language, language)].draft;
  return report.items.map((item) => {
    const draft = draftOf(item, report.pages[item.page], words);
    return [`${item.target} ${item.kind}`, draft && `${draft.what}: ${draft.before} → ${draft.after}`];
  });
};

describe('the lighting and power plan', () => {
  it.each([
    ['ja', [
      ['text changed', '文字を変更: 倉庫 → 更衣室'],
      ['stroke moved', '「避難口誘導灯／B級」の記号の位置を変更: 元の位置 → 元の位置から左へ 12 mm（紙面上）'],
      ['stroke changed', '記号を変更: ダウンライト／LED 13W → 非常灯／電池内蔵形'],
      ['stroke removed', '記号を削除: 情報コンセント／Cat6 → なし'],
      ['stroke added', '記号を追加: なし → 2口コンセント／15A 125V'],
      ['text changed', '数値を変更: C4 → C5'],
      ['table changed', '表の「C4・容量」を変更: 900VA → 1,050VA'],
      ['text changed', '文字を変更: A → B'],
    ]],
    ['en', [
      ['text changed', 'Text changed: STORE → CHANGING'],
      ['stroke moved', 'Symbol “Exit sign / Maintained” moved: Original position → 12 mm left from there (on paper)'],
      ['stroke changed', 'Symbol changed: LED downlight / 13 W → Emergency light / Battery, 3 h'],
      ['stroke removed', 'Symbol deleted: Data outlet / Cat 6 → None'],
      ['stroke added', 'Symbol added: None → Twin socket outlet / 13 A'],
      ['text changed', 'Value changed: P4 → P5'],
      ['table changed', 'Table changed at “P4 / LOAD”: 900 VA → 1050 VA'],
      ['text changed', 'Text changed: A → B'],
    ]],
    ['zh', [
      ['text changed', '修改文字: 储藏室 → 更衣室'],
      ['stroke moved', '“安全出口标志灯／3W”的符号移位: 原位置 → 由原位置左移 12 mm（图纸上的距离）'],
      ['stroke changed', '更换符号: LED筒灯／13W → 应急照明灯／自带蓄电池'],
      ['stroke removed', '删除符号: 信息插座／六类 → 无'],
      ['stroke added', '新增符号: 无 → 单相五孔插座／250V 10A'],
      ['text changed', '修改数值: WX4 → WX5'],
      ['table changed', '修改表格中的“WX4·负荷”: 900W → 1050W'],
      ['text changed', '修改文字: A → B'],
    ]],
  ] as const)('%s: each change is one item, and the tool writes what it is', async (language, items) => {
    expect(await listed(language)).toEqual(items);
  });
});
