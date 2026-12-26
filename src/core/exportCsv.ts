import { shortenLeaders } from './leaders';
import { markNames } from './marks/name';
import { numbersOf } from './notes/numbers';
import { numberOrder } from './order';
import { keyOf } from './tables/align';
import {
  countedOn,
  isRestyled,
  isWhole,
  pageRuns,
  pagesOf,
  sheetOf,
  sidePagesOf,
  styleChange,
  type ChangeItem,
  type ChangeKind,
  type ChangePart,
  type HistoryText,
  type Known,
  type Report,
  type ReviewStatus,
  type StyleChange,
} from './report';

// The CSV export: one row per item of the Report, but a row per cell of a
// change to a table, and per row of a table put in or taken out. The words
// come from the caller, so that every string of the interface stays in one
// place.

export interface CsvLabels {
  /** Number, old page, new page, kind, old value, new value, status, note. */
  header: readonly [string, string, string, string, string, string, string, string];
  kind: Record<ChangeKind, string>;
  status: Record<ReviewStatus, string>;
  /**
   * Page by page: the headings of the columns that say which sheet a change
   * is on, there where the title block of any says it (see PageReport.sheet):
   * its number and its title…
   */
  sheet: readonly [number: string, title: string];
  /** …and, there where pages without a title block have their number printed on them, that number in each file. */
  printed: readonly [old: string, now: string];
  /** Page by page: the heading of the column that says where on its sheet a change is, there where the report tells it of any… */
  place: string;
  /** …and what it says of one (see ChangeItem.where); empty for none. */
  placeOf: (item: ChangeItem) => string;
  /** What stands in the value columns for a group of strokes. */
  strokes: (count: number) => string;
  /** …for a mark the sheet explains, by what it says of it; and how it was turned, in the column of `changes`. */
  mark: (name: string) => string;
  markTurned: (known: Pick<Known, 'turn' | 'flipped'>) => string;
  /** …for a figure as a whole; and how large it is now, of what it was (percent), in the column of `changes`. */
  figure: (lines: number, texts: number) => string;
  figureScaled: (percent: number) => string;
  /** …and for a whole page. */
  page: string;
  /** Text that moved, where it is not "only moved": all of it in flowing text; a note or a table of a sheet whose contents changed too. */
  movedText: string;
  /** Page by page: …of which what changed in it is in lines of its own. */
  apart: (kind: string) => string;
  /** Page by page: text that is the same, but drawn at another size or angle (see isRestyled)… */
  restyled: string;
  /** …and from what to what, in the column of `changes`. */
  restyledTo: (change: StyleChange) => string;
  /** Flowing text: text that moved and was changed a little on the way. */
  movedChanged: string;
  /** Flowing text, and the notes of a sheet: the items of a list that were numbered anew. */
  renumbered: string;
  /** Flowing text: the kind of a change to a header or a footer. */
  inHeader: (kind: string) => string;
  inFooter: (kind: string) => string;
  /** The kind of a change to cells of a table, to a whole row of one, to a whole column. */
  inTable: (kind: string) => string;
  tableRow: (kind: string) => string;
  tableColumn: (kind: string) => string;
  /** Page by page: …to all of a table at once; and one that says what it said, its rows and columns set otherwise, or a note its lines. */
  wholeTable: (kind: string) => string;
  relaid: string;
  /**
   * The headings of the columns of where a change in a table is: its title,
   * its row, its column. There where any change is in a table.
   */
  tableNames: readonly [table: string, row: string, column: string];
  /** The headings of the columns of the change history, there where any is written (see ChangeItem.history)… */
  history: readonly [what: string, before: string, after: string, by: string];
  /** …and who wrote it, in the last of them. */
  writtenBy: Record<HistoryText['by'], string>;
  /** …and what stands in that of the row for a cell of its header. */
  tableHead: string;
  /** Flowing text, and the notes of a sheet: a sentence that changed in several places; the values list each of them. */
  several: (kind: string, count: number) => string;
  /** The heading of the column that says what changed where the two values do not show it. */
  changes: string;
  /** Flowing text, and the notes of a sheet: the heading of the column with the sentence a change is in (see ChangeItem.context). */
  context: string;
  /**
   * Page by page: the pages of a file that the same change on several pages
   * is on (see ChangeItem.repeats), given as runs such as 「1–43」, joined.
   */
  pageRuns: (runs: string[]) => string;
  /** …and one such change, as the list writes it. */
  part: {
    changed: (oldValue: string, newValue: string) => string;
    added: (value: string) => string;
    removed: (value: string) => string;
  };
}

const NUMBER = /^[+-]\d[\d.,]*$/;
/** Between the changes of one sentence, in a value column. */
const SEPARATOR = ' / ';

/**
 * Values Excel opens as something other than what they say: a number in
 * brackets as a negative one, 3.0 as 3, 007 as 7, +1 as 1, 1E5 as 100000,
 * twelve digits or more in exponent form, 3/4 and 3-1 as dates, 10:30 as a
 * time, true as TRUE. A value that reads (1) on the drawing must not read -1
 * in the list someone was handed.
 */
const EXCEL_READS_OTHERWISE: readonly RegExp[] = [
  /^\(\s*[+-]?[\d,]*\.?\d+\s*\)$/,
  /^[+-]?0\d/,
  /^[+-]?[\d,]*\.\d*0%?$/,
  /^[+-]?[\d,]+\.%?$/,
  /^\+\d/,
  /^[+-]?[\d.]+e[+-]?\d+$/i,
  /^[+-]?\d{12,}/,
  /^\d{1,4}[/-]\d{1,4}(?:[/-]\d{1,4})?$/,
  /^\d{1,4}\.\d{1,2}\.\d{1,4}$/,
  /^\d{1,2}:\d{1,4}(?::\d{1,4})?$/,
  /^(?:true|false)$/i,
];

/** The most characters a cell of Excel holds. */
const EXCEL_CELL = 32767;

/**
 * One CSV field (RFC 4180). A leading apostrophe, which Excel does not show,
 * makes it take the value as the text it is: where it would run the value as
 * a formula (starting with = or @, or with + or - unless it is a number):
 * texts come out of PDFs and are not to be trusted; and where it would show
 * another number, a date or a time in its place.
 */
export function csvCell(value: string): string {
  let cell = value;
  const formula = /^[=@\t\r]/.test(cell) || (/^[+-]/.test(cell) && !NUMBER.test(cell));
  const trimmed = cell.trim();
  if (formula || EXCEL_READS_OTHERWISE.some((pattern) => pattern.test(trimmed))) cell = `'${cell}`;
  // Longer than a cell of Excel holds (a preamble left out whole, 45,000
  // characters): cut short, and said so. The whole is in the JSON.
  if (cell.length > EXCEL_CELL) {
    let end = EXCEL_CELL - 1;
    if (/[\uD800-\uDBFF]/.test(cell[end - 1]!)) end--;
    cell = `${cell.slice(0, end)}…`;
  }
  return /[",\r\n]|^\s|\s$/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

/** The marks of a change, by all the sheet says of them. */
function marksOf(mark: NonNullable<Known['mark']>, labels: CsvLabels): [old: string, now: string] {
  const names = markNames(mark, true);
  return [names.old === null ? '' : labels.mark(names.old), names.new === null ? '' : labels.mark(names.new)];
}

function values(item: ChangeItem, labels: CsvLabels): [old: string, now: string] {
  if (item.table?.part === 'table') {
    // A whole table that says what it said: what stands at its top, which tells it from others.
    const top = (text: string | null) => (text ?? '').split('\n')[0]!;
    return [top(item.oldValue), top(item.newValue)];
  }
  if (item.target === 'text' || item.target === 'header' || item.target === 'footer' || item.target === 'table') {
    // A sentence that changed in several places: each place, in the same
    // order in both columns. Not where the values say it all already: the
    // whole sentence, the whole of the text that moved, or the numbers a
    // list went from and to.
    if (!isWhole(item) && item.parts && item.parts.length > 1) {
      // A side that has nothing in any of them is empty, not a row of separators.
      const side = (texts: (string | null)[]) =>
        texts.every((text) => text === null) ? '' : texts.map((text) => text ?? '').join(SEPARATOR);
      return [side(item.parts.map((part) => part.oldValue)), side(item.parts.map((part) => part.newValue))];
    }
    return [item.oldValue ?? '', item.newValue ?? ''];
  }
  if (item.target === 'region') return ['', ''];
  if (item.known?.mark) return marksOf(item.known.mark, labels);
  const what = (count: number) => (item.figure ? labels.figure(count, item.figure.texts) : item.target === 'stroke' ? labels.strokes(count) : labels.page);
  return [item.kind === 'added' ? '' : what(item.oldCount ?? item.count), item.kind === 'removed' ? '' : what(item.count)];
}

/**
 * What changed, where the value columns do not show it: where they hold a
 * whole sentence or the whole of a text that moved; two long texts side by
 * side do not show where they differ. Page by page also where they hold the
 * same text twice, and only its look changed.
 */
function changes(item: ChangeItem, labels: CsvLabels): string {
  if (item.figure) return Math.abs(item.figure.scale - 1) < 0.005 ? '' : labels.figureScaled(Math.round(item.figure.scale * 100));
  if (item.known?.mark) {
    // What a letter that changed makes of the mark it is in.
    if (item.target === 'text') return marksOf(item.known.mark, labels).filter(Boolean).join(' → ');
    return item.known.turn === undefined ? '' : labels.markTurned(item.known);
  }
  const look = styleChange(item);
  // The words of the screen, which keep the two sizes on one line: a search of the sheet is typed with plain spaces.
  if (look) return labels.restyledTo(look).replace(/\u00a0/g, ' ');
  if (!item.parts || !(item.sentence || item.kind === 'moved')) return '';
  const partText = (part: ChangePart) =>
    part.oldValue !== null && part.newValue !== null
      ? labels.part.changed(part.oldValue, part.newValue)
      : part.newValue !== null
        ? labels.part.added(part.newValue)
        : labels.part.removed(part.oldValue ?? '');
  return item.parts.map(partText).join(SEPARATOR);
}

/** The names of a row or a column of a table, from the outer one in, as one. */
const names = (levels: readonly string[] | undefined) => (levels ?? []).join(' ');

/** The row of a table a change is in: its names, else its number; for its header, that word. */
const rowOf = (item: ChangeItem, labels: CsvLabels) =>
  item.table!.part === 'head' ? labels.tableHead : names(item.table!.row) || (item.table!.number ?? '');

/** Page by page, where in a table text that changed is: its title, its row, its column; empty for none. */
function tablePlace(item: ChangeItem, labels: CsvLabels): [table: string, row: string, column: string] {
  if (!item.table) return ['', '', ''];
  return [item.table.caption ?? '', rowOf(item, labels), names(item.table.column)];
}

/** The kind column where all that changed is the number of a note, or those of a list: a number beside another reads as a value. */
function numberedKind(item: ChangeItem, labels: CsvLabels): string | null {
  if (item.renumbered) return labels.several(labels.renumbered, item.count);
  return item.target === 'text' && numbersOf(item) ? labels.renumbered : null;
}

/** The kind column of an item page by page, but for a change to cells of a table (see cellLines). */
function fixedKind(item: ChangeItem, labels: CsvLabels): string {
  const anew = numberedKind(item, labels);
  if (anew) return anew;
  let kind = isRestyled(item) ? labels.restyled : item.relaid || item.table?.relaid ? labels.relaid : labels.kind[item.kind];
  if (item.figure?.changed) kind = labels.apart(labels.movedText);
  if (item.kind === 'moved' && item.target !== 'stroke' && keyOf(item.oldValue ?? '') !== keyOf(item.newValue ?? '')) {
    kind = labels.apart(kind === labels.relaid ? kind : labels.movedText);
  }
  if (item.target === 'table') return labels.wholeTable(kind);
  return item.target === 'text' && item.count > 1 ? labels.several(kind, item.count) : kind;
}

/**
 * A change to cells of a table, a line for each cell. A row of a table
 * that changed in several cells, a row or a column put in or taken out: each
 * of its cells by itself, with what was done to it, its values, and the
 * names of its row and of its column. One value in a column of the
 * spreadsheet, as it is in the table: no separators to tell from what the
 * cells have, and figures that Excel reads as figures.
 */
function cellLines(item: ChangeItem, labels: CsvLabels) {
  const where = item.table!;
  const cells: ChangePart[] = item.parts && item.parts.length > 0 ? item.parts : [{ oldValue: item.oldValue, newValue: item.newValue }];
  return cells.map((cell) => {
    const kind = labels.kind[cell.oldValue === null ? 'added' : cell.newValue === null ? 'removed' : 'changed'];
    const [whole, row, column] =
      where.part === 'row'
        ? [labels.tableRow(labels.kind[item.kind]), rowOf(item, labels), names(cell.column)]
        : where.part === 'column'
          ? [labels.tableColumn(labels.kind[item.kind]), names(cell.row), names(where.column)]
          : [labels.inTable(kind), rowOf(item, labels), names(cell.column ?? where.column)];
    return { kind: whole, old: cell.oldValue ?? '', now: cell.newValue ?? '', place: [where.caption ?? '', row, column] };
  });
}

/** A whole table put in or taken out, a line for each of its rows. */
function rowLines(item: ChangeItem, labels: CsvLabels) {
  const added = item.kind === 'added';
  const rows = ((added ? item.newValue : item.oldValue) ?? '').split('\n');
  return rows.map((row) => ({ kind: fixedKind(item, labels), old: added ? '' : row, now: added ? row : '', place: tablePlace(item, labels) }));
}

/** The kind column of a flowing-text item, but for a change to a table (see cellLines). */
function flowKind(item: ChangeItem, labels: CsvLabels): string {
  if (item.kind === 'moved') return item.parts ? labels.movedChanged : labels.movedText;
  const anew = numberedKind(item, labels);
  if (anew) return anew;
  const kind = labels.kind[item.kind];
  if (item.target === 'header') return labels.inHeader(kind);
  if (item.target === 'footer') return labels.inFooter(kind);
  return item.count > 1 ? labels.several(kind, item.count) : kind;
}

/**
 * UTF-8 text with a byte order mark (so that Excel reads it as UTF-8), a
 * header row, and CRLF after every row.
 *
 * The rows are in the order of the numbers (see numberOrder): that of the
 * list, with 移動のみ last. The first column is the number the list gives
 * each item (see itemNumbers), so that whoever is handed the file can say
 * which one they mean. `keep`: only the
 * items it keeps (what the list shows), with the numbers they have among all.
 *
 * The two page columns are the page numbers in each file (counted from 1),
 * which differ once a sheet was taken out or put in; a file that has no such
 * page leaves its column empty. The same change on several pages names every
 * page it is on in each file, in runs: 1–3・5.
 *
 * Page by page, after those two: what the sheet is called on its own paper,
 * there where any says it (see PageReport.sheet). A set of drawings has two
 * columns, the number and the title of the sheet, as the new file has them,
 * else the old one; a book whose pages have their number printed on them has
 * that number in each file, which is seldom the one counted in the file
 * (where every one is the one counted in the file, the columns would only
 * repeat the pages, and there are none).
 * Then a column that says where on its sheet a change is (see
 * ChangeItem.where): whoever is handed the list has the sheet before them,
 * and no mark on it.
 *
 * Flowing text has no pairs of pages: there the columns are the page of each
 * file the item is at, or where it would stand in the file that has nothing
 * of it. A header or a footer is about the whole file and names no page.
 * The numbers printed on those pages follow in two columns, as page by page.
 * It has two columns more, after the two values: what changed in them (see
 * `changes`), and the sentence it is in. Page by page there is each of the
 * two where it says something of any of the items: text that changed only in
 * its look, the notes of a sheet.
 *
 * Where any change is in a table, three columns more, before the review: the
 * table, the row and the column it is in (see tablePlace). A change to the
 * cells of a table has a row for each of them, each with the number of the
 * item (see cellLines); a whole table put in or taken out has one for each of
 * its rows, to be read as the table is.
 *
 * Where anything is written for the change history, four columns more, right
 * before the review: what it is, before, after, and who wrote it.
 */
export function reportToCsv(
  report: Pick<Report, 'items' | 'pages'> & Partial<Pick<Report, 'mode' | 'flow'>>,
  labels: CsvLabels,
  keep: (item: ChangeItem) => boolean = () => true,
): string {
  const flow = report.mode === 'flow';
  const [no, oldPage, newPage, kind, oldValue, newValue, ...rest] = labels.header;
  // Flowing text has two columns more, after the two values: what changed in
  // them, and the sentence a change is in, without which a word or two put in
  // or taken out says little. Which columns there are goes by the whole
  // report, not by what is kept of it.
  const saysWhat = flow || report.items.some((item) => changes(item, labels) !== '');
  const saysWhere = flow || report.items.some((item) => item.context !== undefined);
  const tables = report.items.some((item) => item.table);
  const places = report.items.some((item) => item.where);
  const told = report.items.some((item) => item.history);
  // What the sheets are called on their own paper: which of these columns there are goes by the whole report too.
  const called = report.pages.map(sheetOf);
  const sheets = !flow && called.some((name) => name?.number !== undefined || name?.title !== undefined);
  // The number printed on a page says something where it is another than the page has in its file: a column of 1, 2, 3 beside the pages says nothing.
  const differs = (printed: string | undefined, page: number | null) => printed !== undefined && printed !== String((page ?? -1) + 1);
  const printed = flow
    ? (['old', 'new'] as const).some((side) => report.flow?.[side].pages.some((page, index) => differs(page.printed, index)))
    : report.pages.some((page) => differs(page.sheet?.old?.page, page.old) || differs(page.sheet?.new?.page, page.new));
  /** Flowing text: the number printed on the page of a file an item is at. */
  const printedAt = (side: 'old' | 'new', page: number | undefined) => (page === undefined ? '' : (report.flow?.[side].pages[page]?.printed ?? ''));
  /** Of the pages an item is on, what each has of something, once each: one value, or all of them as the pages are joined. */
  const ofSheets = (item: ChangeItem, what: (page: number) => string | undefined) => {
    const all = [...new Set(pagesOf(item).sort((a, b) => a - b).map(what))].filter((value): value is string => value !== undefined);
    return all.length > 1 ? labels.pageRuns(countedOn(all)) : (all[0] ?? '');
  };
  const sheetCells = (item: ChangeItem) => [
    ...(printed ? [ofSheets(item, (page) => report.pages[page]?.sheet?.old?.page), ofSheets(item, (page) => report.pages[page]?.sheet?.new?.page)] : []),
    ...(sheets ? [ofSheets(item, (page) => called[page]?.number), ofSheets(item, (page) => called[page]?.title)] : []),
  ];
  /** The cells of an item in those two columns, as far as there are any. */
  const beside = (what: string, where: string) => [...(saysWhat ? [what] : []), ...(saysWhere ? [where] : [])];
  const header = [
    no,
    oldPage,
    newPage,
    ...(printed ? labels.printed : []),
    ...(sheets ? labels.sheet : []),
    ...(places ? [labels.place] : []),
    kind,
    oldValue,
    newValue,
    ...beside(labels.changes, labels.context),
    ...(tables ? labels.tableNames : []),
    ...(told ? labels.history : []),
    ...rest,
  ];
  const rows = [header.map(csvCell).join(',')];
  const number = (index: number | null | undefined) => (index == null ? '' : String(index + 1));
  /** Page by page: the pages of one file the item is on. */
  const pagesIn = (item: ChangeItem, side: 'old' | 'new') => {
    const numbers = sidePagesOf(item, report.pages)[side];
    if (numbers.length <= 1) return number(numbers[0]);
    const { runs } = pageRuns(numbers, Infinity);
    return labels.pageRuns(runs.map(([first, last]) => (first === last ? `${first + 1}` : `${first + 1}–${last + 1}`)));
  };
  const write = (cells: string[]) => rows.push(cells.map(csvCell).join(','));
  numberOrder(report.items, report.mode).forEach((item, at) => {
    if (!keep(item)) return;
    const whole = item.target === 'header' || item.target === 'footer';
    const pages = [
      flow ? number(whole ? null : item.oldSpans?.[0]?.page) : pagesIn(item, 'old'),
      flow ? number(whole ? null : item.newSpans?.[0]?.page) : pagesIn(item, 'new'),
      ...(flow && printed ? [printedAt('old', whole ? undefined : item.oldSpans?.[0]?.page), printedAt('new', whole ? undefined : item.newSpans?.[0]?.page)] : []),
      ...(flow ? [] : sheetCells(item)),
      ...(places ? [labels.placeOf(item)] : []),
    ];
    const { history } = item;
    const review = [
      ...(history ? [history.what, history.before, history.after, labels.writtenBy[history.by]] : told ? ['', '', '', ''] : []),
      labels.status[item.review.status],
      item.review.note,
    ];
    if (item.target === 'table' && item.table && (item.table.part !== 'table' || item.kind === 'added' || item.kind === 'removed')) {
      // The values say it all: the columns after them stay empty. A table of
      // contents' row of dots is written as one (see shortenLeaders).
      const all = item.table.part === 'table' ? rowLines(item, labels) : cellLines(item, labels);
      for (const one of all) {
        write([String(at + 1), ...pages, one.kind, shortenLeaders(one.old), shortenLeaders(one.now), ...beside('', ''), ...one.place, ...review]);
      }
      return;
    }
    const [oldValue, newValue] = values(item, labels);
    write([
      String(at + 1),
      ...pages,
      flow ? flowKind(item, labels) : fixedKind(item, labels),
      shortenLeaders(oldValue),
      shortenLeaders(newValue),
      ...beside(shortenLeaders(changes(item, labels)), shortenLeaders(item.context ?? '')),
      ...(tables ? tablePlace(item, labels) : []),
      ...review,
    ]);
  });
  return `﻿${rows.join('\r\n')}\r\n`;
}
