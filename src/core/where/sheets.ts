import { center, containsPoint, intersectionArea, unionRect, type Rect, type Size } from '../geometry';
import { Grid } from '../planar';
import type { SheetName } from '../report';
import { frameOf, titleBlockOf } from './block';
import { grown, isLevel, linesAround, mended, middleOf, withDrawnIn, type Drawing, type Line, type Word } from './drawing';
import { pageNumbersOf } from './place';
import { familyOf, isBlockWord, isOnlyAsked, labelKind, labelled, STRENGTH, type LabelKind } from './sheetLabels';
import { isScale } from './titles';

// What a sheet is called on its own paper: its number and its title, as its
// title block has them; or, on a page of a book of drawings that has no title
// block, the number of the page as it is printed, which is seldom that of the
// page in the file. 「3 lines changed on page 14」 is not how people speak of
// a set of drawings: they say S2.1, the roof framing plan.
//
// Nothing marks these two texts in a file. Two things tell them all the same:
// - What a title block has on one sheet and not on the next. The office, the
//   building, the words beside each cell stand on every sheet of a set; the
//   number and the title are what each sheet has of its own, in whatever
//   language and however the block is laid out.
// - The word beside it: 図面番号, 图名, SHEET TITLE. One sheet alone has only
//   this to go by, and some of these words say less than they seem to.
// What neither tells surely is left out: a sheet called by the wrong number
// sends its reader to another sheet.

export type { SheetName };

/** A straight line along the sheet (`level`) or down it: where it is, and from where to where it goes. */
export interface Rule {
  level: boolean;
  at: number;
  from: number;
  to: number;
}

/** What is kept of a sheet until every sheet of its file has been read: what is by its edges. */
export interface SheetLook {
  size: Size;
  /** Its title block, as far as its own words tell where that is. */
  block: Rect | null;
  /** It has a frame round it: no page of a book. */
  framed: boolean;
  words: Word[];
  rules: Rule[];
  /** What is a number of the page by where and how it stands (see pageNumbersOf), the page being none of a set of sheets. */
  pageNumbers: Rect[];
}

/** A title block is within so much of the sheet from its foot and from its right edge; a header or a number of the page, from its top and its left. */
const BY_FOOT = 0.38;
const BY_RIGHT = 0.28;
const BY_TOP = 0.12;
const BY_LEFT = 0.08;
/** So many of the words there are kept, those in the title block and nearest to the edges first… */
const WORDS = 1500;
/** …and so many of the lines, the longest first; none shorter than this (points). */
const RULES = 2500;
const SHORTEST_RULE = 6;

/** A page that pictures cover so much of is a picture: a scan, and any text under it what a machine read off it. */
export const A_PICTURE = 0.5;

/** Text that is not painted is what the letters of a sheet say where it is this share of all its text. */
const MOSTLY_UNSEEN = 0.8;

/** The strokes of a text that is drawn lie within its box, grown by this share of its size. */
const OFF_ITS_STROKES = 0.5;

/** A text printed again over itself, a little way off, to make it bold: the same one, no further off than this share of its size. */
const OVER_ITSELF = 0.3;

/** The words of a sheet, each once: some files draw a bold word three or seven times. */
function printedOnce(words: readonly Word[]): Word[] {
  const seen = new Map<string, Word[]>();
  return words.filter((word) => {
    const same = seen.get(word.text) ?? [];
    const at = center(word.bbox);
    const reach = OVER_ITSELF * word.size;
    const isAgain = same.some((other) => {
      const there = center(other.bbox);
      return Math.abs(there.x - at.x) < reach && Math.abs(there.y - at.y) < reach && Math.abs(other.size - word.size) < 0.1 * word.size && other.angle === word.angle;
    });
    if (!isAgain) seen.set(word.text, [...same, word]);
    return !isAgain;
  });
}

/**
 * Reads of a sheet what tells its number and its title once the other sheets
 * of its file are known (see sheetNames). `unseen`: text of the page that is
 * not painted. Where nearly all that is written on a sheet is of that kind,
 * its letters are drawn as shapes and this is what they say (MicroStation
 * puts it under its plots): read here like the notes AutoCAD leaves, and like
 * them compared nowhere. Beside painted text it is something else, the names
 * of the parts of a circuit for one, and is left alone.
 */
export function lookAtSheet(sheet: Drawing, unseen: readonly Word[] = []): SheetLook {
  const under = unseen.length >= MOSTLY_UNSEEN * (unseen.length + sheet.words.length) ? unseen : [];
  const words = mended(withDrawnIn(printedOnce([...sheet.words, ...under.map((word): Word => ({ ...word, noted: true }))])));
  const { size } = sheet;
  const drawing = { ...sheet, words };
  const block = titleBlockOf(drawing, isBlockWord);
  const isNear = ({ x, y }: { x: number; y: number }) =>
    (block !== null && containsPoint(block, { x, y }, 4)) ||
    y > (1 - BY_FOOT) * size.height ||
    x > (1 - BY_RIGHT) * size.width ||
    y < BY_TOP * size.height ||
    x < BY_LEFT * size.width;
  const toEdge = ({ x, y }: { x: number; y: number }) => Math.min(size.width - x, size.height - y, x, y);
  const inBlock = (at: { x: number; y: number }) => (block !== null && containsPoint(block, at, 4) ? 0 : 1);
  const byEdge = <T,>(some: T[], at: (one: T) => { x: number; y: number }, most: number) =>
    some.length <= most ? some : [...some].sort((a, b) => inBlock(at(a)) - inBlock(at(b)) || toEdge(at(a)) - toEdge(at(b))).slice(0, most);
  // Text that is drawn as lines: its strokes are no rules of a table. What the file says of where it stands is a little off the strokes.
  const drawn = new Grid<Rect>(48);
  for (const { noted, bbox, size: letter } of words) if (noted) drawn.insert(bbox, grown(bbox, 1 + OFF_ITS_STROKES * letter));
  const isOfLetter = (x0: number, y0: number, x1: number, y1: number) =>
    drawn.query({ x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) }).some((box) => containsPoint(box, { x: x0, y: y0 }) && containsPoint(box, { x: x1, y: y1 }));
  const rules: Rule[] = [];
  for (const { pts } of sheet.lines) {
    if (pts.length !== 4) continue;
    const [x0, y0, x1, y1] = pts as unknown as [number, number, number, number];
    const level = Math.abs(y1 - y0) < 0.5;
    if (!level && Math.abs(x1 - x0) >= 0.5) continue;
    const [from, to] = level ? [Math.min(x0, x1), Math.max(x0, x1)] : [Math.min(y0, y1), Math.max(y0, y1)];
    if (to - from < SHORTEST_RULE || !isNear({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }) || isOfLetter(x0, y0, x1, y1)) continue;
    rules.push({ level, at: level ? y0 : x0, from, to });
  }
  const kept = rules.length <= RULES ? rules : [...rules].sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, RULES);
  const framed = frameOf(drawing) !== null;
  return {
    size,
    block,
    framed,
    words: byEdge(
      words.filter(({ bbox }) => isNear(center(bbox))),
      ({ bbox }) => center(bbox),
      WORDS,
    ),
    rules: kept,
    pageNumbers: block || framed ? [] : pageNumbersOf(drawing, linesAround(drawing.lines)),
  };
}

/** The lines of a sheet as rules: for sheets made up in a test. */
export const rulesOf = (lines: readonly Line[]): Rule[] =>
  lines.flatMap(({ pts }) => {
    if (pts.length !== 4) return [];
    const [x0, y0, x1, y1] = pts as unknown as [number, number, number, number];
    const level = Math.abs(y1 - y0) < 0.5;
    if (!level && Math.abs(x1 - x0) >= 0.5) return [];
    return [level ? { level, at: y0, from: Math.min(x0, x1), to: Math.max(x0, x1) } : { level, at: x0, from: Math.min(y0, y1), to: Math.max(y0, y1) }];
  });

// ── what a text can be ───────────────────────────────────────────────────────

const DATE = new RegExp(
  [
    String.raw`^(?:昭和|平成|令和|[SHR])?\s?\d{1,4}\s?[-./年]\s?\d{1,2}\s?[-./月]\s?\d{1,4}\s?日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$`,
    String.raw`^(?:\d{1,2}[-/., ]+)?(?:JAN|FEB|MAR|APR|MA[YI]|JUN|JUL|AUG|SEP|O[CK]T|NOV|DE[CZ])[A-Z.]*[-/., ]+\d{1,4}(?:[-/., ]+\d{2,4})?$`,
    String.raw`^(?:昭和|平成|令和)\s?(?:元|\d{1,2})\s?年`,
    String.raw`^\d{1,2}:\d{2}(?::\d{2})?$`,
  ].join('|'),
  'iu',
);
/** The third of fourteen: 3/14, „SHEET 3 OF 14", 「3枚中の1」. It says which sheet, but no one calls a sheet by it where it has a number. */
const COUNT = /^(?:(?:SHEET|SHT\.?|PAGE|BLATT|FEUILLE|HOJA|FOGLIO|第)\s*)?\d{1,4}\s*(?:\/|OF|VON|DE|DI|SUR|VAN|AV|Z|枚中の?|[张張页頁枚]?\s*[,，]?\s*共)\s*\d{1,4}\s*[张張页頁枚]?$/iu;
/** A piece of such a count that is a text of its own: 「2」, 「of」, 「3」. */
const PART_OF_COUNT = /^(?:\d{1,4}|OF|VON|DE|DI|SUR|VAN|AV|Z)$/iu;
/** What stands in brackets after a title, or under it: 「(1.2X1.2, H=3.0m)」. */
const IN_BRACKETS = /^[(（\[].{1,60}[)）\]]$/u;
/** The file a sheet was plotted from. */
const FILE =
  /[\\]|\.(?:dwg|dwt|dwf|dgn|dxf|rvt|rfa|pdf|jww|jwc|vwx|pln|ctb|plt|sfc|p21|mcd|skp|ifc|3dm|slddrw|sldprt|sldasm|idw|ipt|iam|catdrawing|catpart|sch|schdoc|pcbdoc|brd|dsn|kicad_(?:sch|pcb|pro))\b|^[A-Z]:\//iu;

/** A scale, alone or after the size of the paper it holds on: 1:100, 「A1:1/100」. */
const isRatio = (text: string) => isScale(text) || /\d\s*[:：]\s*\d/u.test(text);

/** How long the number of a sheet is at most, and its title. */
const LONGEST_NUMBER = 28;
const LONGEST_TITLE = 140;

const WRITTEN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
/** It ends as the title of a sheet does: 「1階平面図」, 「仕上表 (2)」, 「2층 평면도」. */
const NAMES_A_SHEET = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hangul}]{2,}[図图圖表書书도]\s*(?:[(（]?\d{1,2}[)）]?)?$/u;

/** A text that may be the number of a sheet: short, with a figure in it, and none of what else is short and has figures. */
export function isNumberLike(text: string): boolean {
  if (text.length > LONGEST_NUMBER || !/\d/u.test(text) || text.split(/\s+/u).length > 3) return false;
  // 「空調設備3階平面図」, 「特記仕様書(1)」: words with a figure among them. 「建施-01」 is a number.
  const [words, figures] = [text.match(WRITTEN)?.length ?? 0, text.match(/[A-Za-z\d]/gu)?.length ?? 0];
  if ((words >= 4 && words > 2 * figures) || NAMES_A_SHEET.test(text)) return false;
  // „Elektrische Einspeisung 1", „FLOOR PLAN 2": a word written out, or two words.
  if (/\p{Ll}{4,}/u.test(text) || /(?<![\p{L}\d])\p{L}{4,}(?![\p{L}\d]).*(?<![\p{L}\d])\p{L}{4,}(?![\p{L}\d])/u.test(text)) return false;
  return !DATE.test(text) && !isRatio(text) && !COUNT.test(text) && !FILE.test(text) && !/[¥$€£%=]|\d\s*(?:mm|cm|kg|m2|㎡)$/iu.test(text);
}

/** A text in words, as a title is: no number, date or scale. */
export function isWording(text: string): boolean {
  if (text.length < 2 || text.length > LONGEST_TITLE) return false;
  if (DATE.test(text) || isScale(text) || COUNT.test(text) || FILE.test(text) || /@|www\.|https?:|©|\bTEL\b|\bFAX\b|電話/iu.test(text)) return false;
  // „&EFS", „=A1+S1": what a part of a plant is called by (IEC 81346), not what a sheet is.
  if (/^[&=+]\s?[\p{L}\d]+(?:\s?[&=+.-]\s?[\p{L}\d]+)*$/u.test(text)) return false;
  return /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]{2}|\p{L}{3}/u.test(text);
}

/** A word that says what kind of sheet it is, in the languages drawings are mostly written in: a title has one, the name of a building seldom. */
const KIND_OF_SHEET = new RegExp(
  [
    '図|图|圖|表|書$|书$|目録|目录|リスト|一覧|仕様|詳細|说明|說明|計算|计算|도$|평면|입면|단면|상세|배치',
    String.raw`\b(?:PLANS?|ELEVATIONS?|SECTIONS?|DETAILS?|SCHEDULES?|NOTES|DIAGRAMS?|LAYOUT|INDEX|COVER|LEGEND|ASSEMBLY|ASSY|SCHEMATIC|PROFILES?|VIEWS?|ABBREVIATIONS)\b`,
    String.raw`\b(?:Grundriss|Schnitte?|Ansicht(?:en)?|Lageplan|Details?|[ÜU]bersicht|Coupes?|Fa[çc]ades?|[ÉE]l[ée]vations?|D[ée]tails?|Vues?|Sch[ée]ma|Planta|Alzados?|Secci[óo]n(?:es)?)\b`,
    String.raw`\b(?:Detalles?|Planos?|Esquema|Piante?|Prospett[oi]|Sezion[ei]|Dettagli[o]?|Planimetria|Cortes?|Al[çc]ados?|Pormenor(?:es)?|Plattegrond|Doorsnede|Gevels?|Aanzicht)\b`,
    String.raw`\b(?:Sektion|Fasad(?:er)?|Detalj(?:er)?|Rzut|Przekr[óo]j|Elewacj[ae])\b|План|Разрез|Фасад|Схема|Узел|Узлы`,
  ].join('|'),
  'iu',
);

/** Without spaces and marks, in small letters: to see whether the name of a file has a text in it. */
const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_.,/()[\]　・]+/gu, '');

// ── a sheet in pieces ────────────────────────────────────────────────────────

/** How a text lies: along the sheet, read from below (-90°) or from above (90°). Others are left out. */
type Turn = 0 | 1 | 2;
const turnOf = (angle: number): Turn | null => (Math.abs(angle) < 2 ? 0 : Math.abs(angle + 90) < 2 ? 1 : Math.abs(angle - 90) < 2 ? 2 : null);

/** A box as its text is read: from where to where along its line, and across the lines, growing with them. */
interface Laid {
  from: number;
  to: number;
  top: number;
  foot: number;
}
const laid = ({ x, y, width, height }: Rect, turn: Turn): Laid =>
  turn === 0
    ? { from: x, to: x + width, top: y, foot: y + height }
    : turn === 1
      ? { from: -(y + height), to: -y, top: x, foot: x + width }
      : { from: y, to: y + height, top: -(x + width), foot: -x };

/** A text of the block, or a part of one: a word that says what is filled in (`kind`), or what is filled in. */
interface Piece {
  text: string;
  box: Rect;
  size: number;
  turn: Turn;
  kind: LabelKind | null;
  /** The cell it is in: from rule to rule. */
  cell: Rect;
  /** It stands on most sheets of the set as it stands here… */
  stands: boolean;
  /** …on all of them, or as good as: the office, the building. */
  always: boolean;
}

/** A word that says what is filled in beside it or under it. */
interface Head extends Piece {
  kind: LabelKind;
  /** Nothing else is in its cell: it names what is in the cell beside it. */
  alone: boolean;
}

/** What is filled in in one place: the lines of one text. */
interface Entry {
  text: string;
  box: Rect;
  size: number;
  turn: Turn;
  cell: Rect;
  lines: number;
  pieces: Piece[];
  /** The word that says what it is, if there is one… */
  head: LabelKind | null;
  /** …and whether that word stands on most sheets of the set: the words of a block do, a word in a note of one sheet does not. */
  headStands: boolean;
}

const areaOf = ({ width, height }: Rect) => width * height;
/** How much of the smaller of two boxes is in the other. */
const shared = (a: Rect, b: Rect) => intersectionArea(a, b) / Math.max(1e-6, Math.min(areaOf(a), areaOf(b)));

/**
 * The cell round a text: from the nearest rule on each side that goes past all
 * of it, or the edges of `within`. A stroke of a letter, or the tick of a
 * dimension, goes past no text.
 */
function cellAt(box: Rect, rules: readonly Rule[], within: Rect): Rect {
  let [left, right, top, foot] = [within.x, within.x + within.width, within.y, within.y + within.height];
  const { x, y } = center(box);
  // A rule drawn from margin to margin of its cell begins a little inside a text that begins at the margin: by so much of a letter.
  const slack = Math.max(1.5, 0.25 * Math.min(box.width, box.height));
  for (const { level, at, from, to } of rules) {
    const [low, high] = level ? [box.x, box.x + box.width] : [box.y, box.y + box.height];
    if (from > low + slack || to < high - slack) continue;
    if (level) {
      if (at <= y && at > top) top = at;
      else if (at > y && at < foot) foot = at;
    } else if (at <= x && at > left) left = at;
    else if (at > x && at < right) right = at;
  }
  return { x: left, y: top, width: right - left, height: foot - top };
}

const sameCell = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2 && Math.abs(a.width - b.width) < 3 && Math.abs(a.height - b.height) < 3;

/** A word that says what is filled in is no larger than this, next to the others of its block: 「PLAN」 in large letters is the last line of a title. */
const LARGE_FOR_HEAD = 1.4;

/** How a text stands in its set (see Piece). */
interface Standing {
  stands: boolean;
  always: boolean;
}

const LETTER_ALONE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー]$/u;
/** Letters of one word stand so many letters apart at most; those of a word of a title block, set to fill a wide cell, so many. */
const APART = 3;
const WIDE_APART = 9;

/**
 * The words whose letters stand apart on a line, each a text of its own:
 * 「縮　尺」, 「도　면　명」. Far apart they are one word only where they spell
 * a word of a title block.
 */
function setApart(words: readonly Word[]): { word: Word; letters: Word[] }[] {
  const letters = words.filter((word) => isLevel(word) && LETTER_ALONE.test(word.text)).sort((a, b) => a.bbox.x - b.bbox.x);
  // Not those set one under the other, column by column.
  const isStacked = ({ bbox: { x, y }, size }: Word) =>
    letters.some(({ bbox: other, size: its }) => Math.abs(its - size) < 0.05 * size && Math.abs(other.x - x) < 0.15 * size && Math.abs(Math.abs(other.y - y) - 1.15 * size) < 0.25 * size);
  const single = letters.filter((word) => !isStacked(word));
  const used = new Set<Word>();
  const one = (some: Word[]) => ({ word: { ...some[0]!, text: some.map(({ text }) => text).join(''), bbox: some.map(({ bbox }) => bbox).reduce(unionRect) }, letters: some });
  const out: { word: Word; letters: Word[] }[] = [];
  for (const first of single) {
    if (used.has(first)) continue;
    const run = [first];
    for (const next of single) {
      const last = run.at(-1)!;
      const gap = next.bbox.x - last.bbox.x - last.bbox.width;
      if (used.has(next) || gap <= 0 || gap > WIDE_APART * first.size) continue;
      if (Math.abs(next.bbox.y - first.bbox.y) > 0.3 * first.size || Math.abs(next.size - first.size) > 0.1 * first.size) continue;
      run.push(next);
    }
    const gapAfter = (n: number) => run[n + 1]!.bbox.x - run[n]!.bbox.x - run[n]!.bbox.width;
    const isClose = run.every((_, n) => n === run.length - 1 || gapAfter(n) <= APART * first.size);
    const parts: Word[][] = [];
    if (run.length > 1 && (isClose || labelKind(run.map(({ text }) => text).join('')) !== null)) parts.push(run);
    else {
      // No word of a block: only the letters close together are one word.
      let part = [run[0]!];
      for (let n = 1; n < run.length; n++) {
        if (gapAfter(n - 1) <= APART * first.size) part.push(run[n]!);
        else {
          parts.push(part);
          part = [run[n]!];
        }
      }
      parts.push(part);
    }
    for (const part of parts) {
      if (part.length < 2) continue;
      out.push(one(part));
      for (const letter of part) used.add(letter);
    }
  }
  return out;
}

/**
 * The texts of a block as pieces. A word and what is filled in after it in one
 * text (「図面番号 A-01」) are two; a word that comes as two texts (DWG + NO.,
 * SHEET + TITLE) is one.
 */
function piecesOf(words: readonly Word[], rules: readonly Rule[], zone: Rect, standing: (word: Word) => Standing): Piece[] {
  // Letters set apart to fill a cell are one word.
  const wide = setApart(words);
  const inWide = new Set(wide.flatMap(({ letters }) => letters));
  const both = (some: readonly Standing[]): Standing => ({ stands: some.every(({ stands }) => stands), always: some.every(({ always }) => always) });
  const texts = [
    ...words.filter((one) => !inWide.has(one)).map((word) => ({ word, ...standing(word) })),
    ...wide.map(({ word, letters }) => ({ word, ...both(letters.map(standing)) })),
  ].flatMap(({ word, stands, always }) => {
    const turn = turnOf(word.angle);
    return turn === null || word.text.trim() === '' ? [] : [{ word, turn, at: laid(word.bbox, turn), stands, always }];
  });
  // The words of one head that are texts of their own: up to three on one line.
  const byLine = [...texts].sort((a, b) => a.turn - b.turn || a.at.top - b.at.top);
  const next = (n: number) => {
    const one = byLine[n]!;
    let best: number | null = null;
    for (const step of [-1, 1]) {
      for (let k = n + step; k >= 0 && k < byLine.length; k += step) {
        const other = byLine[k]!;
        if (other.turn !== one.turn || Math.abs(other.at.top - one.at.top) > 0.4 * one.word.size) break;
        const gap = other.at.from - one.at.to;
        if (Math.abs(other.word.size - one.word.size) > ONE_SIZE * one.word.size || gap < -0.3 * one.word.size || gap > 1.5 * one.word.size) continue;
        if (best === null || gap < byLine[best]!.at.from - one.at.to) best = k;
      }
    }
    return best;
  };
  const used = new Set<number>();
  const joined: typeof texts = [];
  for (let n = 0; n < byLine.length; n++) {
    if (used.has(n) || byLine[n]!.word.text.length > 14) continue;
    const run = [n];
    for (let k = next(n); k !== null && run.length < 3 && !used.has(k) && !run.includes(k) && byLine[k]!.word.text.length <= 14; k = next(k)) run.push(k);
    for (let length = run.length; length >= 2; length--) {
      const parts = run.slice(0, length).map((k) => byLine[k]!);
      const text = parts.map(({ word }) => word.text).join(' ');
      // By a name it has, not by a colon at its end: 「図面名称」 and 「軽量鉄骨壁下地 ：」 after it are a word and the first part of a title.
      const whole = labelKind(text, false);
      // SHEET, and TITLE after it, is one head; DATE and BY are two.
      if (whole === null || (length === 2 && whole === 'other' && parts.every(({ word }) => labelKind(word.text) === 'other'))) continue;
      const bbox = parts.map(({ word }) => word.bbox).reduce(unionRect);
      const [first] = parts;
      joined.push({ word: { ...first!.word, text, bbox }, turn: first!.turn, at: laid(bbox, first!.turn), ...both(parts) });
      for (const k of run.slice(0, length)) used.add(k);
      break;
    }
  }
  const pieces: Piece[] = [];
  for (const { word, turn, stands, always } of [...byLine.filter((_, n) => !used.has(n)), ...joined]) {
    const piece = (text: string, box: Rect, kind: LabelKind | null): Piece => ({ text, box, size: word.size, turn, kind, cell: cellAt(box, rules, zone), stands, always });
    const kind = labelKind(word.text);
    const two = kind ? null : labelled(word.text);
    if (!two) {
      pieces.push(piece(word.text, word.bbox, kind));
      continue;
    }
    // About where the one ends and the other begins.
    const share = 1 - two.value.length / word.text.length;
    const { x, y, width, height } = word.bbox;
    const [first, rest]: [Rect, Rect] =
      turn === 0
        ? [
            { x, y, width: share * width, height },
            { x: x + share * width, y, width: (1 - share) * width, height },
          ]
        : turn === 1
          ? [
              { x, y: y + (1 - share) * height, width, height: share * height },
              { x, y, width, height: (1 - share) * height },
            ]
          : [
              { x, y, width, height: share * height },
              { x, y: y + share * height, width, height: (1 - share) * height },
            ];
    pieces.push(piece(word.text.slice(0, word.text.length - two.value.length).trim(), first, two.kind), piece(two.value, rest, null));
  }
  // A word that says less than it seems to, in larger letters than the heads of its block: something filled in.
  const usual = middleOf(pieces.filter(({ kind }) => kind !== null).map(({ size }) => size));
  for (const piece of pieces) {
    if ((piece.kind === 'weakNumber' || piece.kind === 'weakTitle') && usual > 0 && piece.size > LARGE_FOR_HEAD * usual) piece.kind = null;
  }
  return pieces;
}

/** Two texts are of one size but for so much of it… */
const ONE_SIZE = 0.2;
/** …on one line no further apart than so many letters, the next line no further down than so many. */
const ON_LINE = 1.6;
const NEXT_LINE = 2.3;

/** What is filled in, text by text: lines of one size, one under the other in one cell, are one. */
function entriesOf(pieces: readonly Piece[], heads: readonly Head[], zone: Rect): Entry[] {
  const group = pieces.map((_, n) => n);
  const find = (n: number): number => (group[n] === n ? n : (group[n] = find(group[n]!)));
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const [a, b] = [pieces[i]!, pieces[j]!];
      if (a.turn !== b.turn || !sameCell(a.cell, b.cell)) continue;
      const size = Math.max(a.size, b.size);
      if (Math.abs(a.size - b.size) > ONE_SIZE * size) continue;
      const [p, q] = [laid(a.box, a.turn), laid(b.box, b.turn)];
      const [gap, step] = [Math.max(p.from - q.to, q.from - p.to), Math.abs(p.top - q.top)];
      const over = Math.min(p.to, q.to) - Math.max(p.from, q.from);
      const lined = Math.min(Math.abs(p.from - q.from), Math.abs(p.to - q.to), Math.abs(p.from + p.to - q.from - q.to) / 2) < 1.5 * size;
      const isOneLine = step < 0.4 * size && gap < ON_LINE * size;
      const isNextLine = step >= 0.6 * size && step < NEXT_LINE * size && (over > 0 || lined);
      if (isOneLine || isNextLine) group[find(i)] = find(j);
    }
  }
  const sets = new Map<number, Piece[]>();
  for (const [n, piece] of pieces.entries()) sets.set(find(n), [...(sets.get(find(n)) ?? []), piece]);
  return [...sets.values()].map((some) => {
    const { turn } = some[0]!;
    const size = middleOf(some.map((one) => one.size));
    const sorted = [...some].sort((a, b) => {
      const [p, q] = [laid(a.box, turn), laid(b.box, turn)];
      return Math.abs(p.top - q.top) < 0.4 * size ? p.from - q.from : p.top - q.top;
    });
    const box = some.map((one) => one.box).reduce(unionRect);
    const head = headOf(box, some[0]!.cell, turn, heads, pieces, zone, size);
    return { ...readAs(sorted, turn, size), box, size, turn, cell: some[0]!.cell, pieces: sorted, head: head?.kind ?? null, headStands: head?.stands ?? false };
  });
}

/** Pieces in the order they are read, as one text, and how many lines they are. */
function readAs(sorted: readonly Piece[], turn: Turn, size: number): { text: string; lines: number } {
  let [text, lines] = ['', 1];
  for (const [n, piece] of sorted.entries()) {
    if (n === 0) {
      text = piece.text;
      continue;
    }
    const [before, now] = [laid(sorted[n - 1]!.box, turn), laid(piece.box, turn)];
    const isNewLine = Math.abs(before.top - now.top) >= 0.4 * size;
    if (isNewLine) lines++;
    text += (isNewLine || now.from - before.to > 0.25 * size ? ' ' : '') + piece.text;
  }
  return { text: text.replace(/\s+/gu, ' ').trim(), lines };
}

/**
 * An entry of a set without the lines it begins with that stand on every
 * sheet: the building, written over the title of the sheet in the same cell
 * and the same letters. What stands after the title (「… DETAILS」) is of it.
 */
function ownLines(entry: Entry): string {
  const lineOf = (piece: Piece) => laid(piece.box, entry.turn).top;
  const starts = entry.pieces.findIndex((piece) => !entry.pieces.filter((other) => Math.abs(lineOf(other) - lineOf(piece)) < 0.4 * entry.size).every(({ always }) => always));
  return starts <= 0 ? entry.text : readAs(entry.pieces.slice(starts), entry.turn, entry.size).text;
}

/** What a word says is filled in beside it, and whether that word stands on most sheets of the set. */
interface Said {
  kind: LabelKind;
  stands: boolean;
}

/**
 * The word that says what is filled in at a place: the one in its cell, of
 * several the last one before it; else the one that fills the cell before it,
 * or the cell over it; and where the block is not ruled into cells, the one
 * right over it or before it on its line.
 */
function headOf(box: Rect, cell: Rect, turn: Turn, heads: readonly Head[], filled: readonly Piece[], zone: Rect, size: number): Said | null {
  const isRuled = areaOf(cell) < 0.5 * areaOf(zone);
  if (!isRuled) return nearestHead(box, turn, heads, zone);
  const inCell = (one: Rect) => heads.filter((head) => containsPoint(one, center(head.box)));
  /** What the words of one cell say, where they say one thing: 「图号」 over „DRAWING NO." is one head in two languages. */
  const saidIn = (some: readonly Head[]): Said | null => {
    const [first] = [...some].sort((a, b) => STRENGTH[b.kind] - STRENGTH[a.kind]);
    return first && some.every(({ kind }) => familyOf(kind) === familyOf(first.kind)) ? { kind: first.kind, stands: some.every(({ stands }) => stands) } : null;
  };
  // A word far under a text in a high cell is the head of something else there: of a list, under a note.
  const b = laid(box, turn);
  const own = inCell(cell).filter((head) => laid(head.box, turn).top - b.foot < FAR_UNDER * size);
  if (own.length > 0) {
    const all = saidIn(own);
    if (all) return all;
    // 「図面名称」 in one corner of a cell and 「縮尺」 further along it: each is over what comes after it.
    const letter = b.foot - b.top;
    const before = own
      .map((head) => ({ head, at: laid(head.box, turn) }))
      .filter(({ at }) => at.from < b.from + 0.5 * letter && at.top < b.top + 0.5 * letter)
      .sort((p, q) => q.at.from - p.at.from || q.at.top - p.at.top);
    const [nearest] = before;
    return nearest ? { kind: nearest.head.kind, stands: nearest.head.stands } : null;
  }
  // The cell before it as it is read, then the one over it: a word alone in its cell names what is beside it.
  const at = center(box);
  const [before, over, under] =
    turn === 0
      ? [
          { x: cell.x - 3, y: at.y },
          { x: at.x, y: cell.y - 3 },
          { x: at.x, y: cell.y + cell.height + 3 },
        ]
      : turn === 1
        ? [
            { x: at.x, y: cell.y + cell.height + 3 },
            { x: cell.x - 3, y: at.y },
            { x: cell.x + cell.width + 3, y: at.y },
          ]
        : [
            { x: at.x, y: cell.y - 3 },
            { x: cell.x + cell.width + 3, y: at.y },
            { x: cell.x - 3, y: at.y },
          ];
  for (const beside of [before, over]) {
    if (!containsPoint(zone, beside)) continue;
    const named = heads.find((head) => containsPoint(head.cell, beside));
    const said = named?.alone ? saidIn(inCell(named.cell)) : null;
    if (!named || !said) continue;
    // The head of a column of a list has one row after the other under it: cells as wide, letters of one size.
    const isRow = (piece: Piece) => Math.abs(piece.cell.width - cell.width) < 0.2 * cell.width && Math.abs(piece.size - size) < 0.3 * size;
    const isColumn =
      beside === over && filled.some((piece) => piece.kind === null && containsPoint(piece.cell, under) && !sameCell(piece.cell, cell) && inCell(piece.cell).length === 0 && (turn !== 0 || isRow(piece)));
    if (!isColumn) return said;
  }
  return null;
}

/** A word under a text names it no further down than so many letters: the caption under a line that is filled in. */
const FAR_UNDER = 2;

/** Without rules: the word right over a text, no further up than two letters, or the first before it on its line. */
function nearestHead(box: Rect, turn: Turn, heads: readonly Head[], zone: Rect): Said | null {
  const b = laid(box, turn);
  let best: (Said & { off: number }) | null = null;
  for (const head of heads) {
    if (head.turn !== turn) continue;
    const h = laid(head.box, turn);
    const [up, back] = [b.top - h.foot, b.from - h.to];
    const letter = Math.min(b.foot - b.top, 3 * (h.foot - h.top));
    const isOver = up > -0.5 * letter && up < 2 * letter && h.top < b.top && h.from < b.to && back < 0;
    const beside = Math.min(h.foot, b.foot) - Math.max(h.top, b.top);
    const isBefore = back > -0.3 * (h.foot - h.top) && back < 12 * letter && beside > 0.5 * Math.min(h.foot - h.top, b.foot - b.top);
    if (!isOver && !isBefore) continue;
    const off = isOver ? Math.max(0, up) : Math.max(zone.width, zone.height) + back;
    if (!best || off < best.off) best = { kind: head.kind, stands: head.stands, off };
  }
  return best;
}

// ── the sheets of a file ─────────────────────────────────────────────────────

/** A set of sheets has so many at least: with fewer, nothing is told by what differs from sheet to sheet. */
const SET = 3;
/** What stands on this share of the sheets of a set, in one place, belongs to the set and not to the sheet. */
const ON_MOST = 0.5;
/** …and what stands on this share of them, on every sheet: one or two sheets of a set are laid out otherwise. */
const ON_ALL = 0.9;
/** The same place, from sheet to sheet: no further off than this share of the longer side of the sheet. */
const SAME_PLACE = 0.012;

interface Read {
  look: SheetLook;
  zone: Rect;
  heads: Head[];
  entries: Entry[];
  /** Whether what differs from sheet to sheet is known: the sheet is one of a set. */
  inSet: boolean;
}

/** What is filled in at one place of the block, sheet after sheet. */
interface Field {
  turn: Turn;
  box: Rect;
  /** The cell it is in on the first sheet that has it, if the block is ruled there. */
  cell: Rect | null;
  /** For each sheet of the set that has it, what it has there. */
  on: Map<number, Entry>;
}

/**
 * What each sheet of a file is called (see SheetName); null for one that does
 * not say. `looks`: its pages in their order, null for one that was not read.
 * `file`: the name of the file, which often has the number or the title of a
 * single sheet in it: it only confirms what the sheet itself says.
 */
export function sheetNames(looks: readonly (SheetLook | null)[], file = ''): (SheetName | null)[] {
  const names: (SheetName | null)[] = looks.map(() => null);
  // Sheets of one size are of one set, if they are any.
  const sizes = new Map<string, number[]>();
  for (const [n, look] of looks.entries()) {
    if (!look) continue;
    const key = `${Math.round(look.size.width / 6)}x${Math.round(look.size.height / 6)}`;
    sizes.set(key, [...(sizes.get(key) ?? []), n]);
  }
  for (const pages of sizes.values()) {
    const reads = readSet(
      pages.map((n) => looks[n]!),
    );
    const told = namesOfSet(reads, file, pages.length === looks.length && looks.length === 1);
    for (const [k, n] of pages.entries()) names[n] = told[k] ?? null;
  }
  const numbered = pageNumbers(looks, names);
  return names.map((name, n) => {
    const page = numbered[n];
    const all = { ...name, ...(page && !name?.number && !name?.title ? { page } : {}) };
    return Object.keys(all).length > 0 ? all : null;
  });
}

/** The title block of each sheet of one size in pieces; null for a sheet that has none. */
export function readSet(looks: readonly SheetLook[]): (Read | null)[] {
  const long = Math.max(looks[0]!.size.width, looks[0]!.size.height);
  // Where the block of the set is: that of most of its sheets.
  const blocks = looks.flatMap(({ block }) => (block ? [block] : []));
  const zoneOf = (own: Rect | null): Rect | null => {
    const like = own ? blocks.filter((one) => shared(one, own) > 0.3) : [];
    return like.length > 0 ? like.reduce(unionRect) : null;
  };
  // What a sheet without words of its own for a block has in the place of the block of the others.
  const most = blocks.length >= SET ? zoneOf([...blocks].sort((a, b) => blocks.filter((one) => shared(one, b) > 0.3).length - blocks.filter((one) => shared(one, a) > 0.3).length)[0]!) : null;
  const zones = looks.map(({ block }) => zoneOf(block) ?? most);
  const inZone = (look: SheetLook, zone: Rect) => look.words.filter(({ bbox }) => containsPoint(zone, center(bbox), 3));

  // What stands on most sheets of the set in one place.
  const withZone = looks.flatMap((look, n) => (zones[n] ? [{ look, zone: zones[n]! }] : []));
  const inSet = withZone.length >= SET;
  const places = new Map<string, { sheet: number; x: number; y: number }[]>();
  for (const [sheet, { look, zone }] of withZone.entries()) {
    for (const { text, bbox } of inZone(look, zone)) places.set(text, [...(places.get(text) ?? []), { sheet, ...center(bbox) }]);
  }
  const reach = SAME_PLACE * long;
  const least = Math.max(SET, Math.ceil(ON_MOST * withZone.length));
  const standing = ({ text, bbox }: Word): Standing => {
    if (!inSet) return { stands: false, always: false };
    const at = center(bbox);
    const on = new Set((places.get(text) ?? []).filter(({ x, y }) => Math.abs(x - at.x) < reach && Math.abs(y - at.y) < reach).map(({ sheet }) => sheet));
    return { stands: on.size >= least, always: on.size >= Math.max(SET, ON_ALL * withZone.length) };
  };
  const stands = (word: Word) => standing(word).stands;

  return looks.map((look, n): Read | null => {
    const zone = zones[n];
    if (!zone) return null;
    // A sheet whose own words tell of no block has the one of the set only where it has what stands in it.
    const words = inZone(look, zone);
    if (!look.block && words.filter(stands).length < 3) return null;
    const pieces = piecesOf(words, look.rules, zone, standing);
    const headsOf = (some: readonly Piece[]) => {
      const heads = some.flatMap((piece): Head[] => (piece.kind === null ? [] : [{ ...piece, kind: piece.kind, alone: true }]));
      const filled = some.filter(({ kind }) => kind === null);
      for (const head of heads) head.alone = !filled.some(({ box }) => containsPoint(head.cell, center(box)));
      return { heads, filled };
    };
    // 「軽量鉄骨壁下地 ：」 where a word says the title is filled in, and on few sheets: the first part of a title, no word of the block.
    const named = headsOf(pieces.filter((piece) => piece.kind === null || !isOnlyAsked(piece.text)));
    for (const piece of pieces) {
      if (piece.kind !== 'other' || piece.stands || !isOnlyAsked(piece.text)) continue;
      if (headOf(piece.box, piece.cell, piece.turn, named.heads, named.filled, zone, piece.size)?.kind === 'title') piece.kind = null;
    }
    const { heads, filled } = headsOf(pieces);
    return { look, zone, heads, entries: entriesOf(filled, heads, zone), inSet };
  });
}

/** The fields of a set: what is filled in at one place of the block, and differs from sheet to sheet. */
export function fieldsOf(reads: readonly (Read | null)[]): Field[] {
  const fields: Field[] = [];
  for (const [sheet, read] of reads.entries()) {
    if (!read?.inSet) continue;
    for (const entry of read.entries) {
      if (entry.pieces.every(({ stands }) => stands)) continue;
      // The one in the same cell; else the one it lies on most: a long title and a short one begin or end at one place, or have their middle there.
      const cell = areaOf(entry.cell) < 0.5 * areaOf(read.zone) ? entry.cell : null;
      const [field] = fields
        .filter((one) => one.turn === entry.turn && !one.on.has(sheet))
        .map((one) => ({ one, on: shared(one.box, entry.box) + (cell && one.cell && shared(one.cell, cell) > 0.7 && Math.abs(areaOf(one.cell) / areaOf(cell) - 1) < 0.5 ? 1 : 0) }))
        .filter(({ on }) => on > 0.3)
        .sort((a, b) => b.on - a.on);
      if (field) {
        field.one.on.set(sheet, entry);
        field.one.box = unionRect(field.one.box, entry.box);
      } else fields.push({ turn: entry.turn, box: entry.box, cell, on: new Map([[sheet, entry]]) });
    }
  }
  return fields;
}

const MOSTLY_SO = 0.5;

/** The titles of a set are in words on this share of its sheets at least: one or two are a number, or run on for lines. */
const MOSTLY_WORDS = 0.8;

/** On how many of the sheets a field is filled in, and how many of these say something else than the others, as shares. */
const spread = ({ on }: Field, sheets: number) => ({
  filled: on.size / sheets,
  different: new Set([...on.values()].map(({ text }) => text)).size / on.size,
});

/** What the word beside a field says it is: what it says on most of the sheets, a sheet or two being laid out otherwise. */
const headOfField = ({ on }: Field): LabelKind | null => {
  const count = new Map<LabelKind | null, number>();
  for (const { head } of on.values()) count.set(head, (count.get(head) ?? 0) + 1);
  const [[most, times] = [null, 0]] = [...count].sort((a, b) => b[1] - a[1]);
  return times > MOSTLY_SO * on.size ? most : null;
};

/** The field that is the number of the sheets, and the one that is their title; null where no one field is it surely. */
export function chosenFields(fields: readonly Field[], sheets: number): { number: Field | null; title: Field | null } {
  const sizeOf = ({ on }: Field) => middleOf([...on.values()].map(({ size }) => size));
  const share = (field: Field, is: (entry: Entry) => boolean) => [...field.on.values()].filter(is).length / field.on.size;

  // The number: on nearly every sheet, each time another one. Of several, the one a word says it is, then the one in the largest letters.
  const numbers = fields
    .filter((field) => {
      const { filled, different } = spread(field, sheets);
      const head = headOfField(field);
      return filled >= 0.6 && different >= 0.9 && head !== 'other' && head !== 'title' && share(field, ({ text, lines }) => lines <= 2 && isNumberLike(text)) >= 0.9;
    })
    .map((field) => ({ field, said: headOfField(field) === 'number' ? 2 : headOfField(field) === 'weakNumber' ? 1 : 0, size: sizeOf(field) }))
    .sort((a, b) => b.said - a.said || b.size - a.size);
  const hasLetters = ({ on }: Field) => [...on.values()].some(({ text }) => /\p{L}/u.test(text));
  let number: Field | null = null;
  if (numbers.length > 0) {
    const [first, second] = numbers;
    const isAhead = !second || first!.said > second.said || first!.size > 1.15 * second.size;
    // Of two alike, 「A-101」 is a number and 「3」 the third of the set.
    number = isAhead || (hasLetters(first!.field) && !hasLetters(second!.field)) ? first!.field : !hasLetters(first!.field) && hasLetters(second!.field) ? second!.field : null;
  }

  // The title: in words, on most sheets, mostly another one. Of several, the one a word says it is, then the one that differs most often.
  const titles = fields
    .filter((field) => {
      const { filled, different } = spread(field, sheets);
      const head = headOfField(field);
      return field !== number && filled >= 0.5 && different >= 0.5 && head !== 'other' && head !== 'number' && share(field, ({ text }) => isWording(text) && !isNumberLike(text)) >= MOSTLY_WORDS;
    })
    .map((field) => ({ field, said: headOfField(field) === 'title' ? 2 : headOfField(field) === 'weakTitle' ? 1 : 0, ...spread(field, sheets), size: sizeOf(field) }))
    .sort((a, b) => b.said - a.said || b.different * b.filled - a.different * a.filled || b.size - a.size);
  let title: Field | null = null;
  if (titles.length > 0) {
    const [first, second] = titles;
    const isAhead = !second || first!.said > second.said || first!.different * first!.filled > 1.25 * second.different * second.filled || first!.size > 1.15 * second.size;
    title = isAhead ? first!.field : null;
  }
  return { number, title };
}

/** What stands in a cell that is not filled in. */
const NOT_FILLED_IN = /^(?:n\.?\/?a\.?|tb[da]|x+|-+|\.+|none|無|无|なし)$/iu;

/** A block of a part drawing, or one that names the building elsewhere: its TITLE is that of the sheet. */
const PART_OR_PROJECT =
  /^(?:MATERIAL|FINISH|TOLERANCES?|Werkstoff|材質|投影法|PROJECT(?: NAME| TITLE)?|JOB(?: NAME)?|CLIENT|工事名称?|工事件名|件名|物件名|工程名称|项目名称|Projekt|Bauvorhaben|Projet|Proyecto|Obra|Progetto|Projeto)\s*[:：.]?$/iu;

/** What the sheets of one size are called. `alone`: the file is this one sheet. */
function namesOfSet(reads: readonly (Read | null)[], file: string, alone: boolean): (SheetName | null)[] {
  const first = reads.find((read) => read !== null);
  if (!first) return reads.map(() => null);
  const sheets = reads.filter((read) => read !== null).length;
  const fields = fieldsOf(reads);
  const chosen = chosenFields(fields, sheets);
  const inFile = (text: string) => alone && plain(text).length >= 2 && plain(file.replace(/\.pdf$/iu, '')).includes(plain(text));
  /** Of a title that was told by what differs: all of it on this sheet, with the lines that stand on other sheets too (「… DETAILS」). */
  const whole = (field: Field, read: Read, own: Entry): string => {
    const lines = read.entries.filter((entry) => entry !== own && entry.turn === own.turn && containsPoint(field.box, center(entry.box)) && sameCell(entry.cell, own.cell) && Math.abs(entry.size - own.size) < ONE_SIZE * own.size);
    if (lines.length === 0) return ownLines(own);
    const all = [own, ...lines].sort((a, b) => laid(a.box, a.turn).top - laid(b.box, b.turn).top);
    // Not what stands over it on every sheet: that is the building.
    const from = all.findIndex((entry) => !entry.pieces.every(({ always }) => always));
    return all
      .slice(Math.max(0, from))
      .map((entry) => (entry === own ? ownLines(entry) : entry.text))
      .join(' ');
  };

  return reads.map((read, sheet): SheetName | null => {
    if (!read) return null;
    const said = (kind: LabelKind) => read.entries.filter(({ head }) => head === kind);
    const one = (some: Entry[], is: (text: string) => boolean) => (some.length === 1 && is(some[0]!.text) ? some[0]! : null);
    const differs = (field: Field | null) => field?.on.get(sheet) ?? null;
    /**
     * What a word says it is, and what differs from sheet to sheet. Where they
     * are two, the word is believed if it is one of the block, which stands
     * on most sheets, and what is beside it does not: 「Drawing Title
     * amended」 in the list of revisions of one sheet names no title.
     */
    const settle = (byWord: Entry | null, byField: Entry | null): Entry | null => {
      if (!byWord || !byField || byWord === byField) return byWord ?? byField;
      return byWord.headStands && !byWord.pieces.every(({ stands }) => stands) ? byWord : byField;
    };

    // The number.
    // Under a word that says so, whatever is printed there for one: 「3/14」 too, where the sheets are only counted.
    const isNumberSaid = (text: string) => text.length <= LONGEST_NUMBER && text.split(/\s+/u).length <= 4 && /[\p{L}\d]/u.test(text) && !NOT_FILLED_IN.test(text) && !DATE.test(text) && !FILE.test(text) && (/^\d+\s*\/\s*\d+$/u.test(text) || !isRatio(text));
    // 「Sheet No 2 of 3」 beside 「Drawing No E02」: the one says which sheet it is, the other what it is called.
    const numbersSaid = said('number');
    const called = numbersSaid.filter(({ text }) => /\p{L}/u.test(text) && /\d/u.test(text) && !COUNT.test(text));
    const isCounted = numbersSaid.every((entry) => entry === called[0] || COUNT.test(entry.text) || PART_OF_COUNT.test(entry.text));
    const numberSaid = one(numbersSaid, isNumberSaid) ?? (numbersSaid.length > 1 && isCounted ? one(called, isNumberSaid) : null);
    const numberField = differs(chosen.number);
    let number = settle(numberSaid, numberField && isNumberLike(numberField.text) ? numberField : null);
    // A set whose every sheet has the same number under such a word: that is the number of something else.
    if (number && number === numberSaid && read.inSet && number.pieces.every(({ always }) => always)) number = null;
    if (!number) {
      const weak = one(said('weakNumber'), isNumberLike);
      const isForm = weak !== null && /\p{L}/u.test(weak.text) && /^[\p{L}\d]+(?:[-. ][\p{L}\d]+){0,3}$/u.test(weak.text) && !COUNT.test(weak.text);
      if (weak && (isForm || inFile(weak.text) || (read.inSet && !weak.pieces.every(({ stands }) => stands) && chosen.number === null && /\p{L}/u.test(weak.text)))) number = weak;
    }

    // The title.
    // Under the word for it, with what its cell has in brackets after it or under it, in smaller letters: 「(H=3.0m)」.
    const titlesSaid = said('title');
    const [first, ...more] = [...titlesSaid].sort((a, b) => laid(a.box, a.turn).top - laid(b.box, b.turn).top || laid(a.box, a.turn).from - laid(b.box, b.turn).from);
    const isOneTitle = first !== undefined && more.length > 0 && isWording(first.text) && more.every((entry) => entry.turn === first.turn && sameCell(entry.cell, first.cell) && IN_BRACKETS.test(entry.text));
    const titleSaid = isOneTitle ? { ...first, text: [first, ...more].map(({ text }) => text).join(' '), pieces: [first, ...more].flatMap(({ pieces }) => pieces) } : one(titlesSaid, isWording);
    // Where a word of the block says which cell has the title, nothing else that differs is it, unless that cell has the same on every sheet: the building.
    const isTold = read.heads.some(({ kind, stands }) => kind === 'title' && (stands || !read.inSet)) && !(titlesSaid.length > 0 && titlesSaid.every(({ pieces }) => pieces.every(({ always }) => always)));
    const titleField = differs(chosen.title);
    const titleElse = titleField && isWording(titleField.text) && !(isTold && titleField.head !== 'title') ? titleField : null;
    let title = settle(titleSaid, titleElse);
    // Under a word that says so, all that is printed there; told by what differs, without the line of the building over it.
    let titleText = title ? (title === titleSaid ? title.text : whole(chosen.title!, read, title)) : null;
    if (!title) {
      const weak = said('weakTitle').filter(({ text }) => isWording(text) && !isNumberLike(text));
      const strong = weak.filter(({ text }) => KIND_OF_SHEET.test(text) || inFile(text));
      const hasProject = read.heads.some(({ text }) => PART_OR_PROJECT.test(text));
      const only = strong.length === 1 ? strong[0]! : weak.length === 1 && said('weakTitle').length === 1 && hasProject && read.heads.filter(({ kind }) => kind === 'weakTitle').length === 1 ? weak[0]! : null;
      if (only && !(read.inSet && only.pieces.every(({ stands }) => stands) && chosen.title !== null)) {
        title = only;
        titleText = only.text;
      }
    }
    if (titleText && titleText.length > LONGEST_TITLE) titleText = null;
    if (!number && !titleText) return null;
    return { ...(number ? { number: number.text } : {}), ...(titleText ? { title: titleText } : {}) };
  });
}

// ── the numbers printed on the pages of a book ───────────────────────────────

/** The word for a page, in any language, as a word processor sets it off in a footer: „8 | P a g e", „Sayfa | 8". */
const BARRED = String.raw`\p{L}(?:\s?\p{L}){2,14}`;
/** The number of a page, with what may stand around it: 41, - 41 -, 41/120, P.41, 「第41页」, „41 | Page". */
const PAGE = new RegExp(
  `^[-–—‐]?\\s*${[
    `(?:page|pg\\.?|p\\.?|seite|s\\.|第|${BARRED}\\s*\\|)?`,
    '([A-Z]?\\d{1,4}(?:[-–]\\d{1,4})?|[ivxl]{1,7})',
    `(?:页|頁|ページ)?(?:\\s*(?:/|of|von|,|共)\\s*(?:共|全)?\\s*\\d{1,4}\\s*(?:页|頁|ページ)?|\\s*\\|\\s*${BARRED})?`,
  ].join('\\s*')}\\s*[-–—‐]?$`,
  'iu',
);
/** One with a word before it, as the parts of a book are numbered: 「参考図1-6」, „Anlage 3-2". */
const PAGE_OF_PART = /^(\p{L}{1,8}\s?[-–]?\s?)(\d{1,3}(?:[-–.]\d{1,4})?)$/u;

/** It stands within this share of the height of the page from its top or its foot, on the outermost line there. */
const MARGIN = 0.1;

/** A place has the numbers of the pages if it has one on so many pages, or on every page there is, or on two that follow one another… */
const PAGES_IN_PLACE = 3;
/** …and where they do not count on one by one, on this share of the pages. */
const ON_MOST_PAGES = 0.6;

interface Printed {
  page: number;
  text: string;
  /** How far from the middle of the page it stands, left or right alike (the pages of a book have it on the outer side), and how far down. */
  off: number;
  y: number;
  /** What it counts, and what stands before that. */
  count: number;
  part: string;
  strict: boolean;
}

/**
 * The number printed on each page that has no title block; undefined where
 * there is none. In a file of several such pages it stands in one place page
 * after page and counts on with them; one page alone is taken by how its
 * number stands (see SheetLook.pageNumbers).
 */
function pageNumbers(looks: readonly (SheetLook | null)[], names: readonly (SheetName | null)[]): (string | undefined)[] {
  const found: Printed[] = [];
  for (const [page, look] of looks.entries()) {
    if (!look || look.block || names[page]) continue;
    const { width, height } = look.size;
    const level = look.words.filter(isLevel);
    if (level.length === 0) continue;
    const [top, foot] = [Math.min(...level.map(({ bbox }) => bbox.y + bbox.height)), Math.max(...level.map(({ bbox }) => bbox.y))];
    for (const { text, bbox } of level) {
      const isAtEdge = (bbox.y + bbox.height < MARGIN * height && bbox.y < top) || (bbox.y > (1 - MARGIN) * height && bbox.y + bbox.height > foot);
      if (!isAtEdge) continue;
      const strict = PAGE.exec(text);
      const part = strict ? null : PAGE_OF_PART.exec(text);
      const number = strict?.[1] ?? part?.[2];
      if (number === undefined) continue;
      const last = /(\d+)$/u.exec(number);
      const at = center(bbox);
      found.push({
        page,
        text: strict ? number : text.trim(),
        off: Math.abs(at.x - width / 2) / width,
        y: at.y / height,
        count: last ? Number(last[1]) : NaN,
        part: (part?.[1] ?? '') + number.slice(0, number.length - (last?.[1]?.length ?? 0)),
        strict: strict !== null,
      });
    }
  }
  const out: (string | undefined)[] = looks.map(() => undefined);
  // Those in one place, page after page.
  const places: Printed[][] = [];
  for (const one of found) {
    const place = places.find(([first]) => Math.abs(first!.off - one.off) < 0.03 && Math.abs(first!.y - one.y) < 0.015 && !places.some((some) => some.some((other) => other.page === one.page && some[0] === first)));
    if (place) place.push(one);
    else places.push([one]);
  }
  // The pages that could have one: a number on two of forty pages counts something else.
  const open = looks.filter((look, page) => look && !look.block && !names[page]).length;
  const counted: Printed[][] = [];
  for (const place of places.sort((a, b) => b.length - a.length)) {
    if (place.length < 2) continue;
    // Two pages only, of more: they have to follow one another and count on by one.
    const [first, second] = place;
    const isPair = second!.page - first!.page === 1 && second!.count - first!.count === 1 && second!.part === first!.part;
    if (place.length < PAGES_IN_PLACE && place.length < open && !isPair) continue;
    const steps = place.slice(1).map((one, k) => {
      const before = place[k]!;
      if (one.part !== before.part) return 'part';
      return one.count - before.count === one.page - before.page ? 'steady' : one.count > before.count ? 'on' : 'off';
    });
    const share = (kind: string) => steps.filter((step) => step === kind).length / steps.length;
    const counts = share('steady') + share('part') >= 2 / 3 && share('steady') > 0;
    // Pages taken out of a book count on by more than one: then nearly every page has to have its number there.
    const isExcerpt = share('off') === 0 && share('part') === 0 && place.every(({ strict }) => strict) && place.length >= ON_MOST_PAGES * open;
    if (counts || isExcerpt) counted.push(place);
  }
  // Two places that count on and say different numbers of one page (the page of the volume, the sheet of its part): which one is
  // meant is not told. But a number with letters before it is that of a sheet, and gives way to a bare one.
  const differ = (one: Printed, other: Printed) => (Number.isNaN(one.count) || Number.isNaN(other.count) ? one.text !== other.text : one.count !== other.count);
  const isBare = (place: readonly Printed[]) => place.every(({ strict }) => strict);
  const isDoubted = (place: readonly Printed[]) =>
    counted.some((other) => other !== place && !(isBare(place) && !isBare(other)) && other.some((theirs) => place.some((mine) => mine.page === theirs.page && differ(mine, theirs))));
  for (const place of counted.filter((one) => !isDoubted(one))) {
    for (const { page, text } of place) out[page] ??= text;
  }
  // A file of one page: by how the number stands. One page of several that has a number where the others have none is not taken at its word.
  for (const [page, look] of looks.entries()) {
    if (looks.length > 1 || !look || out[page] !== undefined || look.block || look.framed || names[page] || look.pageNumbers.length !== 1) continue;
    const text = look.words.find(({ bbox }) => containsPoint(look.pageNumbers[0]!, center(bbox)))?.text;
    const strict = text ? PAGE.exec(text) : null;
    // Noughts count no page: 「000」 is a revision, or a number not yet given.
    if (strict && !/^0+$/u.test(strict[1]!)) out[page] = strict[1]!;
  }
  return out;
}
