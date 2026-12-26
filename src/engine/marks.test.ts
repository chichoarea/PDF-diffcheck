import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { MARK_WORDS, markPair, markSheet, type MarkRevision, type MarkSettings } from '../../scripts/lib/mark-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { draftOf } from '../core/draft';
import { runPipeline } from '../core/pipeline';
import type { ChangeItem, Known } from '../core/report';
import { draftLanguage, messages } from '../i18n';
import { createPdfjsExtractor } from './pdfjsExtractor';

// Marks that a sheet explains itself, on real PDFs through real pdf.js, in
// Node. The sheet is generated on the spot (scripts/lib/mark-samples.mjs).

const dataDir = (name: string) => decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

type Sheets = ReturnType<typeof markSheet>[];
const reportOf = (old: Sheets, now: Sheets) =>
  runPipeline(
    { name: 'old.pdf', bytes: buildPdf(old) },
    { name: 'new.pdf', bytes: buildPdf(now) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-26T00:00:00Z'), mode: 'fixed' },
  );
const compare = async (old: Sheets, now: Sheets): Promise<ChangeItem[]> => (await reportOf(old, now)).items;
/** What it knows of the lines that changed; null where that is nothing. */
const known = async (revision: MarkRevision, settings: MarkSettings = {}): Promise<(Known | null)[]> => {
  const items = await compare([markSheet([], { words: settings.words, ruled: settings.ruled })], [markSheet([revision], settings)]);
  return items.filter(({ target }) => target !== 'text').map((item) => item.known ?? null);
};

const { slim, corner, base, panel, note } = MARK_WORDS.ja;
const each: Partial<Record<MarkRevision, Known | null>> = {
  markOther: { mark: { old: slim, new: base } },
  markNew: { mark: { old: null, new: corner } },
  markGone: { mark: { old: slim, new: null } },
  beamDashed: { pen: { dashed: true } },
  // Neither is in the table: a star, and a post, which is a crossed box as one of the marks is.
  markUnknown: null,
  postNew: null,
};

describe('marks that the sheet explains, real PDFs', () => {
  it.each(Object.entries(each))('knows of %s what it is, or that it does not know', async (revision, what) => {
    expect(await known(revision as MarkRevision)).toEqual([what]);
  });

  it('knows a mark that went along a beam, and how far', async () => {
    const [one, ...more] = await known('panelMoved');
    expect(more).toEqual([]);
    expect(one).toMatchObject({ mark: { old: panel, new: panel } });
    expect(one!.shift![0]).toBeCloseTo(23, 0);
    expect(one!.shift![1]).toBeCloseTo(0, 0);
  });

  it('knows that a leader went with its note', async () => {
    const [one, ...more] = await known('noteMoved');
    expect(more).toEqual([]);
    expect(one).toMatchObject({ leader: { note, kind: 'moved' } });
    expect(one!.shift![1]).toBeCloseTo(46, 0);
  });

  it('knows the same however the sheet is printed', async () => {
    for (const settings of [{ dx: 7.33, dy: -3.71 }, { dot: 0.24 }, { ruled: false }] satisfies MarkSettings[]) {
      const [one] = await known('markOther', settings);
      const words = (settings.ruled ?? true) ? { old: slim, new: base } : { old: [slim.join(' ')], new: [base.join(' ')] };
      expect(one).toEqual({ mark: words });
      expect(await known('postNew', settings)).toEqual([null]);
    }
  });

  it('reads the table in other languages', async () => {
    for (const words of [MARK_WORDS.en, MARK_WORDS.zh]) expect(await known('markOther', { words })).toEqual([{ mark: { old: words.slim, new: words.base } }]);
  });

  it('asks the sheet of the set that has the legend, where the plan has none', async () => {
    const plan = (revisions: MarkRevision[]) => markSheet(revisions, { parts: 'plan' });
    const legend = markSheet([], { parts: 'legend' });
    const knownOf = async (old: Sheets, now: Sheets) => (await compare(old, now)).map((item) => item.known ?? null);
    expect(await knownOf([legend, plan([])], [legend, plan(['markOther'])])).toEqual([{ mark: { old: slim, new: base } }]);
    expect(await knownOf([plan([]), legend], [plan(['markNew']), legend])).toEqual([{ mark: { old: null, new: corner } }]);
    // A star is not in it, and a post is drawn with another pen and smaller than the mark of it.
    expect(await knownOf([legend, plan([])], [legend, plan(['markUnknown'])])).toEqual([null]);
    expect(await knownOf([legend, plan([])], [legend, plan(['postNew'])])).toEqual([null]);
    expect(await knownOf([plan([])], [plan(['markOther'])])).toEqual([null]);
  });

  it('is written for the change history in the language of the sheet, whatever the page is in', async () => {
    const said = async (words: (typeof MARK_WORDS)[keyof typeof MARK_WORDS]) => {
      const { language, pages, items } = await reportOf([markSheet([], { words })], [markSheet(['markOther'], { words })]);
      return items.map((item) => draftOf(item, pages[item.page], messages[draftLanguage(language, 'zh')].draft));
    };
    expect(await said(MARK_WORDS.ja)).toEqual([{ what: '記号を変更', before: '引寄せ金物S／6.2kN以上', after: '柱脚金物／15.0kN以上', by: 'tool' }]);
    expect(await said(MARK_WORDS.zh)).toMatchObject([{ what: '更换符号', by: 'tool' }]);
  });

  it('says which changes are the same one again, on whatever page', async () => {
    const [old, now] = [markSheet(), markSheet(['markOther', 'markOtherToo'])];
    const items = await compare([old, old], [now, now]);
    expect(items.map(({ alike }) => alike ?? null)).toEqual([null, ...Array(3).fill(items[0]!.id)]);
  });

  it('knows as much of all of them together', async () => {
    const items = await compare(markPair().old, markPair().new);
    const lines = items.filter(({ target }) => target !== 'text');
    expect(lines.filter((item) => !item.known)).toHaveLength(2);
    expect(lines).toHaveLength(9);
  });
});
