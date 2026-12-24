import { center, containsPoint, type Point, type Rect, type Size } from '../geometry';
import type { WhereParams } from '../params';
import { Grid } from '../planar';
import type { ChangeItem, Where } from '../report';
import { strokeBounds } from '../strokes';
import { along, axesOf, axisName, fieldOf, fieldsOf, rowsOf, type Axes, type Fields, type Stretch } from './axes';
import { frameOf, headIn, titleBlockOf } from './block';
import { clausesOf, type Clause } from './clauses';
import { gapBetween, grown, isLevel, linesAround, mended, middleOf, withDrawnIn, spelled, type Drawing, type Line, type Word } from './drawing';
import { extentOf, figureIn, figuresOf, namedTables, saysSomething, type Figure } from './figures';
import { endOf, isScale, seriesOf, titlesOf } from './titles';

// What the place of a change is called. 「3 lines changed」 says nothing until
// one has clicked on it; 「1階平面図 X2–X3・Y0」 is how people tell each other
// where to look. No drawing has all of this, and each kind of drawing has
// something else: a plan its axes, a sheet of details their titles, a circuit
// the fields of its frame, a piece of machinery what is written beside it.
// So all that a sheet has is read, whatever kind it is of; and where it has
// nothing, there is still the part of the sheet. What cannot be read surely is
// left out: a place told wrong is worse than one that is not told.

/** What a sheet has names for. */
export interface Places {
  size: Size;
  /** What is drawn round everything on it. */
  frame: Rect | null;
  block: Rect | null;
  /** Of a place in the title block, which word there says what it is. */
  headAt: (box: Rect) => string | null;
  /** Each with a title that no other on the sheet has. */
  figures: readonly Figure[];
  /** They are the numbered parts of one thing, (a), (b), (c), and the last may go as far down as the sheet does. */
  areParts: boolean;
  /** What is of no figure that it stands beside: the tables, each with its name, and what is said of all the parts under the last one. */
  apart: readonly Rect[];
  /** The numbers of the page, if it is one of a book and no drawing sheet. */
  pageNumbers: readonly Rect[];
  axes: readonly Axes[];
  fields: Fields | null;
  /** Of a place in the notes, the heading and the clause; null for any other. */
  clauseAt: (box: Rect) => Clause | null;
  /** Texts that can tell a place: where each is, and how large next to the others. */
  labels: readonly Label[];
}
interface Label {
  text: string;
  box: Rect;
  weight: number;
  /** The figure it is in. */
  figure?: Figure | undefined;
  /** Of a text in a table, or in a plan of rooms that is ruled like one: it only tells of what is in it as well. */
  table?: Rect;
}

/** Words that say how something is made, what to do or was done, or how many there are, not what it is. */
const PLAIN = new RegExp(
  `^(?:${[
    'MIN(?:IMUM)?|MAX(?:IMUM)?|TYP(?:ICAL)?|SIM(?:ILAR)?|SAME|EQUAL|(?:EQ)+|OC|CLR|CLEAR|UNO|UON|NTS|STD|REQ(?:D|UIRED)?',
    'NEW|EXIST(?:ING)?|ONLY|NONE|FLAT|FINISH|FULL|HALF|EA|EACH|ALL|BOTH|NO|PLCS?|PLACES?|LOCATIONS?|HOLES?|ENDS?|SIDES?|FACES?',
    'TOP|BOTT?|BOTTOM|THRU|AROUND|BETWEEN|BELOW|ABOVE|BEYOND|UNDER|OVER|WHERE|SHOWN|OPP|HAND|VERT|HORIZ|CONT',
    'DIA|RAD|THK|THICK(?:NESS)?|WIDE|WIDTH|LONG|LENGTH|HIGH|HEIGHT|DEEP|DEPTH|LG|OD|ID|WALL|GA|GAUGE|MM|CM|IN|FT|LBS?|KIPS?|DEG',
    'SEE|REFER|PER|AND|TO|WITH|THE|FOR|AT|OF|ON|BY|OR|PROVIDE|INSTALL|LOCATE|ALIGN|VERIFY|REMOVE|ADD|PLAN|REV|DATE|SCALE|REMARKS?|NOTES?',
    'ADDED|REMOVED|DELETED|CHANGED|MOVED|REVISED|REVISIONS?',
    '(?:全面|一部)?(?:追加|削除|変更|移動|修正|訂正|改訂|改定)|新增|删除|变更|移动|修改|修订',
  ].join('|')})$`,
  'iu',
);
/** How large, or how many: 300x700, x12, 4x, 100程度, 110R (the radius). */
const SIZE = /^[xX×]?\d[\d.,]*(?:[xX×*]\d[\d.,]*)*(?:[xX×]|[RH]|程度)?$/u;
const DATE = /^(?:昭和|平成|令和)?(?:\s*(?:元|\d{1,4})年(?:度|\s*\d{1,2}月.*)?)?$|^\d{1,2}月/u;
const LATIN_DATE = /^(?:\d{1,2}[-/., ]+)?(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[-/., ]+\d{1,4}(?:[-/., ]+\d{2,4})?$/iu;
/** What is too long to be a name. */
const LONGEST = 24;
/** It goes on from the line before (AT STAIR SUPPORT, 「の寸法」) or from a figure (" CLOSURE PL.)… */
const GOES_ON = /^["'”’″′)）\]」]|^(?:TO|AT|OF|BY|FOR|WITH|AND|OR|ON|IN)\s|^(?:の(?=\p{Script=Han})|を)/iu;
/** …or in the next one (COLUMN PER, 「調節器への」). */
const IS_CUT = new RegExp(
  [
    '[,、;:@&×]$|\\d[xX×]\\d+[xX×]$|\\bW/$|(?:[^も]の|[をに及与或的]|によ|及び|又は|または)$',
    '\\b(?:TO|AT|OF|BY|FOR|WITH|AND|OR|THE|ON|IN|PER|SEE|WHERE|WHEN|THAT|BE|IS|ARE|PROVIDE)$',
  ].join('|'),
  'iu',
);
/** One letter that says what a thing is, by which it is often called on a drawing. */
const ONE_LETTER = /^[蓋柱梁壁床窓扉庇棚桝槽弁管冷洗炉机庭池橋塀柵溝杭軒樋鍵錠釜盖墙板门窗桩井厅厨卫浴柜沟阀泵梯廊坡]$/u;
/** …and has to be so much nearer than a longer name to be the one that is told. */
const LETTER = 0.6;
/** The letters of a name that is set wide stand no further apart than so many of them. */
const SET_APART = 2;
/** Not only a part of a longer one, whose letters are set along a line or down it. */
const isByItself = ({ bbox: box, size }: Word, words: readonly Word[]) =>
  !words.some(({ text, bbox }) => {
    if (text.length !== 1 || containsPoint(box, center(bbox))) return false;
    const [a, b] = [center(box), center(bbox)];
    const [across, down] = [Math.abs(a.x - b.x) - (box.width + bbox.width) / 2, Math.abs(a.y - b.y) - (box.height + bbox.height) / 2];
    return (Math.abs(a.y - b.y) < 0.3 * size && across < 4 * size) || (Math.abs(a.x - b.x) < 0.3 * size && down < 2 * size);
  });
const isWhole = (text: string) => ['()', '（）', '[]', '「」'].every(([open, close]) => text.split(open!).length === text.split(close!).length);

/** A length, an area, or how much of something: 「φ100」, 7 kg, 50A. */
const AMOUNT =
  /^(?:[φΦ@#±]|[A-Za-z]\s*=)?\s*[\d.,]+\s*(?:mm|cm|m|kg|kN|N|t|°|℃|%|A|V|W|kW|Hz|dB|Ω|k|[unp]F|[kM]?Pa|LBS?(?:-FT)?|KIPS?|[KP]S[IF])?$/iu;
const AREA_OR_LENGTH = /\d\s*["'”’″′]|[帖畳㎡㎥]|m[23²³](?!\d)/u;
/** It says something, and is no name. */
const SAYS = /^同[上左右]$|参照|による|とする|以下|以上|示す|は|见|。/u;

/** Whether a place can be told by a text: a name (「トイレ」, STRINGER) or a mark (LB4, KW12-R); not a figure, a size, a word like TYP. */
export function tells(text: string): boolean {
  if (text.length > LONGEST || isScale(text)) return false;
  // Said in brackets of what is named over it or before it; and what is only a part of a text, or the same one twice.
  if (/^[(（][^()（）]*[)）]$/u.test(text) || /^(\S+?)(?: ?\1)+$/u.test(text)) return false;
  if (!isWhole(text) || [GOES_ON, IS_CUT, AREA_OR_LENGTH, AMOUNT, DATE, LATIN_DATE, SAYS].some((pattern) => pattern.test(text))) return false;
  if (/^[RDtTHWL]\s?[.\d][\d.,]*$/u.test(text) && /[.,]|\d{3}/u.test(text)) return false;
  return text.split(/[\s/()]+/u).some((part) => {
    if (part === '' || PLAIN.test(part.replaceAll('.', '')) || SIZE.test(part)) return false;
    if (/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]{2}|[A-Z]\p{Script=Han}/u.test(part) || /^[A-Za-z][A-Za-z.-]{2,}$/u.test(part)) return true;
    return /[A-Za-z]/u.test(part) && /\d/u.test(part) && /^[\w.×-]+$/u.test(part);
  });
}

/** Text in words, not a figure or a size: 「(24.60m2)」 under 「LDK」 is no second line of a note. */
const isWording = (text: string) => /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]{2}|[A-Za-z]{3}|\b[A-Za-z]{2}\b.*\b[A-Za-z]{2}\b/u.test(text);

/** The number of a sheet: S2.1, M-201, A101, 「建施-04」. What only differs from it in its figures is the number of another one. */
const SHEET_NUMBER = /^\p{L}{1,4}(?:[-\s]?\d{1,3}[-.]\d{1,3}|-\d{1,4}|\d{3,4})\p{L}?$/u;
const formOf = (number: string) => number.replace(/(?<=\d)\p{L}$/u, '').replace(/\d+/gu, '0');

/** The number of a page: 41, - 41 -, 41/120, P.41, 「第41页」. */
const PAGE_NUMBER = new RegExp(
  `^[-–—]?\\s*${[
    '(?:page|pg\\.?|p\\.?|第)?',
    '(?:[A-Z]?\\d{1,4}(?:[-–]\\d{1,4})?|[ivx]{1,6})',
    '(?:页|頁|ページ)?(?:\\s*(?:/|of|,|共)\\s*(?:共|全)?\\s*\\d{1,4}\\s*(?:页|頁|ページ)?)?',
  ].join('\\s*')}\\s*[-–—]?$`,
  'iu',
);
/** It stands so near to the upper or the lower edge of the page, in this share of its height, with nothing written further out… */
const MARGIN = 0.1;
/** …and nothing drawn so near to it (in letters) but a rule over the page: a size has its line there. */
const CLEAR = 1;

export function pageNumbersOf({ size, words }: Pick<Drawing, 'size' | 'words'>, around: (box: Rect) => readonly Line[]): Rect[] {
  const level = words.filter(isLevel);
  const [top, foot] = [Math.min(...level.map(({ bbox }) => bbox.y + bbox.height)), Math.max(...level.map(({ bbox }) => bbox.y))];
  const isAtEdge = ({ y, height }: Rect) => (y + height < MARGIN * size.height && y < top) || (y > (1 - MARGIN) * size.height && y + height > foot);
  return level
    .filter(({ text, bbox }) => PAGE_NUMBER.test(text) && isAtEdge(bbox))
    .map(({ bbox, size: letter }) => ({ bbox, near: grown(bbox, CLEAR * letter) }))
    .filter(({ near }) =>
      around(near).every((line) => {
        const { x, y, width, height } = strokeBounds(line);
        return width > OVER * size.width || x > near.x + near.width || x + width < near.x || y > near.y + near.height || y + height < near.y;
      }),
    )
    .map(({ bbox }) => bbox);
}

/** A name in Latin letters is often broken into lines: up to so many, none longer than so many letters. */
const LINES = 6;
const SHORT = 14;
/** The lines of one text begin, end or have their middle at one place, as near to it as this (in letters). */
const LINED_UP = 0.2;
/** A line that is no longer than this share of those under it was not broken off because it was full: it is a name, and they say something of it. */
const NAME = 0.6;

/** What things are marked with: of two under one another each is its own (HS, HCH, ACU). */
const MARK = /^[A-Z]{2,3}$/u;

/** Whether a text goes on in the one under it. */
function goesOn({ text, bbox: a, size }: Word, { text: next, bbox: b, size: other }: Word): boolean {
  if (MARK.test(text) && MARK.test(next)) return false;
  const step = b.y - a.y;
  if (step <= 0.5 * size || step >= 1.9 * size || Math.abs(other - size) >= 0.08 * size || b.x >= a.x + a.width || b.x + b.width <= a.x) return false;
  // A line of a note, whatever is under it; and what is numbered goes on further in.
  const [left, right] = [b.x - a.x, b.x + b.width - a.x - a.width];
  if (text.length > SHORT || (/^[(（]?[\dA-Za-z]{1,2}[)）.．]/u.test(text) && left > 0)) return true;
  return Math.min(Math.abs(left), Math.abs(right), Math.abs(left + right) / 2) < LINED_UP * size;
}

/**
 * Of level text: the name it is, or begins (PEEK / INSULATING / WASHER); null
 * for the second line of one, and for a line of a note, which goes on for
 * longer than two. Of a name in several lines as much as tells a place.
 */
function namesIn(words: readonly Word[]): (word: Word) => string | null {
  const cell = 8 * Math.max(1, middleOf(words.map(({ size }) => size)));
  const grid = new Grid<Word>(cell);
  for (const word of words) grid.insert(word.bbox, word);
  const over = (word: Word) =>
    grid.query({ ...word.bbox, y: word.bbox.y - 2 * word.size, height: word.bbox.height + 2 * word.size }).some((other) => goesOn(other, word));
  const next = (word: Word) => grid.query({ ...word.bbox, height: word.bbox.height + 2 * word.size }).find((other) => goesOn(word, other));
  return (word) => {
    if (over(word)) return null;
    const under: Word[] = [];
    for (let line = next(word); line && under.length < LINES; line = next(line)) under.push(line);
    const isLatin = [word, ...under].every(({ text }) => /^[\x20-\x7e]+$/u.test(text) && text.length <= SHORT);
    const isName = word.bbox.width < NAME * Math.max(...under.map(({ bbox }) => bbox.width));
    if (under.length > 1 && !isName && !(isLatin && under.length < LINES)) return null;
    let [name, told] = [word.text, word.text];
    for (const { text } of isLatin ? under : []) {
      name += ` ${text}`;
      if (!/^[A-Za-z][A-Za-z.&/ -]*$/u.test(text) || name.length > LONGEST) break;
      if (tells(name)) told = name;
    }
    return told;
  };
}

/** Reads off a sheet what the places on it are called. */
export function placesOf(sheet: Drawing, params: WhereParams): Places {
  const words = mended(withDrawnIn(sheet.words));
  const drawing = { ...sheet, words };
  const { size, tables } = drawing;
  const block = titleBlockOf(drawing);
  const isAside = (box: Rect) => block !== null && containsPoint(block, center(box));
  const around = linesAround(drawing.lines);
  const rows = rowsOf(drawing, around, isAside);
  const fields = fieldsOf(rows, size);
  // Where the frame has fields, places are told by these, which are always right.
  const titles = fields ? [] : titlesOf(drawing, around, isAside);
  const all = figuresOf(drawing, titles, block, params.squares);
  // Those that are numbered one after the other: where none is one by its name, or as what the ones with a name are parts of.
  let areParts = false;
  const apart = namedTables(drawing);
  for (const series of fields ? [] : seriesOf(words)) {
    const end = endOf(series, words);
    const numbered = figuresOf(drawing, series, block, params.squares, true, end);
    if (numbered.length === 0 || !all.every(({ box }) => numbered.some((part) => containsPoint(part.box, center(box))))) continue;
    areParts = true;
    if (end < size.height) apart.push({ x: 0, y: end, width: size.width, height: size.height - end });
    all.push(...numbered.filter(({ name }) => !all.some((one) => one.name === name)));
    titles.push(...series);
    break;
  }
  // Of two that are only called SECTION, neither is found by its name.
  const figures = all.filter(({ name }) => all.filter((other) => other.name === name).length === 1);
  const reach = 0.03 * Math.max(size.width, size.height);
  const axes = axesOf(rows, size, fields, (at) => figures.find(({ box }) => containsPoint(box, at, reach))?.box ?? null);

  const usual = middleOf(words.map((word) => word.size)) || 1;
  const nameOf = namesIn(words.filter((word) => isLevel(word) && isWording(word.text)));
  const said = tables.filter(saysSomething);
  const tableOf = (box: Rect) => said.find((table) => containsPoint(table.box, center(box)))?.box;
  const free = words.filter(({ bbox }) => !isAside(bbox)).map((word) => ({ word, table: tableOf(word.bbox) }));
  const marked = [...axes.flatMap(({ across, down }) => [across, down]), ...(fields?.rows ?? [])].flatMap((row) => row?.marks ?? []);
  const taken = new Set(marked.map(({ name }) => name));
  const names = new Set(titles.map(({ word }) => word));
  const clauseAt = clausesOf(
    free.flatMap(({ word, table }) => (table ? [] : [word])),
    around,
    names,
  );
  const own = new Set(words.filter(({ text, bbox }) => isAside(bbox) && SHEET_NUMBER.test(text)).map(({ text }) => formOf(text)));
  const isInTitle = (word: Word) => names.has(word) || titles.some(({ boxes }) => boxes.some((box) => containsPoint(box, center(word.bbox))));
  const wide = spelled(words, SET_APART).filter((word) => !isAside(word.bbox) && isByItself(word, words));
  const labels = [...free, ...wide.map((word) => ({ word, table: tableOf(word.bbox) }))]
    .filter(({ word }) => !taken.has(word.text) && !isInTitle(word) && !own.has(formOf(word.text)))
    .flatMap(({ word, table }): Label[] => {
      const text = isLevel(word) ? nameOf(word) : word.text;
      if (text === null || !(tells(text) || (ONE_LETTER.test(text) && isByItself(word, words)))) return [];
      const weight = Math.min(2, Math.max(0.7, word.size / usual)) * (word.text.length === 1 ? LETTER : 1);
      return [{ text, box: word.bbox, weight, figure: figureOf(figures, word.bbox, apart, size), ...(table ? { table } : {}) }];
    });
  const frame = frameOf(drawing);
  const isSheet = frame !== null || block !== null || fields !== null || axes.length > 0;
  return {
    size,
    frame,
    block,
    headAt: block ? headIn(block, words) : () => null,
    figures,
    areParts,
    apart,
    pageNumbers: isSheet ? [] : pageNumbersOf(drawing, around),
    axes,
    fields,
    clauseAt,
    labels,
  };
}

/** The two rows of names, those that count before those that are letters (X before Y): 2・B, X2・Y0. */
function inOrder(across: string[], down: string[]): string[][] {
  const [a, b] = [across, down].map((names) => axisName(names.find((name) => name !== '') ?? '')?.family);
  const isNumbered = (family: string) => family.endsWith('#');
  const turn = a && b && ((a === '#') !== (b === '#') ? b === '#' : a > b && isNumbered(a) && isNumbered(b));
  return (turn ? [down, across] : [across, down]).filter((names) => names.length > 0);
}

/** What goes over more than this share of the sheet, or of its figure, is in no part of it; and over more than this one, near no text. */
const OVER = 0.6;
const SPREAD = 0.15;
/** What stands no further beside a figure than this share of the sheet is of it, if every other is twice as far off. */
const BESIDE = 0.02;

/** The figure that something is in, or a little beside, if it is in nothing that stands apart there. */
function figureOf(figures: readonly Figure[], place: Rect, apart: readonly Rect[], { width, height }: Size): Figure | undefined {
  const own = figureIn(figures, center(place));
  if (own || apart.some((area) => containsPoint(area, center(place)))) return own;
  const reach = BESIDE * Math.max(width, height);
  const gapTo = (one: Figure) => Math.min(...[one.box, ...one.over].map((box) => gapBetween(place, box)));
  const [first, second] = figures.map((one) => ({ one, gap: gapTo(one) })).sort((a, b) => a.gap - b.gap);
  return first && first.gap < reach && !(second && second.gap < 2 * reach) ? first.one : undefined;
}

/**
 * Where something is, by what its sheet has names for. `isText`: it is a text,
 * which stands beside what it is about. `isThere`: of what is gone from the
 * new sheet, whether that has a label as well, so that the place is found on it.
 */
export function whereIs(
  places: Places,
  box: Rect,
  params: WhereParams,
  { isText = false, isThere = () => true }: { isText?: boolean; isThere?: (label: string) => boolean } = {},
): Where {
  const { size, frame, block, headAt, figures, areParts, apart, pageNumbers, axes, fields, clauseAt, labels } = places;
  const areaOf = (one: Rect) => one.width * one.height;
  const long = Math.max(size.width, size.height);
  const partOf = (whole: Rect, { x, y, width, height }: Rect): Where['part'] => {
    const third = (from: number, length: number, start: number, extent: number) => {
      if (extent > OVER * length) return undefined;
      return Math.min(2, Math.max(0, Math.floor((3 * (start + extent / 2 - from)) / length))) as 0 | 1 | 2;
    };
    const [column, row] = [third(whole.x, whole.width, x, width), third(whole.y, whole.height, y, height)];
    return { ...(column === undefined ? {} : { x: column }), ...(row === undefined ? {} : { y: row }) };
  };
  if (block && containsPoint(block, center(box))) {
    const near = headAt(box);
    return { block: true, ...(near ? { near } : {}), part: {} };
  }
  const page = { x: 0, y: 0, ...size };
  if (frame && !containsPoint(frame, center(box))) return { outside: true, part: partOf(page, box) };
  if (pageNumbers.some((one) => containsPoint(one, center(box)))) return { pageNumber: true, part: {} };

  const titled = figures.find((one) => containsPoint(one.title, center(box)) && !containsPoint(one.box, center(box)));
  if (titled) return { figure: titled.name, atTitle: true, part: {} };

  /** The figure it is in, there the axes or the field, and what is written near it, up to so far: by itself, or beside these. */
  const spotOf = (place: Rect, alone: number, beside: number): Where => {
    const at = center(place);
    const own = figureOf(figures, place, apart, size);
    // The plan it is in, or beside; not the one next to the section it is in.
    const figureAt = (plan: Axes) => figures.find((one) => containsPoint(one.box, center(plan.box)));
    const plan = axes
      .filter((one) => reaches(one, at, params) && (!own || (figureAt(one) ?? own) === own))
      .map((one) => ({ one, gap: gapBetween(place, one.box) }))
      .sort((a, b) => a.gap - b.gap || areaOf(a.one.box) - areaOf(b.one.box))[0]?.one;
    const figure = own ?? (plan && figureAt(plan));
    const where: Where = { ...(figure ? { figure: figure.name } : {}), part: partOf(figure ? extentOf(figure) : page, place) };
    /** What is said to be near it is in the bays that are told, or in the field. */
    let isThereToo = (_: Point) => true;
    if (fields) {
      const field = fieldOf(fields, place);
      where.field = field.names;
      isThereToo = (point) => containsPoint(field.box, point);
    }
    if (plan) {
      const more = (length: number, other: number) => (isText && length <= other ? 1.5 * length : 0);
      const across = plan.across && along(plan.across, place.x, place.x + place.width, params, more(place.width, place.height));
      const down = plan.down && along(plan.down, place.y, place.y + place.height, params, more(place.height, place.width));
      where.axes = inOrder(across?.names ?? [], down?.names ?? []);
      if (!across || !down) where.part = pick(where.part, across ? 'y' : 'x');
      const isIn = (value: number, stretch: Stretch | null) => !stretch || (value >= stretch.span[0] && value <= stretch.span[1]);
      isThereToo = ({ x, y }) => isIn(x, across) && isIn(y, down);
    }

    const pool = labels.filter((label) => (!figure || label.figure === figure) && isThereToo(center(label.box)) && (!label.table || containsPoint(label.table, at)));
    const within = figure || plan || fields ? beside : alone;
    const times = new Map<string, number>();
    for (const { text } of pool) times.set(text, (times.get(text) ?? 0) + 1);
    let best: { text: string; off: number } | null = null;
    for (const label of pool) {
      const gap = gapBetween(place, label.box);
      // The text that changed does not say where it is itself, nor does a line of it.
      const middle = center(label.box);
      const isItself = gap === 0 && (isText ? containsPoint(place, middle) : Math.hypot(middle.x - at.x, middle.y - at.y) < 1);
      if (gap > within || times.get(label.text)! > 1 || isItself || !isThere(label.text)) continue;
      const off = (gap + label.box.height) / label.weight;
      if (!best || off < best.off) best = { text: label.text, off };
    }
    return best ? { ...where, near: best.text } : where;
  };

  const [alone, beside] = [params.near * long, params.nearWithin * long];
  const note = clauseAt(box);
  const { isName, among, isShared, ...clause } = note ?? {};
  // The only note of a page is for all of the parts on it, wherever it stands.
  if (clause.section && !isShared && areParts) return { ...clause, part: partOf(page, box) };
  // The heading of a note under a detail stands further off from its title than what is in the detail.
  if (clause.section && among) return { ...spotOf(among, 2 * alone, 2 * alone), ...clause, ofSeveral: true };
  // What is nearest to a note may be the heading of the next one.
  const isSpread = Math.max(box.width, box.height) > SPREAD * long;
  const spot = note || isSpread ? spotOf(box, -1, -1) : spotOf(box, alone, beside);
  // What is said of a room under its name: it is in that room, not in a note.
  if (isName && clause.section && (spot.figure || spot.axes || spot.field)) return { ...spot, near: clause.section };
  if (!clause.section) return spot;
  const { figure, field, part } = spot;
  return { ...(figure ? { figure } : {}), ...(field ? { field } : {}), ...clause, part };
}

/** Of the part of a sheet something is in, only how far across it that is, or how far down. */
const pick = (part: Where['part'], way: 'x' | 'y'): Where['part'] => (part[way] === undefined ? {} : { [way]: part[way] });

/** Whether a place is within the axes of a plan, or no further outside than where their names stand. */
function reaches({ across, down, box }: Axes, { x, y }: Point, params: WhereParams): boolean {
  const beyond = (own: Axes['across'], other: Axes['across'], from: number, to: number) => {
    const bay = own ? params.beyondAxes * own.pitch + 2 * own.size : 0;
    return other ? Math.max(bay, Math.min(Math.abs(other.cross - from), Math.abs(other.cross - to)) + 2.5 * other.size) : bay;
  };
  const [bx, by] = [beyond(across, across && down, box.x, box.x + box.width), beyond(down, down && across, box.y, box.y + box.height)];
  return x > box.x - bx && x < box.x + box.width + bx && y > box.y - by && y < box.y + box.height + by;
}

/** Gives every change the place it is at (see ChangeItem.where). A sheet is only asked for if something on it changed. */
export function withWhere<T extends Pick<ChangeItem, 'target' | 'oldBox' | 'newBox' | 'table'>>(
  items: readonly T[],
  sheets: { old: () => Places; new: () => Places },
  params: WhereParams,
): (T & Pick<ChangeItem, 'where'>)[] {
  return items.map((item) => {
    if (item.target === 'page') return item;
    const isText = item.target === 'text';
    if (item.newBox) return placed(item, whereIs(sheets.new(), item.newBox, params, { isText }));
    if (!item.oldBox) return item;
    return placed(item, whereIs(sheets.old(), item.oldBox, params, { isText, isThere: (label) => sheets.new().labels.some(({ text }) => text === label) }));
  });
}

/**
 * The item with its place. A title block is ruled as a table is, but it is a
 * form: what stands at the top of its column is no name of a cell (「日付・丘の上の家
 * 新築工事」). Where a word there says what the cell is, that is all its names.
 */
function placed<T extends Pick<ChangeItem, 'target' | 'table'>>(item: T, where: Where): T & Pick<ChangeItem, 'where'> {
  const isCell = item.table?.part === 'cell' || item.table?.part === 'head';
  if (!where.block || where.near === undefined || !isCell) return { ...item, where };
  const { table: _, ...text } = item;
  return { ...(text as T), target: 'text', where };
}
