import { describe, expect, it } from 'vitest';
import { messages } from '../i18n';
import type { PageReport } from '../core/report';
import { printedOf, printedText, sheetOfPair, sheetText, sheetsOfPages } from './sheetText';

const t = messages.ja;

describe('sheetText', () => {
  it('writes the number and the title of a sheet, or the one of them there is', () => {
    expect(sheetText({ number: 'A-04', title: '1階平面図' }, 3, t)).toBe('A-04 1階平面図');
    expect(sheetText({ title: '基礎伏図' }, 1, t)).toBe('基礎伏図');
    expect(sheetText({ number: 'S2.1' }, 7, t)).toBe('S2.1');
  });

  it('writes the number printed on a page only where the page has another one in its file', () => {
    expect(sheetText({ page: '24' }, 25, t)).toBe('紙面のページ番号 24');
    expect(sheetText({ page: '9-27' }, 120, t)).toBe('紙面のページ番号 9-27');
    expect(sheetText({ page: '24' }, 24, t)).toBe('');
  });

  it('is empty for a sheet that does not say', () => {
    expect(sheetText(null, 1, t)).toBe('');
    expect(sheetText(undefined, 1, t)).toBe('');
    expect(sheetText({}, 1, t)).toBe('');
  });
});

describe('sheetOfPair', () => {
  it('takes the sheet as the new file has it, and as the old one has it where the new one does not say', () => {
    expect(sheetOfPair({ old: 2, new: 2, sheet: { old: { number: 'A-03' }, new: { number: 'A-04', title: '1階平面図' } } }, t)).toBe('A-04 1階平面図');
    expect(sheetOfPair({ old: 2, new: null, sheet: { old: { number: 'A-03', title: '配置図' } } }, t)).toBe('A-03 配置図');
    expect(sheetOfPair({ old: 2, new: 2 }, t)).toBe('');
    expect(sheetOfPair(undefined, t)).toBe('');
  });

  it('compares a printed number with the page of the file it was read from', () => {
    // The 25th page of the new file has 24 printed on it; the old one had it on its 24th.
    expect(sheetOfPair({ old: 23, new: 24, sheet: { old: { page: '24' }, new: { page: '24' } } }, t)).toBe('紙面のページ番号 24');
    expect(sheetOfPair({ old: 23, new: 23, sheet: { new: { page: '24' } } }, t)).toBe('');
    expect(sheetOfPair({ old: 23, new: null, sheet: { old: { page: '24' } } }, t)).toBe('');
  });
});

describe('sheetsOfPages', () => {
  const set = [
    { old: 0, new: 0, sheet: { old: { number: 'A-101', title: 'FIRST FLOOR PLAN' }, new: { number: 'A-101', title: 'FIRST FLOOR PLAN' } } },
    { old: 1, new: 1, sheet: { new: { number: 'A-102' } } },
    { old: 2, new: 2, sheet: { old: { title: 'BUILDING ELEVATIONS' } } },
    { old: 3, new: 3 },
  ].map((page) => page as PageReport);

  it('names the sheets a change on several pages is on: by the number, or by the title of one that has none', () => {
    expect(sheetsOfPages(set, [0, 1, 2, 3], t)).toBe('図面：A-101・A-102・BUILDING ELEVATIONS');
    expect(sheetsOfPages(set, [3], t)).toBe('');
  });

  it('writes numbers that count on as a run, and says how many there are where it names only the first', () => {
    const many = Array.from({ length: 30 }, (_, page) => ({ old: page, new: page, sheet: { new: { number: `${page + 95}` } } }) as PageReport);
    expect(sheetsOfPages(many, [0, 1, 2, 5], t)).toBe('図面：95–97・100');
    const apart = Array.from({ length: 30 }, (_, page) => ({ old: page, new: page, sheet: { new: { number: `S-${page * 2}` } } }) as PageReport);
    expect(sheetsOfPages(apart, apart.map((_, page) => page), t)).toBe('図面：S-0・S-2・S-4・S-6・S-8・S-10・S-12・S-14 など 30 枚');
  });

  it('gives the numbers printed on pages without a title block, where any is another than the page has in its file', () => {
    const book = [0, 1, 2, 3].map((page) => ({ old: page, new: page, sheet: { old: { page: `${page + 50}` }, new: { page: `${page + 50}` } } }) as PageReport);
    expect(sheetsOfPages(book, [0, 1, 3], t)).toBe('紙面のページ番号 50–51・53');
    const same = [0, 1, 2].map((page) => ({ old: page, new: page, sheet: { new: { page: `${page + 1}` } } }) as PageReport);
    expect(sheetsOfPages(same, [0, 1, 2], t)).toBe('');
  });
});

describe('printedText', () => {
  it('says the number printed on a page of flowing text where it is another than the page has in its file', () => {
    expect(printedText([undefined, '12', '3'], 1, t)).toBe('紙面のページ番号 12');
    expect(printedText([undefined, '12', '3'], 2, t)).toBe('');
    expect(printedText([undefined, '12', '3'], 0, t)).toBe('');
    expect(printedText([], 4, t)).toBe('');
  });

  it('takes the numbers from a Report of flowing text, and has none without one', () => {
    const page = (printed?: string) => ({ size: { width: 595, height: 842 }, textCount: 1, strokeCount: 0, furnitureCount: 0, hidden: { texts: 0, strokes: 0 }, ...(printed && { printed }) });
    const file = (pages: (string | undefined)[]) => ({ pages: pages.map(page), tokens: 1, headers: 0, footers: 0, pageNumbers: 0 });
    expect(printedOf({ old: file([undefined, '12']), new: file(['i']), coarse: 0 })).toEqual({ old: [undefined, '12'], new: ['i'] });
    expect(printedOf(undefined)).toEqual({ old: [], new: [] });
  });
});
