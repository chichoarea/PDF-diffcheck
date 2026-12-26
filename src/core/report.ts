import type { FileDates } from './engine';
import type { Rect, Similarity, Size } from './geometry';
import type { SheetLanguage } from './language';
import { lettersOf } from './letters';
import type { PlacedApart } from './apart';
import type { Registration } from './registration';
import { DEFAULT_PARAMS, type PipelineParams, type TextDiffParams } from './params';
import { reflowOf, type Reflow } from './reflow';
import type { Room } from './room';

// The Report JSON. It is the single source of truth: the list, the markers on
// the drawing and every export read this and nothing else.

export const REPORT_FORMAT = 'pdf-sabun.report';
export const REPORT_VERSION = 1;

/** 'unexplained': the pictures differ there and no other item accounts for it. */
export type ChangeKind = 'added' | 'removed' | 'changed' | 'moved' | 'unexplained';
/**
 * 'stroke': lines and curves, possibly several neighbouring ones as one item.
 * 'region': an area of the page, for an unexplained difference.
 * 'header', 'footer': text that stands on page after page, compared once for
 * the whole file (flowing text only).
 * 'table': of a table ruled into cells: its cells, where both files have it
 * and it is compared cell by cell; page by page also the table itself, put
 * in, taken out or moved (see ChangeItem.table).
 */
export type ChangeTarget = 'text' | 'stroke' | 'page' | 'region' | 'header' | 'footer' | 'table';

/**
 * How two files are compared.
 * 'fixed': page against page, for drawings and anything whose layout stays put.
 * 'flow': as one text from the first page to the last, for documents in which
 * a change pushes what follows on to the next line and page.
 */
export type CompareMode = 'fixed' | 'flow';

/** A place in a file: a box on one of its pages. */
export interface PageSpan {
  /** 0-based page in that file. */
  page: number;
  box: Rect;
}
/**
 * A verdict on a change: not reviewed yet; fine (approved); something to be
 * done about it, a fix, a check, someone told (rejected); or nothing really
 * changed there, the tool was wrong (dismissed). The names are those of the
 * first two verdicts, kept for the records exported with them.
 */
export type ReviewStatus = 'unreviewed' | 'approved' | 'rejected' | 'dismissed';

export interface TextAttrs {
  /** Font size in points as drawn. */
  size: number;
  /** Baseline direction in degrees. */
  angle: number;
}

/** One of several changes within a sentence of flowing text, or a row of a table. */
export interface ChangePart {
  /** The words taken out; null where words were only put in. */
  oldValue: string | null;
  /** The words put in; null where words were only taken out. */
  newValue: string | null;
  /** A row of a table: the names of the column of the cell, and as many as tell it apart (see TableWhere). */
  column?: string[];
  short?: string[];
  /** A column of a table put in or taken out: the names of the row of the cell (its number, where it has none). */
  row?: string[];
  /**
   * Page by page, a note that changed in several places, or that has another
   * number: which of `newSpans` of the item this one begins in. None where
   * nothing of it is on the new page: words that were only taken out.
   */
  span?: number;
  /**
   * Text that moved and was changed a little on the way: where the words of
   * this change are in each file (the spans of the item are all of the text).
   * The side that has none has one box of no width, where they would stand.
   */
  oldSpans?: PageSpan[];
  newSpans?: PageSpan[];
}

/**
 * Where in a table a change is (ChangeItem.table): the row and the column
 * by their names, as the table has them, not by their place.
 */
export interface TableWhere {
  /**
   * The title of the table: the line right above it, then the unit of its
   * figures where that line does not have it (a note alone above the table,
   * or in the cell of its header over its names); null where there is none.
   */
  caption: string | null;
  /**
   * What changed: cells of a row ('cell'), of the header ('head'); a whole
   * row or column put in or taken out ('row', 'column'). Page by page also
   * the whole table ('table'): put in or taken out, moved on its sheet, or
   * many of its cells only set in another type.
   */
  part: 'cell' | 'head' | 'row' | 'column' | 'table';
  /**
   * The names of the row, from the group it is in to its own; empty for the
   * header or a column. Those of the new file, but for a row taken out.
   */
  row: string[];
  /**
   * As few of those as tell the row from the other rows of the table
   * (「【事業会社】 資産合計」 for 「資産の部 【事業会社】 資産合計」, beside
   * 「資産の部 資産合計」): what a line of the list writes. Only where that is
   * fewer than all of them.
   */
  rowShort?: string[];
  /**
   * So many of the last of `row` (and of `rowShort`) are cells beside the
   * name, which other rows have too (「本管」 of 200, 250 and 300).
   */
  beside?: number;
  /**
   * The names of the column, from the top of the header down; empty for a
   * row, or for cells in several columns (each part has its own).
   */
  column: string[];
  /**
   * As many of those as tell the column from the other columns of the table
   * (「第4四半期 実績」 for 「第4四半期連結会計期間 米国会計基準 2014年度
   * 実績」 beside 「通期 実績」): what the list writes.
   */
  short?: string[];
  /** The number of the row, where a column numbers the rows (「序号」「No.」). */
  number?: string;
  /**
   * A whole table that says what it said ('table', moved): it did not go
   * elsewhere as it was, but is laid out otherwise, wherever it stands now: a
   * column wider, a row higher, text elsewhere in its cell.
   */
  relaid?: true;
}

/**
 * Page by page: where on its sheet a change is, by what the sheet itself has
 * names for (see where/place.ts): that of the new file, or of the old one for
 * what only that has. It has all that can be told; the list writes the most
 * telling of it.
 */
export interface Where {
  /** In the title block; `near` is then the word there that says what it is (縮尺, DATE), and nothing else is said of it. */
  block?: true;
  /** Outside of the frame of the sheet, where plotting writes the file and the date. */
  outside?: true;
  /** It is the number of the page, and nothing else is said of it. */
  pageNumber?: true;
  /** The title of the figure it is in, where the sheet has several: 「1階平面図」, 「5 SECTION」. */
  figure?: string;
  /** It is that title itself, or what is written with it, its number or its scale. */
  atTitle?: true;
  /**
   * The axes of the plan it is at: those across it, then those down it, each
   * the one it is on (X2) or the two it is between, or goes from and to
   * (X2, X3); with an empty one for what is beyond the last of them (X6, '').
   * Of an elevation only one of the two; `part` is then how far up it is.
   */
  axes?: string[][];
  /** The field of the frame of the sheet it is in (C4), or from which to which it goes. */
  field?: string[];
  /** In the notes: the heading it is under (CONCRETE, 「三、地面工程」), and the number of the clause it is in (5, 3.1). */
  section?: string;
  clause?: string;
  /** The sheet has several notes with this heading: which of them it is, the rest tells, as it would of the heading. */
  ofSeveral?: true;
  /** What is written near it, in the same bays or the same field, and nowhere else there; or, without these, on the sheet or in that figure. */
  near?: string;
  /**
   * In which third of the sheet it is, or of the figure where one is named:
   * 0, 1 or 2 from the left (`x`) and from the top (`y`). Not there for what
   * goes over most of it that way.
   */
  part: { x?: 0 | 1 | 2; y?: 0 | 1 | 2 };
}

/**
 * What a change is, in the words of a change history: what was done to what,
 * how it was before and how it is after. Written by the tool itself where it
 * knows (see draft.ts), by an AI service its user has asked to (see core/ai),
 * which is sure of it or not, or by a person, who may have begun with what
 * either of them wrote.
 */
export interface HistoryText {
  what: string;
  before: string;
  after: string;
  by: 'tool' | 'ai' | 'unsure' | 'person';
}

/**
 * Page by page, of lines that changed: what there is no doubt of, told
 * without anyone looking at the pictures (see marks/changed.ts and
 * marks/known.ts). At least one of `mark`, `shift`, `pen` and `leader` is
 * there.
 */
export interface Known {
  /**
   * The mark there was and the mark there is, each by what the sheet itself
   * says it is, in a table of its marks or a legend: the cells of its row.
   * Null for the side that has none. What is written in it and beside it, and
   * what it is filled with, is part of it, and told with it.
   */
  mark?: { old: string[] | null; new: string[] | null };
  /** With `mark`: other lines inside of it changed as well. */
  rest?: true;
  /** The same lines, so far to the right and so far down from where they were, in points on the paper. */
  shift?: [right: number, down: number];
  /** With `mark`: it was turned so far with the clock, in degrees (90, 180, -90, or 0 where it was only turned over)… */
  turn?: number;
  /** …after it was turned over, left for right. */
  flipped?: true;
  /** The same lines at the same place, drawn with another pen: dashed now or no more, so wide before and now (points), in another colour. */
  pen?: { dashed?: boolean; width?: [old: number, now: number]; colour?: true };
  /** The leader of a note that was put in, taken out or moved, and what that note says. */
  leader?: { note: string; kind: 'added' | 'removed' | 'moved' | 'changed' };
}

export interface ChangeItem {
  id: string;
  /**
   * Index into Report.pages. Flowing text has no pairs of pages: there it is
   * the 0-based page of the new file the item is listed under.
   */
  page: number;
  kind: ChangeKind;
  target: ChangeTarget;
  /** Content before / after. For text: the NFKC-normalised string. */
  oldValue: string | null;
  newValue: string | null;
  /** Where it is on the old page, in old page coordinates. */
  oldBox: Rect | null;
  /** Where it is on the new page, in new page coordinates. */
  newBox: Rect | null;
  oldAttrs: TextAttrs | null;
  newAttrs: TextAttrs | null;
  /**
   * How many objects the item stands for: 1, or the strokes of a group, the
   * cells of a table, or (flowing text, and the notes of a sheet) the separate
   * changes within the one sentence.
   */
  count: number;
  /**
   * Lines put in at the place of others (a symbol for another, a detail drawn
   * anew, a mark a little further along): how many were taken out there.
   * `count` is how many there are now.
   */
  oldCount?: number;
  /**
   * Flowing text, and page by page the cells of a table and the notes of a
   * sheet: every place the item is at in each file, a box for each line (for a
   * header or footer, for each page it stands on), or for each cell, row or
   * column. The side that has nothing of it has one box of no width (a row: of
   * no height), where it would stand. `oldBox` and `newBox` are null on that
   * side; else, in flowing text, they are the first of these, and page by page
   * a box round them all. A note that only moved has its boxes and no more.
   */
  oldSpans?: PageSpan[];
  newSpans?: PageSpan[];
  /**
   * Flowing text, and page by page the cells of a table and the notes of a
   * sheet: the changes one by one, in the order of the text, where the item is
   * more than one of them.
   * - A sentence that changed in several places (`count` > 1): each place.
   *   `oldValue` and `newValue` are those of the first, unless `sentence`.
   * - Text that moved and was changed a little on the way: what changed in it,
   *   each with its own `oldSpans` and `newSpans`.
   * - A list that was numbered anew (`renumbered`): each number.
   * - Several cells of a row of a table, or of its header: each cell. A row or
   *   a column put in or taken out: each of its cells that has text.
   */
  parts?: ChangePart[];
  /**
   * Flowing text, and the notes of a sheet: the sentence changed in so many
   * places that `oldValue` and `newValue` are the whole sentence, as it was
   * and as it is; or, in a note, it changed and stands elsewhere among them.
   */
  sentence?: true;
  /**
   * Flowing text, and the notes of a sheet: the items of a list were numbered
   * anew, as happens when one of them is taken out. `oldValue` and `newValue`
   * are the first and the last number, as 「(4)–(10)」; `count` says how many
   * there are.
   */
  renumbered?: true;
  /**
   * Flowing text, and the notes of a sheet: the sentence the change is in, as
   * it reads in the file that has its words; cut short around the change where
   * it is long. None where the change is a sentence of its own or the whole
   * sentence, nor for text that moved, a list numbered anew, headers and footers.
   */
  context?: string;
  /**
   * Page by page, a note that says what it said (`kind` 'moved') and is where
   * it was, but is broken into lines or spaced otherwise. (One that stands
   * elsewhere only moved, however it is broken now.)
   */
  relaid?: true;
  /**
   * Page by page, a figure as a whole (target 'stroke', `kind` 'moved'): it
   * stands elsewhere on its sheet than the rest of it does, or was made larger
   * or smaller by `scale`. It was compared with itself, as it lies now, so what
   * changed in it has items of its own (`changed`: there are any). `count` is
   * how many lines of it are the same, `texts` how many texts.
   */
  figure?: { scale: number; texts: number; changed?: true };
  /**
   * Where in a table the change is. A change to a table both files have
   * (target 'table'): the cells of one row are one item, like the changes of
   * one sentence, each a part with its column. Page by page also text of a
   * table that is compared by its place on the sheet, or that is only set in
   * another type (target 'text'): one cell (see tables/place.ts).
   */
  table?: TableWhere;
  /**
   * Page by page only: the other pairs of pages (indices into Report.pages,
   * in order) the same change stands on, at the same place: the edition in
   * the header of every sheet, the date in each title block. The item is that
   * of the first page it is on (`page`); its boxes are those it has there.
   * None where it is on one page only. See repeats.ts.
   */
  repeats?: number[];
  /**
   * Page by page, text or cells of a table that say something else now: where
   * on the new page the old value can stand beside the new one without
   * covering anything. One for each of `newSpans`, or of `parts` where these
   * have their own places; without those, one for `newBox`. See room.ts.
   */
  room?: Room[];
  /**
   * Page by page: where on its sheet it is. Not there for whole pages, and
   * missing from a Report written before it was recorded.
   */
  where?: Where;
  /** Of changed lines: what the tool can say of them by itself. */
  known?: Known;
  /**
   * Of changed lines: the id of an item before it, on this page or another,
   * whose lines changed just so: the same shape for the same shape.
   */
  alike?: string;
  /** What it is, for the change history. Not there until it is written. */
  history?: HistoryText;
  review: { status: ReviewStatus; note: string };
}

/** The pairs of pages an item is on: its own, and those it repeats on (see ChangeItem.repeats). */
export const pagesOf = (item: Pick<ChangeItem, 'page' | 'repeats'>): number[] =>
  item.repeats ? [item.page, ...item.repeats] : [item.page];

/** The item is on the pair of pages `page`: its own, or one it repeats on. */
export const isOnPage = (item: Pick<ChangeItem, 'page' | 'repeats'>, page: number): boolean =>
  item.page === page || (item.repeats?.includes(page) ?? false);

export interface PageReport {
  index: number;
  /** 0-based page index in each file; null when that file has no such page. */
  old: number | null;
  new: number | null;
  oldSize: Size | null;
  newSize: Size | null;
  /** Maps old page coordinates onto the new page: what the pages are shown under. */
  transform: Similarity;
  /**
   * What the old page was compared under. The same as `transform` unless the
   * lines showed that the two directions were scaled a little differently.
   */
  registration: Registration;
  /**
   * Figures that were compared under a registration of their own, each with
   * the areas it takes up on the old page and on the new one (see apart.ts).
   * Not there where all of the page was compared under the one.
   */
  apart?: PlacedApart[];
  /**
   * How the transform was found: from `anchors` labels that occur once on
   * both pages, of which `inliers` agree with it. Where far fewer agree than
   * there are, only part of the page kept together.
   */
  alignment: { method: 'identity' | 'text-anchors' | 'none'; anchors: number; inliers: number };
  /** Visible objects that were compared, after normalisation. */
  textCount: { old: number; new: number };
  strokeCount: { old: number; new: number };
  /**
   * The share of each page (0…1) that pictures cover (see imageShare).
   * Missing from a Report written before it was recorded.
   */
  imageShare?: { old: number; new: number };
  /**
   * What is drawn otherwise all over the page: the widths of its lines, or
   * their dashes (see pens.ts). Lines that differ in nothing else are no items.
   * Missing from a Report written before it was recorded, and from pages that
   * only one file has.
   */
  pens?: { widths: boolean; dashes: boolean };
  /**
   * At how many places a line stops for a text in one version, and is drawn
   * through behind it in the other. The line is the same: those are no items.
   */
  throughText?: number;
  /** Objects in the file that cannot be seen and were left out. */
  hidden: { old: HiddenCount; new: HiddenCount };
  /** The pixel comparison; null for a page only one file has. */
  residual: ResidualCount | null;
  /**
   * What the sheet is called on its own paper, in each file: the number and
   * the title in its title block, or the number printed on a page that has
   * none (see where/sheets.ts). Each only where it could be read surely;
   * missing where neither file says, and from a Report written before it was
   * recorded.
   */
  sheet?: { old?: SheetName; new?: SheetName };
}

/**
 * What the sheet of a pair of pages is called: as the new file has it, which
 * is the one in hand; as the old one has it where the new one does not say,
 * or has no such page. Null where neither says.
 */
export const sheetOf = (page: Pick<PageReport, 'sheet'> | undefined): SheetName | null => page?.sheet?.new ?? page?.sheet?.old ?? null;

/**
 * What several sheets are called, shorter: plain numbers that count on by
 * one are written as a run, 10–12, as the pages of a file are; all else
 * stays as it is, where it stands. The same change on 172 pages of a book
 * had 172 numbers in its cell.
 */
export function countedOn(names: readonly string[]): string[] {
  const runs: string[][] = [];
  for (const name of names) {
    const last = runs.at(-1);
    const follows = last !== undefined && /^[1-9]\d*$/.test(name) && /^[1-9]\d*$/.test(last.at(-1)!) && Number(name) === Number(last.at(-1)) + 1;
    if (follows) last.push(name);
    else runs.push([name]);
  }
  return runs.map((run) => (run.length > 1 ? `${run[0]}–${run.at(-1)}` : run[0]!));
}

/** What a sheet is called on its own paper. */
export interface SheetName {
  /** The number of the sheet as its title block has it: A-101, S2.1, 「建施-04」. */
  number?: string;
  /** Its title there: 「1階平面図」, ROOF FRAMING PLAN. */
  title?: string;
  /** Without a title block: the number of the page as it is printed on it (88, 「9-27」). */
  page?: string;
}

export interface ResidualCount {
  /** The pictures compared: pixels per point, and their size in pixels. */
  scale: number;
  width: number;
  height: number;
  /** Pixels that differ. */
  differing: number;
  /** Of those, pixels in the regions reported as unexplained. */
  unexplained: number;
}

export interface HiddenCount {
  texts: number;
  strokes: number;
}

export interface FileReport extends FileDates {
  name: string;
  sha256: string;
  byteLength: number;
  pageCount: number;
  /** No page holds any text or vector path: only pixels can be compared. */
  imageOnly: boolean;
}

/** What the flowing-text comparison read of one page. */
export interface FlowPageReport {
  size: Size;
  /** Visible text runs on the page. */
  textCount: number;
  /** Visible lines and curves on the page. They are not compared: this only says how much is not. */
  strokeCount: number;
  /** Of those text runs, the ones taken as header, footer or page number. */
  furnitureCount: number;
  hidden: HiddenCount;
  /**
   * The number printed on the page (「14」, 「9-27」), read off the page
   * numbers that were dropped: seldom the one the page has in its file, and
   * the one whoever holds the paper goes by. Missing where the page has none
   * that counts the pages on, and from a Report written before it was recorded.
   */
  printed?: string;
}

export interface FlowFileReport {
  pages: FlowPageReport[];
  /** Words and punctuation marks of the text that was compared. */
  tokens: number;
  /** Different headers and footers found, and page numbers dropped. */
  headers: number;
  footers: number;
  pageNumbers: number;
}

/** A part of a page, from its first line to its last, in points from the top of the page. */
export interface PageStretch {
  /** 0-based page in that file. */
  page: number;
  from: number;
  to: number;
}

/** Lines both files have, one after the other: where they are in each. A line between is as far down the one as the other. */
export interface SharedStretch {
  old: PageStretch;
  new: PageStretch;
}

export interface FlowReport {
  old: FlowFileReport;
  new: FlowFileReport;
  /** Stretches too different to compare word by word: reported as replaced. */
  coarse: number;
  /**
   * Tables ruled into cells found in each file (one that goes on over a page
   * break counted once), and how many of them both files have: those are
   * compared cell by cell, and their text is not compared as flowing text.
   * Missing from a Report written before tables were compared.
   */
  tables?: { old: number; new: number; compared: number };
  /**
   * What of each file is where in the other: the text that did not change,
   * where it moved to if it did, and the cells of the tables compared. For
   * going from one file to the same place in the other. Missing from a Report
   * written before it was recorded.
   */
  shared?: SharedStretch[];
}

/**
 * How the tool told the way of comparing from the look of the files (see
 * kind.ts). `sure` is false where it could not tell and compared page by
 * page, the way that leaves nothing uncompared.
 */
export interface Recognized {
  mode: CompareMode;
  sure: boolean;
}

export interface Report {
  format: typeof REPORT_FORMAT;
  formatVersion: typeof REPORT_VERSION;
  tool: { name: string; version: string };
  createdAt: string;
  /** How the files were compared. */
  mode: CompareMode;
  /** Where the tool chose that itself: what it took the files for. Not there where the user chose, or a record of an earlier review did. */
  recognized?: Recognized;
  /**
   * What was compared. Where one of these is false, changes of that kind are
   * not in the report: no item does not mean no change. Flowing text compares
   * the text and nothing else, so a figure that was replaced goes unreported.
   */
  compared: { text: boolean; strokes: boolean; pixels: boolean };
  params: PipelineParams;
  files: { old: FileReport; new: FileReport };
  /** The pairs of pages that were compared. Empty for flowing text. */
  pages: PageReport[];
  /** Page by page: what the sheets of the new file are written in, as far as their letters tell (see language.ts). */
  language?: SheetLanguage;
  /** Flowing text only. */
  flow?: FlowReport;
  items: ChangeItem[];
  warnings: string[];
}

/**
 * Page by page: text that is the same as it was, drawn at another size or
 * angle (and so, mostly, in another place): 書式変更, not a change of its
 * words. Many cells of a table drawn so are one item, `count` of them.
 * Other spaces between the letters are no other words (see lettersOf).
 */
export const isRestyled = (item: Pick<ChangeItem, 'target' | 'kind' | 'oldValue' | 'newValue'>): boolean =>
  (item.target === 'text' || item.target === 'table') &&
  item.kind === 'changed' &&
  item.oldValue !== null &&
  item.newValue !== null &&
  lettersOf(item.oldValue) === lettersOf(item.newValue);

/** An item whose values say it all: its parts are not listed one by one. */
export const isWhole = (item: Pick<ChangeItem, 'kind' | 'sentence' | 'renumbered'>): boolean =>
  item.sentence === true || item.renumbered === true || item.kind === 'moved';

/** What of the look of a text changed (see isRestyled), as it is said to the reader. */
export interface StyleChange {
  /** Its size as it was and as it is, in points; null where that is the same. */
  size: [old: number, now: number] | null;
  /**
   * How far it was turned, in degrees: clockwise as the page is seen, a
   * negative number the other way round, 180 upside down; null where it
   * was not.
   */
  turn: number | null;
}

/** Two sizes with one decimal, which is enough to read (11 for 11.04); with more where that does not tell them apart. */
function rounded(a: number, b: number): [number, number] {
  let pair: [number, number] = [a, b];
  for (const unit of [10, 100, 1000]) {
    pair = [Math.round(a * unit) / unit, Math.round(b * unit) / unit];
    if (pair[0] !== pair[1]) break;
  }
  return pair;
}

/**
 * What changed in text that reads the same as it did: nothing but its look,
 * and by so little, often, that two pictures side by side do not show it (11
 * to 10.6 points). What the comparison takes to be the same (`params`) is not
 * said. Null for any other item.
 */
export function styleChange(
  item: ChangeItem,
  params: Pick<TextDiffParams, 'sizeTolerance' | 'angleTolerance'> = DEFAULT_PARAMS.text,
): StyleChange | null {
  const { oldAttrs: a, newAttrs: b } = item;
  if (!isRestyled(item) || !a || !b) return null;
  const size = Math.abs(a.size - b.size) > params.sizeTolerance * Math.max(a.size, b.size) ? rounded(a.size, b.size) : null;
  // The shorter way round; half a turn is the same both ways.
  let turned = (((b.angle - a.angle) % 360) + 360) % 360;
  if (turned > 180) turned -= 360;
  const turn = Math.abs(turned) > params.angleTolerance ? Math.round(turned * 10) / 10 : null;
  return size || turn !== null ? { size, turn } : null;
}

/**
 * Flowing text: text that moved and was changed a little on the way (see
 * ChangeItem.parts). One item, a move, that is also a change of its words.
 */
export const movedAndChanged = (item: Pick<ChangeItem, 'kind' | 'parts'>): boolean =>
  item.kind === 'moved' && item.parts !== undefined && item.parts.length > 0;

/** A change with its places (see ChangePart.oldSpans). */
export type PlacedPart = ChangePart & Required<Pick<ChangePart, 'oldSpans' | 'newSpans'>>;

/**
 * What changed in text that moved, each change with its places. None for any
 * other item, whose own spans are the places of its changes.
 */
export const changesInMoved = (item: Pick<ChangeItem, 'parts'>): PlacedPart[] =>
  (item.parts ?? []).filter((part): part is PlacedPart => part.oldSpans !== undefined && part.newSpans !== undefined);

export interface Summary {
  /** 変更: added + removed + changed; for flowing text, moved as well. */
  changes: number;
  /** 未説明. */
  unexplained: number;
  /** 移動のみ. */
  moved: number;
}

const median = (values: readonly number[]) =>
  values.length === 0 ? 0 : [...values].sort((a, b) => a - b)[values.length >> 1]!;

/**
 * Why the other way of comparing is suggested.
 * 'reflow': text compared page by page that was broken into lines or pages anew.
 * 'drawing': flowing text whose pages are full of lines.
 * 'textless': flowing text most pages of which have no text to compare.
 */
export type SuggestReason = 'reflow' | 'drawing' | 'textless';

export interface Suggestion {
  mode: CompareMode;
  why: SuggestReason;
}

/**
 * The other way of comparing, where the files look as if they were made for
 * it, and why; null where there is nothing to say. Which way to compare is
 * the user's choice and stays so: this is for a note beside the result,
 * shown to someone who may have picked the wrong one without a way to notice.
 *
 * What tells the two kinds of file apart is how much is drawn on a page:
 * a drawing has hundreds of lines, a page of text has none or the rules of
 * a table. Pages that are pictures (a scanned book) have no text to compare
 * as flowing text; page by page, they are compared as they look.
 */
export function suggestedMode(
  report: Pick<Report, 'mode' | 'params' | 'pages' | 'flow' | 'items' | 'files'>,
): Suggestion | null {
  const { suggest } = report.params;
  if (report.mode === 'flow') {
    const pages = report.flow?.new.pages ?? [];
    if (median(pages.map((page) => page.strokeCount ?? 0)) >= suggest.drawingStrokes) {
      return { mode: 'fixed', why: 'drawing' };
    }
    const textless = textlessPages(report);
    const most = (side: 'old' | 'new') => {
      const count = report.flow?.[side].pages.length ?? 0;
      return count > 0 && textless[side].length >= count * suggest.textlessShare;
    };
    return most('old') || most('new') ? { mode: 'fixed', why: 'textless' } : null;
  }
  if (report.files.old.imageOnly || report.files.new.imageOnly) return null;
  const pages = report.pages.filter((page) => page.new !== null);
  if (pages.length === 0) return null;
  if (median(pages.map((page) => page.strokeCount.new)) > suggest.documentStrokes) return null;
  // Pages of text, then. Compared page by page they are fine as long as the
  // text of each page stayed on it. Where it was pushed on to the next page
  // (or single lines were broken differently), what is gone stands in the new
  // text all the same. Many changes alone do not say it (the prices of a
  // form, each changed where it stands), and neither does a page more or
  // less: pages are paired.
  const told = ({ letters, same }: Reflow) => same >= suggest.reflowLetters && same >= letters * suggest.reflowShare;
  const reflow = reflowOf(report.items, suggest.reflowLength);
  // On one page, or a little on every page: a line more pushes one line over each page end.
  const all: Reflow = { letters: 0, same: 0 };
  for (const page of reflow.values()) {
    if (told(page)) return { mode: 'flow', why: 'reflow' };
    all.letters += page.letters;
    all.same += page.same;
  }
  return told(all) ? { mode: 'flow', why: 'reflow' } : null;
}

/** Pages of each file (0-based), for a note that names them. */
export interface SidePages {
  old: number[];
  new: number[];
}

/**
 * Flowing text: the pages that have no text of their own to compare, in each
 * file, and so were not compared at all. Their text, if they show any, is a
 * picture or drawn as shapes; or they are figures, or blank. A header or a
 * page number is not text of the page's own. None for pages compared page by
 * page, where a page without text is compared as it looks.
 */
export function textlessPages(report: Pick<Report, 'mode' | 'flow'>): SidePages {
  if (report.mode !== 'flow' || !report.flow) return { old: [], new: [] };
  const of = (pages: readonly FlowPageReport[]) =>
    pages.flatMap((page, n) => (page.textCount - page.furnitureCount <= 0 ? [n] : []));
  return { old: of(report.flow.old.pages), new: of(report.flow.new.pages) };
}

/**
 * Page by page: the pages whose text is drawn as shapes, in each file. Such a
 * page has no text, against a page that has, and many more lines than it
 * (see SuggestParams.outlinedStrokes): its words are compared as lines, and
 * every one of them is a line added or removed. None for flowing text.
 */
export function outlinedPages(report: Pick<Report, 'mode' | 'params' | 'pages'>): SidePages {
  const found: SidePages = { old: [], new: [] };
  if (report.mode !== 'fixed') return found;
  const least = report.params.suggest.outlinedStrokes;
  for (const page of report.pages) {
    if (page.old === null || page.new === null) continue;
    for (const [side, other] of [['old', 'new'], ['new', 'old']] as const) {
      if (page.textCount[side] !== 0 || page.textCount[other] === 0) continue;
      const more = page.strokeCount[side] - page.strokeCount[other];
      if (more >= Math.max(least, page.textCount[other])) found[side].push(page[side]!);
    }
  }
  return found;
}

/**
 * Page by page: the pages that are a picture of their text, in each file.
 * Such a page has no text and is mostly covered by pictures (see
 * SuggestParams.picturedShare), against a page with text that is not: every
 * text of that one is listed as added (or removed). A page whose text is drawn
 * as shapes is said so by outlinedPages. None for flowing text, and none of a
 * file that is nothing but pictures: that is said once, of the whole file.
 */
export function picturedPages(report: Pick<Report, 'mode' | 'params' | 'pages' | 'files'>): SidePages {
  const found: SidePages = { old: [], new: [] };
  if (report.mode !== 'fixed') return found;
  const least = report.params.suggest.picturedShare;
  const outlined = outlinedPages(report);
  for (const page of report.pages) {
    const share = page.imageShare;
    if (page.old === null || page.new === null || !share) continue;
    for (const [side, other] of [['old', 'new'], ['new', 'old']] as const) {
      if (report.files[side].imageOnly) continue;
      if (page.textCount[side] !== 0 || page.textCount[other] === 0) continue;
      if (share[side] < least || share[other] >= least) continue;
      if (outlined[side].includes(page[side]!)) continue;
      found[side].push(page[side]!);
    }
  }
  return found;
}

/**
 * Page by page: the pages, by their number in the new file, whose lines are
 * drawn with other widths or other dashes all over (see PageReport.pens), and
 * which of the two. It is told once, for a note: it says how the sheet was put
 * out, and nothing of any line of it. Null where there is none.
 */
export function repennedPages(
  report: Pick<Report, 'mode' | 'pages'>,
): { pages: SidePages; widths: boolean; dashes: boolean } | null {
  if (report.mode !== 'fixed') return null;
  const found = report.pages.filter(({ pens }) => pens?.widths || pens?.dashes);
  if (found.length === 0) return null;
  return {
    pages: { old: [], new: found.flatMap((page) => page.new ?? []) },
    widths: found.some(({ pens }) => pens!.widths),
    dashes: found.some(({ pens }) => pens!.dashes),
  };
}

/**
 * Page by page: the pages, by their number in the new file, where lines stop
 * for a text in one version only (see PageReport.throughText), and at how many
 * places in all. For a note as well: it shows on the sheets and is not listed.
 */
export function throughTextPages(report: Pick<Report, 'mode' | 'pages'>): { pages: SidePages; places: number } | null {
  if (report.mode !== 'fixed') return null;
  const found = report.pages.filter(({ throughText }) => (throughText ?? 0) > 0);
  if (found.length === 0) return null;
  return {
    pages: { old: [], new: found.flatMap((page) => page.new ?? []) },
    places: found.reduce((sum, { throughText }) => sum + throughText!, 0),
  };
}

/** Page by page: the pages of each file an item is on (0-based, in order), its own and those it repeats on. */
export function sidePagesOf(
  item: Pick<ChangeItem, 'page' | 'repeats'>,
  pages: readonly Pick<PageReport, 'old' | 'new'>[],
): SidePages {
  const side = (which: 'old' | 'new') =>
    pagesOf(item)
      .map((index) => pages[index]?.[which])
      .filter((at): at is number => at != null)
      .sort((a, b) => a - b);
  return { old: side('old'), new: side('new') };
}

/**
 * Pages (0-based, in order) as runs of pages that follow one another, for a
 * note to name them: [first, last] of each. Where there are more than `most`
 * runs, the first `most` - 1 of them, and how many pages are left unnamed.
 */
export function pageRuns(pages: readonly number[], most: number): { runs: [number, number][]; more: number } {
  const runs: [number, number][] = [];
  for (const page of pages) {
    const last = runs.at(-1);
    if (last && last[1] === page - 1) last[1] = page;
    else runs.push([page, page]);
  }
  if (runs.length <= most) return { runs, more: 0 };
  const named = runs.slice(0, most - 1);
  return { runs: named, more: pages.length - named.reduce((sum, [first, last]) => sum + last - first + 1, 0) };
}

/**
 * The dates that say the old file is the newer of the two, for a note that
 * the files may have been dropped the wrong way round; null where nothing
 * says so. The old file has to say it was made or last changed more than
 * `after` milliseconds later than the new one, and neither of its dates may
 * say it is older: an old file saved again keeps the date it was made.
 * Two files exported in one go are seconds apart, in either order, and say
 * nothing. The date of the last change is the one given where both say so.
 */
export function swappedDates(
  files: { old: FileDates; new: FileDates },
  after: number,
): { old: string; new: string } | null {
  let said: { old: string; new: string } | null = null;
  for (const key of ['modified', 'created'] as const) {
    const old = files.old[key];
    const now = files.new[key];
    if (old === null || now === null) continue;
    const later = Date.parse(old) - Date.parse(now);
    if (Number.isNaN(later)) continue;
    if (later < -after) return null;
    if (later > after) said ??= { old, new: now };
  }
  return said;
}

export function summarize(items: readonly ChangeItem[], mode: CompareMode = 'fixed'): Summary {
  // In flowing text a move is a change like any other: there is no "only moved".
  if (mode === 'flow') return { changes: items.length, unexplained: 0, moved: 0 };
  let moved = 0;
  let unexplained = 0;
  for (const item of items) {
    if (item.kind === 'moved') moved++;
    else if (item.kind === 'unexplained') unexplained++;
  }
  return { changes: items.length - moved - unexplained, unexplained, moved };
}
