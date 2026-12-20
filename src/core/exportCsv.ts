import { shortenLeaders } from './leaders';
import { numberOrder } from './order';
import {
  isRestyled,
  pageRuns,
  sidePagesOf,
  type ChangeItem,
  type ChangeKind,
  type ChangePart,
  type Report,
  type ReviewStatus,
} from './report';

// The CSV export: one row per item of the Report. The words come from the
// caller, so that every string of the interface stays in one place.

export interface CsvLabels {
  /** Number, old page, new page, kind, old value, new value, status, note. */
  header: readonly [string, string, string, string, string, string, string, string];
  kind: Record<ChangeKind, string>;
  status: Record<ReviewStatus, string>;
  /** What stands in the value columns for a group of strokes. */
  strokes: (count: number) => string;
  /** …and for a whole page. */
  page: string;
  /** Flowing text: text that moved. There it is a change, not "only moved". */
  movedText: string;
  /** Page by page: text that is the same, but drawn at another size or angle (see isRestyled). */
  restyled: string;
  /** Flowing text: text that moved and was changed a little on the way. */
  movedChanged: string;
  /** Flowing text: the items of a list that were numbered anew. */
  renumbered: string;
  /** Flowing text: the kind of a change to a header or a footer. */
  inHeader: (kind: string) => string;
  inFooter: (kind: string) => string;
  /** Flowing text: the kind of a change to cells of a table, to a whole row of one, to a whole column. */
  inTable: (kind: string) => string;
  tableRow: (kind: string) => string;
  tableColumn: (kind: string) => string;
  /**
   * The headings of the columns of where a change in a table is: its title,
   * its row, its column. There where any change is in a table.
   */
  tableNames: readonly [table: string, row: string, column: string];
  /** …and what stands in that of the row for a cell of its header. */
  tableHead: string;
  /** Flowing text: a sentence that changed in several places; the values list each of them. */
  several: (kind: string, count: number) => string;
  /** Flowing text: the heading of the column that says what changed where the two values do not show it. */
  changes: string;
  /** Flowing text: the heading of the column with the sentence a change is in (see ChangeItem.context). */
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

function values(item: ChangeItem, labels: CsvLabels): [old: string, now: string] {
  if (item.target === 'text' || item.target === 'header' || item.target === 'footer' || item.target === 'table') {
    // A sentence that changed in several places: each place, in the same
    // order in both columns. Not where the values say it all already: the
    // whole sentence, the whole of the text that moved, or the numbers a
    // list went from and to.
    const whole = item.sentence || item.renumbered || item.kind === 'moved';
    if (!whole && item.parts && item.parts.length > 1) {
      // A side that has nothing in any of them is empty, not a row of separators.
      const side = (texts: (string | null)[]) =>
        texts.every((text) => text === null) ? '' : texts.map((text) => text ?? '').join(SEPARATOR);
      return [side(item.parts.map((part) => part.oldValue)), side(item.parts.map((part) => part.newValue))];
    }
    return [item.oldValue ?? '', item.newValue ?? ''];
  }
  if (item.target === 'region') return ['', ''];
  const what = item.target === 'stroke' ? labels.strokes(item.count) : labels.page;
  return [item.kind === 'added' ? '' : what, item.kind === 'removed' ? '' : what];
}

/**
 * Flowing text: what changed, where the value columns hold a whole sentence
 * or the whole of a text that moved. Two long texts side by side do not show
 * where they differ.
 */
function changes(item: ChangeItem, labels: CsvLabels): string {
  const partText = (part: ChangePart) =>
    part.oldValue !== null && part.newValue !== null
      ? labels.part.changed(part.oldValue, part.newValue)
      : part.newValue !== null
        ? labels.part.added(part.newValue)
        : labels.part.removed(part.oldValue ?? '');
  // Cells of a table: each with the names of its column, which the values do
  // not have; not those of a heading, which is what changed.
  if (item.target === 'table' && item.table && (item.table.part === 'cell' || item.table.part === 'head')) {
    const parts = item.parts ?? [{ oldValue: item.oldValue, newValue: item.newValue, column: item.table.column }];
    const head = item.table.part === 'head';
    return parts.map((part) => [head ? '' : names(part.column), partText(part)].filter(Boolean).join(' ')).join(SEPARATOR);
  }
  if (!item.parts || !(item.sentence || item.kind === 'moved')) return '';
  return item.parts.map(partText).join(SEPARATOR);
}

/** The names of a row or a column of a table, from the outer one in, as one. */
const names = (levels: readonly string[] | undefined) => (levels ?? []).join(' ');

/** Where in a table a change is: its title, its row, its column (those of each cell, as the values list them); empty for none. */
function tablePlace(item: ChangeItem, labels: CsvLabels): [table: string, row: string, column: string] {
  const where = item.table;
  if (!where) return ['', '', ''];
  const row = where.part === 'column' ? '' : where.part === 'head' ? labels.tableHead : names(where.row) || (where.number ?? '');
  const several = item.parts && item.parts.length > 1;
  const column = where.part === 'row' ? '' : several ? item.parts!.map((part) => names(part.column)).join(SEPARATOR) : names(where.column);
  return [where.caption ?? '', row, column];
}

/** The kind column of a flowing-text item. */
function flowKind(item: ChangeItem, labels: CsvLabels): string {
  if (item.kind === 'moved') return item.parts ? labels.movedChanged : labels.movedText;
  if (item.renumbered) return labels.several(labels.renumbered, item.count);
  const kind = labels.kind[item.kind];
  if (item.target === 'header') return labels.inHeader(kind);
  if (item.target === 'footer') return labels.inFooter(kind);
  if (item.table?.part === 'row') return labels.tableRow(kind);
  if (item.table?.part === 'column') return labels.tableColumn(kind);
  const what = item.target === 'table' ? labels.inTable(kind) : kind;
  return item.count > 1 ? labels.several(what, item.count) : what;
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
 * Flowing text has no pairs of pages: there the columns are the page of each
 * file the item is at, or where it would stand in the file that has nothing
 * of it. A header or a footer is about the whole file and names no page.
 * It has one column more, after the two values (see `changes`).
 *
 * Where any change is in a table, three columns more, before the review: the
 * table, the row and the column it is in (see tablePlace).
 */
export function reportToCsv(
  report: Pick<Report, 'items' | 'pages'> & Partial<Pick<Report, 'mode'>>,
  labels: CsvLabels,
  keep: (item: ChangeItem) => boolean = () => true,
): string {
  const flow = report.mode === 'flow';
  // Flowing text has two columns more, after the two values: what changed in
  // them, and the sentence a change is in, without which a word or two put in
  // or taken out says little.
  const [no, oldPage, newPage, kind, oldValue, newValue, ...rest] = labels.header;
  const tables = report.items.some((item) => item.table);
  const header = [
    no,
    oldPage,
    newPage,
    kind,
    oldValue,
    newValue,
    ...(flow ? [labels.changes, labels.context] : []),
    ...(tables ? labels.tableNames : []),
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
  numberOrder(report.items, report.mode).forEach((item, at) => {
    if (!keep(item)) return;
    // A table of contents' row of dots is written as one (see shortenLeaders).
    const [oldValue, newValue] = values(item, labels);
    const old = shortenLeaders(oldValue);
    const now = shortenLeaders(newValue);
    const whole = item.target === 'header' || item.target === 'footer';
    rows.push(
      [
        String(at + 1),
        flow ? number(whole ? null : item.oldSpans?.[0]?.page) : pagesIn(item, 'old'),
        flow ? number(whole ? null : item.newSpans?.[0]?.page) : pagesIn(item, 'new'),
        flow ? flowKind(item, labels) : isRestyled(item) ? labels.restyled : labels.kind[item.kind],
        old,
        now,
        ...(flow ? [shortenLeaders(changes(item, labels)), shortenLeaders(item.context ?? '')] : []),
        ...(tables ? tablePlace(item, labels) : []),
        labels.status[item.review.status],
        item.review.note,
      ]
        .map(csvCell)
        .join(','),
    );
  });
  return `﻿${rows.join('\r\n')}\r\n`;
}
