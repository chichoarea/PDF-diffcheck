import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from './params';
import {
  outlinedPages,
  pageRuns,
  picturedPages,
  suggestedMode,
  swappedDates,
  textlessPages,
  type ChangeItem,
  type PageReport,
} from './report';

type Report = Parameters<typeof suggestedMode>[0];

// Only what suggestedMode reads.
const fixedPage = (texts: number, strokes: number, index = 0) =>
  ({
    index,
    old: index,
    new: index,
    textCount: { old: texts, new: texts },
    strokeCount: { old: strokes, new: strokes },
  }) as PageReport;
/** A pair of pages with what each side has: texts and lines. */
const pairOf = (index: number, old: { texts: number; strokes: number }, now: { texts: number; strokes: number }) =>
  ({
    index,
    old: index,
    new: index,
    textCount: { old: old.texts, new: now.texts },
    strokeCount: { old: old.strokes, new: now.strokes },
  }) as PageReport;
/** `count` items on a page; `kind` is what happened to each. */
const items = (count: number, page = 0, kind: ChangeItem['kind'] = 'changed') =>
  Array.from(
    { length: count },
    (_, n) => ({ id: `p${page}-${n}`, page, kind, target: 'text', oldValue: null, newValue: null, oldBox: null, newBox: null }) as ChangeItem,
  );
/**
 * A page of `count` lines after a word more was put into its first line:
 * each line now begins with the last word of the line before it.
 */
const rewrapped = (count: number, page = 0) =>
  Array.from({ length: count }, (_, n) => {
    const box = { x: 50, y: 100 + n * 14, width: 300, height: 10 };
    const line = (k: number) => `line ${page}.${k} of the text goes on to its end${k}`;
    return {
      id: `p${page}-${n}`,
      page,
      kind: 'changed',
      target: 'text',
      oldValue: line(n),
      newValue: n === 0 ? `more ${line(0).slice(0, -4)}` : `${line(n - 1).slice(-4)} ${line(n).slice(0, -4)}`,
      oldBox: box,
      newBox: box,
    } as ChangeItem;
  });
/** `count` prices of a form, each changed where it stands. */
const repriced = (count: number, page = 0) =>
  Array.from({ length: count }, (_, n) => {
    const box = { x: 400, y: 100 + n * 14, width: 60, height: 10 };
    return { id: `p${page}-${n}`, page, kind: 'changed', target: 'text', oldValue: `Item ${n}: 1,200 yen`, newValue: `Item ${n}: 1,260 yen`, oldBox: box, newBox: box } as ChangeItem;
  });
const file = (pageCount: number, imageOnly = false) => ({
  name: '',
  sha256: '',
  byteLength: 0,
  pageCount,
  created: null,
  modified: null,
  imageOnly,
});

function fixed(pages: PageReport[], changes: ChangeItem[], oldPages = pages.length, imageOnly = false): Report {
  return {
    mode: 'fixed',
    params: DEFAULT_PARAMS,
    pages,
    items: changes,
    files: { old: file(oldPages, imageOnly), new: file(pages.length) },
  };
}

/** A page of flowing text: its texts, its lines, and how many of the texts are a header or a page number. */
const flowPage = (textCount: number, strokeCount = 0, furnitureCount = 0) => ({
  size: { width: 595, height: 842 },
  textCount,
  strokeCount,
  furnitureCount,
  hidden: { texts: 0, strokes: 0 },
});
type FlowPage = ReturnType<typeof flowPage>;

function flow(strokesPerPage: number[], newPages?: FlowPage[]): Report {
  const pages = strokesPerPage.map((strokeCount) => flowPage(60, strokeCount));
  const side = (pages: FlowPage[]) => ({ pages, tokens: 1000, headers: 0, footers: 0, pageNumbers: 0 });
  return {
    mode: 'flow',
    params: DEFAULT_PARAMS,
    pages: [],
    items: items(9),
    files: { old: file(pages.length), new: file((newPages ?? pages).length) },
    flow: { old: side(pages), new: side(newPages ?? pages), coarse: 0 },
  };
}

describe('suggestedMode', () => {
  const text = [fixedPage(90, 0), fixedPage(95, 2, 1), fixedPage(80, 0, 2)];

  it('says nothing for a drawing compared as a drawing, however much changed', () => {
    const drawing = [fixedPage(60, 500), fixedPage(80, 4000, 1)];
    expect(suggestedMode(fixed(drawing, [...items(300), ...rewrapped(40, 1)]))).toBeNull();
  });

  it('says nothing for pages of text compared page by page on which little changed', () => {
    expect(suggestedMode(fixed(text, [...items(3), ...rewrapped(5, 1), ...items(4, 2)]))).toBeNull();
  });

  it('suggests flowing text where the lines of a page that are gone stand in its new text all the same', () => {
    expect(suggestedMode(fixed(text, [...items(2), ...rewrapped(34, 1)]))).toEqual({ mode: 'flow', why: 'reflow' });
  });

  it('…also on pages with little text on them', () => {
    expect(suggestedMode(fixed([fixedPage(34, 0), fixedPage(22, 0, 1)], rewrapped(18, 1)))).toEqual({ mode: 'flow', why: 'reflow' });
  });

  it('…and where a line more pushed one line over the end of every page', () => {
    const pages = Array.from({ length: 14 }, (_, n) => fixedPage(40, 0, n));
    const pushed = pages.flatMap((_, n) => {
      const line = `the last line of page ${n} of them all`;
      const box = { x: 50, y: 100, width: 300, height: 10 };
      return n + 1 < pages.length
        ? ([
            { id: `r${n}`, page: n, kind: 'removed', target: 'text', oldValue: line, newValue: null, oldBox: box, newBox: null },
            { id: `a${n}`, page: n + 1, kind: 'added', target: 'text', oldValue: null, newValue: line, oldBox: null, newBox: box },
          ] as ChangeItem[])
        : [];
    });
    expect(suggestedMode(fixed(pages, pushed))).toEqual({ mode: 'flow', why: 'reflow' });
  });

  it('says nothing where each of many texts was changed where it stands: the prices of a form', () => {
    expect(suggestedMode(fixed([fixedPage(145, 0)], repriced(31)))).toBeNull();
  });

  it('…or where a few lines of very many are in the new text: a page that was written anew', () => {
    expect(suggestedMode(fixed([fixedPage(90, 0)], [...repriced(48), ...rewrapped(12)]))).toBeNull();
  });

  it('says nothing for a page more or less: pages are paired, and a slide put in is a page added', () => {
    const slides = [fixedPage(43, 12), fixedPage(43, 12, 1), fixedPage(43, 12, 2)];
    expect(suggestedMode(fixed(slides, repriced(2, 1), 2))).toBeNull();
  });

  it('says nothing where a file has only pictures', () => {
    expect(suggestedMode(fixed(text, items(40), 3, true))).toBeNull();
    expect(suggestedMode(fixed([fixedPage(0, 0), fixedPage(0, 0, 1)], [], 3))).toBeNull();
  });

  it('suggests comparing page by page for flowing text whose pages are full of lines', () => {
    expect(suggestedMode(flow([527, 800, 300]))).toEqual({ mode: 'fixed', why: 'drawing' });
  });

  it('says nothing for a document with a figure on some of its pages', () => {
    expect(suggestedMode(flow([0, 0, 361, 0, 12]))).toBeNull();
  });

  it('suggests comparing page by page for flowing text where most pages of a file have no text to compare', () => {
    // A scanned book: the first page has text, the others are pictures of pages.
    const scanned = [flowPage(12), ...Array.from({ length: 33 }, () => flowPage(0))];
    expect(suggestedMode(flow([0, 0, 0], scanned))).toEqual({ mode: 'fixed', why: 'textless' });
    // A header on every page is not text of the page's own.
    const stamped = [flowPage(12), ...Array.from({ length: 33 }, () => flowPage(1, 0, 1))];
    expect(suggestedMode(flow([0, 0, 0], stamped))).toEqual({ mode: 'fixed', why: 'textless' });
  });

  it('says nothing for a document with a page or two without text', () => {
    expect(suggestedMode(flow([0, 0, 0], [flowPage(40), flowPage(0), flowPage(40), flowPage(38)]))).toBeNull();
  });
});

describe('textlessPages', () => {
  it('gives the pages of flowing text that have no text of their own to compare, in each file', () => {
    const report = flow([0, 0, 0], [flowPage(40), flowPage(0, 2384), flowPage(3, 0, 3), flowPage(38)]);
    report.flow!.old.pages[2] = flowPage(0);
    expect(textlessPages(report)).toEqual({ old: [2], new: [1, 2] });
  });

  it('gives none where every page has text', () => {
    expect(textlessPages(flow([0, 0, 361]))).toEqual({ old: [], new: [] });
  });

  it('gives none for pages compared page by page: there a page without text is compared as it looks', () => {
    expect(textlessPages(fixed([fixedPage(0, 0), fixedPage(0, 0, 1)], []))).toEqual({ old: [], new: [] });
  });
});

describe('outlinedPages', () => {
  it('gives a page without text against one with text, where it has the more lines: its text is drawn as shapes', () => {
    // A form whose text was turned into outlines in one edition: thousands of shapes instead of 360 texts.
    const report = fixed([pairOf(0, { texts: 0, strokes: 2384 }, { texts: 360, strokes: 217 }), fixedPage(80, 10, 1)], []);
    expect(outlinedPages(report)).toEqual({ old: [0], new: [] });
    const other = fixed([fixedPage(80, 10), pairOf(1, { texts: 66, strokes: 46 }, { texts: 0, strokes: 357 })], []);
    expect(outlinedPages(other)).toEqual({ old: [], new: [1] });
  });

  it('gives no page that became a picture, or a slide that only got a text box', () => {
    // Fewer lines than before: the page is a picture now, not shapes.
    const pictured = fixed([pairOf(0, { texts: 63, strokes: 37 }, { texts: 0, strokes: 11 })], []);
    expect(outlinedPages(pictured)).toEqual({ old: [], new: [] });
    // A slide that is a picture, and a box of text put on it in the new file.
    const boxed = fixed([pairOf(0, { texts: 0, strokes: 2 }, { texts: 22, strokes: 14 })], []);
    expect(outlinedPages(boxed)).toEqual({ old: [], new: [] });
    // A word on a cover, a few lines more.
    const cover = fixed([pairOf(0, { texts: 3, strokes: 0 }, { texts: 0, strokes: 4 })], []);
    expect(outlinedPages(cover)).toEqual({ old: [], new: [] });
  });

  it('gives no page where neither side has text, and none of flowing text', () => {
    expect(outlinedPages(fixed([fixedPage(0, 500)], []))).toEqual({ old: [], new: [] });
    expect(outlinedPages(flow([0, 2000]))).toEqual({ old: [], new: [] });
  });
});

describe('picturedPages', () => {
  /** A pair of pages: texts, lines and the share of each covered by pictures. */
  const pictured = (
    index: number,
    old: { texts: number; strokes?: number; pictures: number },
    now: { texts: number; strokes?: number; pictures: number },
  ) =>
    ({
      ...pairOf(index, { texts: old.texts, strokes: old.strokes ?? 0 }, { texts: now.texts, strokes: now.strokes ?? 0 }),
      imageShare: { old: old.pictures, new: now.pictures },
    }) as PageReport;

  it('gives a page that is a picture of its text, against one with the text as text', () => {
    // A slide exported as one picture in the old file, as text in the new one.
    const report = fixed([pictured(0, { texts: 0, pictures: 1 }, { texts: 26, strokes: 3, pictures: 0.1 }), fixedPage(40, 5, 1)], []);
    expect(picturedPages(report)).toEqual({ old: [0], new: [] });
    const scanned = fixed([pictured(0, { texts: 12, pictures: 0 }, { texts: 0, pictures: 0.97 })], []);
    expect(picturedPages(scanned)).toEqual({ old: [], new: [0] });
  });

  it('gives no page with a picture beside text, or with pictures on both sides', () => {
    // A photograph over half the page, and a caption.
    expect(picturedPages(fixed([pictured(0, { texts: 0, pictures: 0.3 }, { texts: 2, pictures: 0.3 })], []))).toEqual({ old: [], new: [] });
    // Both are pictures, one with a text box put on it.
    expect(picturedPages(fixed([pictured(0, { texts: 0, pictures: 1 }, { texts: 3, pictures: 1 })], []))).toEqual({ old: [], new: [] });
    // A page that has text on both sides.
    expect(picturedPages(fixed([pictured(0, { texts: 4, pictures: 1 }, { texts: 30, pictures: 0 })], []))).toEqual({ old: [], new: [] });
  });

  it('leaves the text drawn as shapes to outlinedPages, and has nothing to say of flowing text', () => {
    const shapes = fixed([pictured(0, { texts: 0, strokes: 2384, pictures: 0.6 }, { texts: 360, strokes: 217, pictures: 0 })], []);
    expect(picturedPages(shapes)).toEqual({ old: [], new: [] });
    expect(picturedPages(flow([0, 2000]))).toEqual({ old: [], new: [] });
  });

  it('reads a Report written before pages said how much pictures cover', () => {
    expect(picturedPages(fixed([pairOf(0, { texts: 0, strokes: 0 }, { texts: 26, strokes: 3 })], []))).toEqual({ old: [], new: [] });
  });

  it('leaves out a file that is nothing but pictures: that is said once, of the whole file', () => {
    const page = pictured(0, { texts: 0, pictures: 1 }, { texts: 26, strokes: 3, pictures: 0.1 });
    expect(picturedPages(fixed([page], [], 1, true))).toEqual({ old: [], new: [] });
  });
});

describe('pageRuns', () => {
  it('writes pages that follow one another as one run, from the first to the last', () => {
    expect(pageRuns([0, 1, 2, 4, 7, 8], 4)).toEqual({ runs: [[0, 2], [4, 4], [7, 8]], more: 0 });
  });

  it('gives the first runs and how many pages more, where there are more runs than that', () => {
    expect(pageRuns([2, 7, 14, 53, 54, 55, 70], 3)).toEqual({ runs: [[2, 2], [7, 7]], more: 5 });
    expect(pageRuns([], 3)).toEqual({ runs: [], more: 0 });
  });
});

describe('swappedDates', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const dates = (created: string | null, modified: string | null) => ({ created, modified });

  it('gives the dates where the old file says it was changed later than the new one', () => {
    const files = {
      old: dates('2025-03-01T00:00:00.000Z', '2025-03-14T00:00:00.000Z'),
      new: dates('2024-10-01T00:00:00.000Z', '2024-11-02T00:00:00.000Z'),
    };
    expect(swappedDates(files, DAY)).toEqual({ old: '2025-03-14T00:00:00.000Z', new: '2024-11-02T00:00:00.000Z' });
  });

  it('…or made later, where that is all the two files say', () => {
    const files = { old: dates('2025-03-14T00:00:00.000Z', null), new: dates('2024-11-02T00:00:00.000Z', null) };
    expect(swappedDates(files, DAY)).toEqual({ old: '2025-03-14T00:00:00.000Z', new: '2024-11-02T00:00:00.000Z' });
  });

  it('…or changed later, where both were made at the same time', () => {
    const files = {
      old: dates('2025-01-10T00:00:00.000Z', '2025-03-14T00:00:00.000Z'),
      new: dates('2025-01-10T00:00:00.000Z', '2025-02-01T00:00:00.000Z'),
    };
    expect(swappedDates(files, DAY)).toEqual({ old: '2025-03-14T00:00:00.000Z', new: '2025-02-01T00:00:00.000Z' });
  });

  it('says nothing where the old file is the older one', () => {
    const files = { old: dates(null, '2024-11-02T00:00:00.000Z'), new: dates(null, '2025-03-14T00:00:00.000Z') };
    expect(swappedDates(files, DAY)).toBeNull();
  });

  it('says nothing where an old file was saved again after the new one was made', () => {
    const files = {
      old: dates('2022-04-01T00:00:00.000Z', '2025-06-01T00:00:00.000Z'),
      new: dates('2025-03-14T00:00:00.000Z', '2025-03-14T00:00:00.000Z'),
    };
    expect(swappedDates(files, DAY)).toBeNull();
  });

  it('says nothing of two files made within a day of each other, as by exporting both in one go', () => {
    const files = { old: dates('2025-03-14T10:00:05.000Z', null), new: dates('2025-03-14T10:00:02.000Z', null) };
    expect(swappedDates(files, DAY)).toBeNull();
  });

  it('says nothing where a file does not say when it was made', () => {
    expect(swappedDates({ old: dates('2025-03-14T00:00:00.000Z', null), new: dates(null, null) }, DAY)).toBeNull();
    expect(swappedDates({ old: dates(null, null), new: dates(null, '2024-11-02T00:00:00.000Z') }, DAY)).toBeNull();
  });
});
