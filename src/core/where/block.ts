import { center, containsPoint, unionRect, type Rect } from '../geometry';
import { spelled, type Drawing, type Word } from './drawing';

/** What stands in a title block beside what is filled in: 図面番号, 比例, DRAWN BY. */
const FIELD = new RegExp(
  `^(?:${[
    '図面名称?|図面番号|図名|図番|縮尺|尺度|設計(?:者)?|製図|検図|照査|承認|(?:\\p{Script=Han}{2})?担当(?:者)?',
    '工事名称?|工事番号|件名|日付|年月日|作成(?:年月)?日|訂正|管理(?:番号|コード)',
    '图名|图号|图别|比例|日期|设计|校对|审核|审定|制图|工程名称|项目名称|建设单位|版次|版本|专业|阶段',
    'TITLE|ITEMS?|DRAWN(?: BY)?|DESIGNED(?: BY)?|CHECKED(?: BY)?|CHK\'?D(?: BY)?|REVIEWED(?: BY)?|APPROVED(?: BY)?',
    'SCALE|SIZE|DATE(?: ISSUED)?|ISSUED?(?: DATE| BY| FOR)?|REV(?:ISIONS?|\\.)?',
    'SHEET(?: NO\\.?| NUMBER| TITLE)?|DWG\\.? ?NO\\.?|DRAWING (?:NO\\.?|NUMBER|TITLE)',
    'PROJECT(?: NO\\.?| NAME| NUMBER| TITLE)?|JOB(?: NO\\.?| NUMBER)?',
  ].join('|')})\\s*[:.]?$`,
  'iu',
);

/** …and what else may be over what is filled in, but as well somewhere else on the sheet. */
const HEAD = new RegExp(
  `^(?:${[
    '設計単位|设计单位|材質|材料|仕上げ?|質量|质量|重量|数量|投影法',
    'DESIGNER|DRAFTER|DRAFTSMAN|CHECKER|APPROVAL|APPV\'?D|ENGINEER',
    'PART (?:NAME|NO\\.?|NUMBER)|MATERIAL|FINISH|WEIGHT|MASS|QTY|QUANTITY|UNITS?',
  ].join('|')})\\s*[:.]?$`,
  'iu',
);
/** It has so many different ones of these words at least, and this share of those on the sheet. */
const LEAST = 2;
const MOST_OF_THEM = 0.6;
/** In a list of drawings, or of revisions, its words are the heads of columns: with as many texts under one as this. */
const IN_COLUMN = 3;
/** It takes up no more of the sheet than this. */
const LARGEST = 0.3;
/** Where no rule shows it: so many different ones of its words, within this share of the sheet from its right or its lower edge. */
const WITHOUT_RULES = 3;
const BY_EDGE = 0.25;
/** …each no further from the next than this share of the longer side of the sheet. */
const TOGETHER = 0.12;

/** Letters set apart to fill a cell (「縮　尺」 comes as two texts): those next to each other on a line, no further than so many letters. */
const SET_APART = 3;

/** A frame goes round so much of its sheet at least, both ways: a table on a page of text does not. */
const ROUND = 0.85;

/** Whether one box is in another, or goes no further over its edges than a line is wide. */
const isIn = (one: Rect, box: Rect) =>
  one.x >= box.x - 2 && one.x + one.width <= box.x + box.width + 2 && one.y >= box.y - 2 && one.y + one.height <= box.y + box.height + 2;

/** From where to where a straight line goes. */
const endsOf = (pts: readonly number[]) =>
  [Math.min(pts[0]!, pts[2]!), Math.min(pts[1]!, pts[3]!), Math.max(pts[0]!, pts[2]!), Math.max(pts[1]!, pts[3]!)] as const;

/** The frame drawn round everything on a sheet. What is outside of it is none of the drawing: which file it was plotted from, and when. */
export function frameOf({ size: { width, height }, lines }: Pick<Drawing, 'size' | 'lines'>): Rect | null {
  const [level, upright]: { at: number; from: number; to: number }[][] = [[], []];
  for (const { pts } of lines) {
    if (pts.length !== 4) continue;
    const [x, y, right, foot] = endsOf(pts);
    if (foot - y < 0.5 && right - x > ROUND * width) level!.push({ at: y, from: x, to: right });
    else if (right - x < 0.5 && foot - y > ROUND * height) upright!.push({ at: x, from: y, to: foot });
  }
  const ends = (some: typeof level) => [Math.min(...some!.map(({ at }) => at)), Math.max(...some!.map(({ at }) => at))] as const;
  const [[top, foot], [left, right]] = [ends(level), ends(upright)];
  const near = 0.005 * Math.max(width, height);
  const goes = (some: typeof level, at: number, from: number, to: number) => some!.some((one) => one.at === at && one.from < from + near && one.to > to - near);
  const isRound = [top, foot].every((at) => goes(level, at, left, right)) && [left, right].every((at) => goes(upright, at, top, foot));
  return isRound && foot - top > ROUND * height && right - left > ROUND * width ? { x: left, y: top, width: right - left, height: foot - top } : null;
}

/**
 * Where the title block of a sheet is: the table by its lower or its right
 * edge that has the words of one; or the strip under or beside a long rule
 * there. Null where the sheet has none that can be told. `known`: more words
 * of title blocks than those above, in other languages; where they are given,
 * a block whose words stand one under the other, each over what is filled in,
 * is told from a list by what is under each word.
 */
export function titleBlockOf({ size: { width, height }, words, lines, tables }: Drawing, known?: (text: string) => boolean): Rect | null {
  const isWord = (text: string) => FIELD.test(text) || known?.(text) === true;
  const overRows = ({ bbox: head }: Pick<Word, 'bbox'>) => {
    const list = tables.find(({ box }) => isIn(head, box));
    const isUnder = ({ bbox: { x, y, width: wide } }: Word) => y > head.y + 0.5 * head.height && x < head.x + head.width && x + wide > head.x;
    // With more words known, those under it are no rows of a list.
    const counts = (word: Word) => known === undefined || !isWord(word.text);
    return list !== undefined && words.filter((word) => isUnder(word) && isIn(word.bbox, list.box) && counts(word)).length >= IN_COLUMN;
  };
  const all = [...words, ...spelled(words, SET_APART)].filter((word) => isWord(word.text));
  // The heads of a list stand side by side. A title of three lines under SHEET TITLE is no list: nothing beside that word has as much under it.
  const isHead = (word: Word) =>
    overRows(word) &&
    (known === undefined || all.some((other) => other !== word && Math.abs(other.bbox.y - word.bbox.y) < 0.5 * word.bbox.height && overRows(other)));
  const fields = all.filter((word) => !isHead(word));
  // SCALE under each of ten figures is one word.
  const different = (some: readonly Pick<Word, 'text'>[]) => new Set(some.map(({ text }) => text.toUpperCase().replace(/\s*[:.]$/u, ''))).size;
  const of = different(fields);
  if (of < LEAST) return null;
  const count = (box: Rect) => different(fields.filter(({ bbox }) => isIn(bbox, box)));
  const areaOf = (box: Rect) => box.width * box.height;
  /** Of some boxes, the one with the most of the words; the smallest of those with as many. */
  const best = (boxes: readonly Rect[]) =>
    boxes
      .filter((box) => areaOf(box) < LARGEST * width * height)
      .map((box) => ({ box, has: count(box) }))
      .filter(({ has }) => has >= LEAST && has >= MOST_OF_THEM * of)
      .sort((a, b) => b.has - a.has || areaOf(a.box) - areaOf(b.box))[0]?.box ?? null;

  const table = best(tables.map(({ box }) => box).filter((box) => box.y + box.height > 0.9 * height || box.x + box.width > 0.9 * width));
  if (table) return table;
  const strips: Rect[] = [];
  for (const { pts } of lines) {
    if (pts.length !== 4) continue;
    const [x, y, right, foot] = endsOf(pts);
    if (foot - y < 0.5 && right - x > 0.12 * width && y > 0.6 * height && y < 0.985 * height) strips.push({ x, y, width: right - x, height: height - y });
    if (right - x < 0.5 && foot - y > 0.4 * height && x > 0.6 * width && x < 0.985 * width) strips.push({ x, y, width: width - x, height: foot - y });
  }
  const strip = best(strips);
  if (strip || known === undefined) return strip;
  // No table and no rule tells where it is (its lines are drawn as shapes,
  // or it has none): the words themselves, where enough of them stand
  // together by the right edge or the lower one. Together: a word in a note
  // or on a sign that is drawn, far from the others, is none of them.
  const letter = [...fields].map(({ size }) => size).sort((a, b) => a - b)[fields.length >> 1] ?? 0;
  const reach = TOGETHER * Math.max(width, height);
  const groups: Word[][] = [];
  for (const word of fields) {
    const at = center(word.bbox);
    const isBy = (other: Word) => Math.hypot(center(other.bbox).x - at.x, center(other.bbox).y - at.y) < reach;
    const near = groups.filter((group) => group.some(isBy));
    for (const group of near) groups.splice(groups.indexOf(group), 1);
    groups.push([...near.flat(), word]);
  }
  const [most] = groups.sort((a, b) => different(b) - different(a));
  if (!most || different(most) < WITHOUT_RULES || different(most) < MOST_OF_THEM * of) return null;
  const from = (some: readonly Word[]) => [Math.max(0, Math.min(...some.map(({ bbox }) => bbox.x)) - 2 * letter), Math.max(0, Math.min(...some.map(({ bbox }) => bbox.y)) - 2 * letter)] as const;
  const [left, top] = from(most);
  // They stand down a strip by the right edge, or along a band by the lower one: the other words of that strip or band are of the block too.
  const box = most.map(({ bbox }) => bbox).reduce(unionRect);
  const [x, y] = from([...most, ...fields.filter(({ bbox }) => (box.height > box.width ? bbox.x >= left : bbox.y >= top))]);
  const isByEdge = x > (1 - BY_EDGE) * width || y > (1 - BY_EDGE) * height;
  // From the first of them to the corner of the sheet: a strip, a band, or the corner alone.
  const found = { x, y, width: width - x, height: height - y };
  return isByEdge && areaOf(found) < LARGEST * width * height ? found : null;
}

/** What is filled in stands no further under its head than so many letters, or on the line of it. */
const UNDER = 2;

/** Tells of a place in the title block by which of its words it is: the one right over it, or the first to its left. */
export function headIn(block: Rect, words: readonly Word[]): (box: Rect) => string | null {
  const heads = [...words, ...spelled(words, SET_APART)].filter(({ text, bbox }) => (FIELD.test(text) || HEAD.test(text)) && isIn(bbox, block));
  return (box) => {
    let best: { text: string; off: number } | null = null;
    // One of these words is not filled in under another.
    if (heads.some(({ bbox }) => containsPoint(box, center(bbox)))) return null;
    for (const { text, bbox: head } of heads) {
      const [up, back] = [box.y - head.y - head.height, box.x - head.x - head.width];
      const letter = Math.min(box.height, 3 * head.height);
      const isOver = up > -0.5 * letter && up < UNDER * letter && head.y < box.y && head.x < box.x + box.width && back < 0;
      const beside = Math.min(head.y + head.height, box.y + box.height) - Math.max(head.y, box.y);
      const isBefore = back > -0.3 * head.height && beside > 0.5 * Math.min(head.height, box.height);
      if (!isOver && !isBefore) continue;
      const off = isOver ? Math.max(0, up) : block.width + back;
      if (!best || off < best.off) best = { text, off };
    }
    return best && best.text.replace(/\s*[:.：]$/u, '');
  };
}
