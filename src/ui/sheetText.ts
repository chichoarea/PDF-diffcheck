import { countedOn, sheetOf, type FlowReport, type PageReport, type SheetName } from '../core/report';
import type { Messages } from '../i18n';

/**
 * What a sheet is called on its own paper, in a line: its number and its
 * title, 「A-04 1階平面図」. Of a page without a title block, the number
 * printed on it, where that is another than `page`, the one it has in its
 * file (from 1): the same number twice says nothing. '' where the sheet does
 * not say, or says nothing more.
 */
export function sheetText(name: SheetName | null | undefined, page: number | null, t: Messages): string {
  if (!name) return '';
  const called = [name.number, name.title].filter((part) => part !== undefined).join(' ');
  if (called !== '') return called;
  return name.page !== undefined && name.page !== String(page) ? t.sheet.printed(name.page) : '';
}

/** The same of a pair of pages: of the sheet as the new file has it, else as the old one does (see sheetOf). */
export function sheetOfPair(page: Pick<PageReport, 'old' | 'new' | 'sheet'> | undefined, t: Messages): string {
  if (!page) return '';
  const name = sheetOf(page);
  const side = name !== null && name === page.sheet?.new ? page.new : page.old;
  return sheetText(name, side === null ? null : side + 1, t);
}

/** So many sheets are named of those the same change is on; of more, the first of them, and how many there are. */
const NAMED = 8;

/**
 * The sheets the same change on several pages is on, in a line: each by its
 * number, or by its title where it has no number, 「図面：A-101・A-102」;
 * of pages without a title block, the numbers printed on them, where any is
 * another than the page has in its file. `on`: the pairs of pages. '' where
 * no sheet says. The pages alone, 「旧 1–4 ページ目」, left it to the reader
 * to turn them over and read each title block.
 */
export function sheetsOfPages(pages: readonly PageReport[], on: readonly number[], t: Messages): string {
  const sorted = [...on].sort((a, b) => a - b);
  const names = sorted.map((page) => sheetOf(pages[page]));
  const each = (what: (name: SheetName, page: number) => string | undefined) =>
    [...new Set(names.map((name, k) => (name ? what(name, sorted[k]!) : undefined)))].filter((value): value is string => value !== undefined);
  const called = each((name) => name.number ?? name.title);
  if (called.length > 0) {
    const runs = countedOn(called);
    return t.sheet.several(runs.slice(0, NAMED), runs.length > NAMED ? called.length : null);
  }
  const fileOf = (name: SheetName, page: number) => {
    const pair = pages[page]!;
    const side = name === pair.sheet?.new ? pair.new : pair.old;
    return side === null ? null : side + 1;
  };
  const differs = names.some((name, k) => name?.page !== undefined && name.page !== String(fileOf(name, sorted[k]!)));
  if (!differs) return '';
  const runs = countedOn(each((name) => name.page));
  return t.sheet.printedOn(runs.slice(0, NAMED), runs.length > NAMED ? each((name) => name.page).length : null);
}

/** Flowing text: the number printed on each page of each file, where it has one (see FlowPageReport.printed). */
export interface Printed {
  old: readonly (string | undefined)[];
  new: readonly (string | undefined)[];
}

/** Those of a Report; none before it is done, or of one compared page by page. */
export const printedOf = (flow: FlowReport | undefined): Printed => ({
  old: flow?.old.pages.map((page) => page.printed) ?? [],
  new: flow?.new.pages.map((page) => page.printed) ?? [],
});

/** Flowing text: the number printed on a page of a file (`page` from 0), in words, where it is another than the page has in the file; else ''. */
export const printedText = (printed: readonly (string | undefined)[], page: number, t: Messages): string =>
  sheetText({ page: printed[page] }, page + 1, t);
