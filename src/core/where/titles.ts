import { center, containsPoint, unionRect, type Rect } from '../geometry';
import { grown, isLevel, middleOf, ringAround, spelled, type Drawing, type Line, type Word } from './drawing';

// The titles of the figures on a sheet: 「1階平面図」 under a plan,
// 「5 SECTION」 with its number in a circle. No one thing makes a text such a
// title. It says what figures are called, it is larger than the labels, a
// scale stands beside it, a line under it: the more of it, the surer.

export interface Title {
  /** With its number before it, and its second line. */
  name: string;
  /** The line that names it. */
  word: Word;
  /** That, its number, its scale and its second line. */
  boxes: Rect[];
  /** The line under it, or the box round it. */
  frame: Rect | null;
}

/** What a figure is called ends in this in Japanese and Chinese… */
const FIGURE =
  /(?:図|图|圖|断面|斷面|剖面|立面|側面|正面|背面|平面|大样|大樣|详图|矢視|展開|(?<=.)詳細)(?:\s*[([〔][^()]*[)\]〕])*\s*[-A-Z\d'○]{0,6}$/u;
/** …and has one of these words in English. */
const FIGURE_WORD = /\b(?:PLAN|SECTION|ELEVATION|DETAILS?|VIEW|DIAGRAM|LAYOUT|ISOMETRIC|SCHEMATIC|PROFILE)\b/iu;
/** What stands over notes, a table or a legend: titles too, but not of a figure. */
const HEADING = new RegExp(
  `(?:${[
    '凡例|注記|注意事項|特記事項|特記|備考|说明|說明|図例|图例|附注|注|表|一覧|リスト|明細',
    'NOTES?|LEGEND|KEY|SCHEDULE|LIST|TABLE|ABBREVIATIONS',
  ].join('|')})\\s*(?:\\([^()]*\\))?\\s*[:.]?$`,
  'iu',
);
/** It speaks of a figure, and is none. */
const REFERS = /参照|による|とする|以下|以上|示す|\bSEE\b|\bREFER\b|\bPER\b|见|按照|。|[,、;]$|\bTO\b.*\bBE\b/iu;

const RATIO = String.raw`1\s*[:/]\s*\d{1,5}(?:\.\d+)?`;
const NOT_TO_SCALE = String.raw`N\.?T\.?S\.?|NOT TO SCALE|NO SCALE|NONE|無|任意|NON`;
const SCALE = new RegExp(
  String.raw`^\(?\s*(?:(?:S(?:CALE)?|縮尺|尺度|比例)\s*[=:]?\s*(?:${RATIO}|\d+(?:\.\d+)?\s*:\s*\d+|\S.*=.*|${NOT_TO_SCALE})` +
    String.raw`|${NOT_TO_SCALE}|\d+(?:[ -]\d+/\d+|/\d+)?"\s*=\s*\d+'(?:\s*-?\s*0")?|${RATIO})\s*(?:\([^()]*\))?\s*\)?$`,
  'iu',
);
/** The scale a figure is drawn at: 1/50, SCALE: 1/4"=1'-0", N.T.S. */
export const isScale = (text: string): boolean => SCALE.test(text);
/** …and at the end of its title, in one with it. */
const SCALE_AFTER = /\s(?:S(?:CALE)?\s*[=:].*|1\s*[:/]\s*\d+)$/iu;

/** The number of a figure, when it is in no circle: (a), (1), (ア). */
const IN_BRACKETS = /^[(（](?:[A-Za-zア-ン]|\d{1,2})[)）]$/u;
/** The letters of a title stand no further apart than so many of them. */
const SET_APART = 2;
/** What a figure is numbered with, or begins with: 図2, 图 4-1, Fig. 3. */
const FIGURE_NUMBER = /^(?:図|图|圖|Fig(?:ure|\.)?)\s*[-‐–]?\s*(?:\d{1,2}[.-]){0,3}(\d{1,2})(?![\d.])\s*[:：.]?/iu;
/** Between a number and the name after it there are no more than so many letters. */
const APART = 3;
/** What follows the number of a figure in a text that speaks of it: 「図2に示す」, „Figure 3 shows". */
const GOES_ON = /^(?:[a-z]|\p{Script=Hiragana}|所示|中|为|为|是)/u;

/** A straight line along the sheet or down it. */
interface Rule {
  at: number;
  from: number;
  to: number;
}

function rulesOf(lines: readonly Line[]): { level: Rule[]; upright: Rule[] } {
  const [level, upright]: [Rule[], Rule[]] = [[], []];
  for (const { pts } of lines) {
    if (pts.length !== 4) continue;
    const [x0, y0, x1, y1] = pts as [number, number, number, number];
    const [dx, dy] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
    if (dy < 0.3 + 0.002 * dx && dx > 4) level.push({ at: (y0 + y1) / 2, from: Math.min(x0, x1), to: Math.max(x0, x1) });
    else if (dx < 0.3 + 0.002 * dy && dy > 4) upright.push({ at: (x0 + x1) / 2, from: Math.min(y0, y1), to: Math.max(y0, y1) });
  }
  return { level, upright };
}

const right = (box: Rect) => box.x + box.width;
const foot = (box: Rect) => box.y + box.height;

/**
 * Whether a text stands in a cell of a form: ruled on its four sides, and
 * nothing drawn in it. There it names the sheet; over or under a figure in
 * such a cell it is the title of that.
 */
function isInForm({ bbox: box, size }: Word, { level, upright }: ReturnType<typeof rulesOf>, lines: readonly Line[]): boolean {
  const beside = upright.filter((rule) => rule.from <= box.y + 0.3 * box.height && rule.to >= box.y + 0.7 * box.height);
  /** Where the next rules are: the last before one place, the first after another. */
  const nextTo = (rules: readonly Rule[], before: number, after: number) => {
    const all = rules.map(({ at }) => at);
    return [Math.max(...all.filter((at) => at < before)), Math.min(...all.filter((at) => at > after))] as const;
  };
  const [from, to] = nextTo(beside, box.x + 0.3 * size, right(box) - 0.3 * size);
  const over = level.filter((rule) => rule.from < from + 2 && rule.to > to - 2);
  const [top, end] = nextTo(over, box.y + 0.3 * box.height, foot(box) - 0.3 * box.height);
  if (![from, to, top, end].every(Number.isFinite)) return false;
  const own = grown(box, size);
  const isDrawn = (x: number, y: number) => x > from + 2 && x < to - 2 && y > top + 2 && y < end - 2 && !containsPoint(own, { x, y });
  return !lines.some(({ pts }) => {
    const [x0, y0, x1, y1] = [pts[0]!, pts[1]!, pts.at(-2)!, pts.at(-1)!];
    return isDrawn(x0, y0) || isDrawn(x1, y1) || isDrawn((x0 + x1) / 2, (y0 + y1) / 2);
  });
}

interface Candidate extends Title {
  /** How much speaks for it. */
  score: number;
  /** It says that it is a figure. */
  figure: boolean;
  heading: boolean;
  numbered: boolean;
  /** Something is against it that nothing outweighs. */
  barred: boolean;
}

/** What two texts have to be alike in to be titles of one kind: their size. */
const alike = (a: Word, b: Word) => Math.abs(a.size - b.size) < 0.03 * a.size;

/** The name that stands on the line of a number, after it. */
const nameAfter = ({ bbox: own, size }: Word, level: readonly Word[]): Word | undefined =>
  level
    .filter(({ bbox }) => Math.abs(foot(bbox) - foot(own)) < 0.3 * size && bbox.x > right(own) - 0.3 * size && bbox.x < right(own) + APART * size)
    .sort((a, b) => a.bbox.x - b.bbox.x || b.bbox.width - a.bbox.width)[0];

/**
 * The numbers of figures that stand by themselves, each in one with the name
 * after it: 「図4」 and 「平面図」. None where a text only speaks of the figure.
 */
function captionsOf(level: readonly Word[]): { word: Word | null; parts: Word[] }[] {
  return level.flatMap((number) => {
    if (FIGURE_NUMBER.exec(number.text)?.[0] !== number.text) return [];
    const name = nameAfter(number, level);
    if (!name) return [];
    const word = GOES_ON.test(name.text) ? null : { ...name, text: `${number.text} ${name.text}`, bbox: unionRect(number.bbox, name.bbox) };
    return [{ word, parts: [number, name] }];
  });
}

/** The second line of a title: right under it, of its size, begun or centred where it is. */
function secondLine(word: Word, words: readonly Word[]): Word | null {
  const { bbox, size } = word;
  return (
    words.find((other) => {
      const step = other.bbox.y - bbox.y;
      if (step < 0.6 * size || step > 1.9 * size || Math.abs(other.size - size) > 0.05 * size || isScale(other.text) || !/\p{L}{2}/u.test(other.text)) return false;
      return Math.abs(other.bbox.x - bbox.x) < 0.8 * size || Math.abs(other.bbox.x + other.bbox.width / 2 - bbox.x - bbox.width / 2) < 0.8 * size;
    }) ?? null
  );
}

/** The two lines of a title in one. */
const joined = (first: string, second: string) => `${first}${/^[^\x20-\x7e]/u.test(second) ? '' : ' '}${second}`;

/**
 * The titles of the figures on a sheet, from the top down: the texts that are
 * the most like one, and others that look the same. `isAside`: what is in the
 * title block names the sheet, not a figure on it.
 */
export function titlesOf({ words, lines }: Pick<Drawing, 'words' | 'lines'>, around: (box: Rect) => Line[], isAside: (box: Rect) => boolean = () => false): Title[] {
  const single = [...words.filter(isLevel), ...spelled(words, SET_APART)];
  const captions = captionsOf(single);
  const parts = new Set(captions.flatMap((caption) => caption.parts));
  const whole = new Set(captions.flatMap(({ word }) => (word ? [word] : [])));
  const level = [...single.filter((word) => !parts.has(word)), ...whole];
  const usual = middleOf(words.map(({ size }) => size));
  const all: Candidate[] = [];
  let rules: ReturnType<typeof rulesOf> | null = null;
  for (const word of level) {
    const { text, bbox: box, size } = word;
    if (text.length < 2 || text.length > 60 || size < 0.8 * usual || !/\p{L}{2}|\p{Script=Han}/u.test(text) || isAside(box)) continue;
    const refers = REFERS.test(text);
    const isFigure = () =>
      /^[\x20-\x7e]+$/u.test(text) ? FIGURE_WORD.test(text) && text.split(' ').length <= 9 : FIGURE.test(text.replace(SCALE_AFTER, ''));
    const figure = !refers && (whole.has(word) || isFigure());
    const heading = !refers && !figure && HEADING.test(text);
    let score = (figure || heading ? 2 : 0) + (size >= 1.6 * usual ? 2 : size >= 1.2 * usual ? 1 : 0);
    if (score === 0) continue;
    rules ??= rulesOf(lines);
    const after = SCALE_AFTER.exec(text);
    const scale = level.find(
      ({ text: other, bbox }) =>
        isScale(other) &&
        ((Math.abs(foot(bbox) - foot(box)) < 0.8 * size && bbox.x > box.x && bbox.x - right(box) < 8 * size) ||
          (bbox.y > box.y + 0.5 * size && bbox.y - foot(box) < 1.4 * size && bbox.x < right(box) && right(bbox) > box.x)),
    );
    if (scale || after) score += 2;

    // The line under it; or a box round it, which is its own if nothing but
    // its scale is in it and no other box goes on from it: else it is a cell.
    const covers = (rule: Rule) => rule.from <= box.x + 0.5 * size && rule.to >= right(box) - 0.5 * size;
    const under = rules.level
      .filter((rule) => rule.at > foot(box) - 0.25 * box.height && rule.at < foot(box) + 0.9 * size && covers(rule))
      .sort((a, b) => a.to - a.from - (b.to - b.from))[0];
    const over = under && rules.level.some((rule) => rule.at < box.y + 0.3 * box.height && rule.at > box.y - 1.2 * size && covers(rule));
    const side = (from: number, to: number) =>
      rules!.upright.some((rule) => rule.from <= box.y + 0.3 * box.height && rule.to >= box.y + 0.7 * box.height && rule.at > from && rule.at < to);
    let frame: Rect | null = null;
    let barred = refers;
    if (under && over && side(under.from - 1.5, box.x + 0.3 * size) && side(right(box) - 0.3 * size, under.to + 1.5)) {
      const others = level.filter(({ bbox }) => {
        const { y } = center(bbox);
        return bbox !== box && bbox.x >= under.from - 1 && right(bbox) <= under.to + 1 && y > box.y && y < foot(box);
      });
      const goesOn = rules.level.some((rule) => {
        const isAfter = Math.abs(rule.from - under.to) < 1.5 && rule.to > under.to + size;
        const isBefore = Math.abs(rule.to - under.from) < 1.5 && rule.from < under.from - size;
        return rule !== under && Math.abs(rule.at - under.at) < 1.5 && (isAfter || isBefore);
      });
      if (goesOn || others.some((other) => !isScale(other.text))) barred = true;
      else {
        score += 1;
        frame = { x: under.from, y: box.y - size, width: under.to - under.from, height: box.height + 2 * size };
      }
    } else if (under && under.to - under.from < 6 * box.width + 20 * size) {
      score += 1;
      frame = { x: under.from, y: under.at - 1, width: under.to - under.from, height: 2 };
    }
    if (figure && !frame && !barred) barred = isInForm(word, rules, lines);

    // Its number in a circle, to its left: alone in it, or over that of the
    // sheet it is found on.
    let number: { name: string; ring: Rect } | null = null;
    const before = level
      .filter((other) => {
        const { bbox } = other;
        if (other === word || !/^[A-Z]{0,2}\d{0,2}[A-Za-z]?$/u.test(other.text) || right(bbox) > box.x + 0.5 * size) return false;
        // Right beside it, or where the line under it begins.
        const isBeside = box.x - right(bbox) < 4 * size || (frame?.height === 2 && Math.abs(center(bbox).x - frame.x) < 4 * size);
        return isBeside && bbox.y < foot(box) + size && foot(bbox) > box.y - 1.5 * size;
      })
      .sort((a, b) => right(b.bbox) - right(a.bbox));
    for (const other of before) {
      const { bbox } = other;
      const isFar = box.x - right(bbox) >= 4 * size;
      const near = around(grown(bbox, 5 * other.size));
      for (const down of [0, 0.5, 0.8, 1.1, -0.5, -0.8, -1.1]) {
        const at = { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 + down * other.size };
        const r = ringAround(at, near, [0.7 * other.size, 3.2 * other.size]);
        // The line goes right to the middle of the one at its end.
        if (r === null || (isFar && Math.abs(at.y - frame!.y) > 0.6 * size)) continue;
        number = { name: other.text, ring: { x: at.x - r, y: at.y - r, width: 2 * r, height: 2 * r } };
        break;
      }
      if (number) break;
    }
    const numbered = number !== null;
    if (numbered) score += 2;
    // …or in brackets: 「(a) 構成図」. That makes it no title yet: so are the clauses of a note.
    const mark = level.find(({ text: other, bbox }) => {
      const isBefore = right(bbox) < box.x + 0.3 * size && box.x - right(bbox) < 3 * size;
      return isBefore && Math.abs(foot(bbox) - foot(box)) < 0.3 * size && IN_BRACKETS.test(other);
    });
    number ??= mark ? { name: mark.text, ring: mark.bbox } : null;

    // One of the lines of a note.
    const fellows = level.filter(({ text: other, bbox, size: its }) => {
      const step = Math.abs(bbox.y - box.y);
      const isNext = step < 2.2 * size && step > 0.5 * size && Math.abs(bbox.x - box.x) < 0.6 * size;
      return isNext && bbox !== box && other.length > 6 && Math.abs(its - size) < 0.05 * size && !isScale(other);
    }).length;
    if (fellows > 0) score -= 1;
    all.push({
      name: `${number ? `${number.name} ` : ''}${after ? text.slice(0, after.index).trim() : text}`,
      word,
      boxes: [box, ...(scale ? [scale.bbox] : []), ...(number ? [number.ring] : [])],
      frame,
      score,
      figure,
      heading,
      numbered,
      barred: barred || fellows > 1,
    });
  }

  const free = all.filter(({ barred }) => !barred);
  const figures = free.filter(({ figure, score }) => figure && score >= 2);
  const best = Math.max(...figures.map(({ score }) => score));
  const surest = figures.filter(({ score }) => score >= Math.max(2, best - 1));
  const isAlso = ({ figure, score, heading, numbered }: Candidate) => (figure ? score >= 2 : score >= 3 && (!heading || numbered));
  const chosen = free.filter((one) => surest.includes(one) || (isAlso(one) && surest.some(({ word }) => alike(word, one.word))));
  // The second line of a title goes with the first.
  const isUnder = ({ bbox: a, size }: Word, { bbox: b }: Word) => b.y < a.y && a.y - b.y < 2 * size && a.x <= right(b) && b.x <= right(a);
  const firsts = chosen.filter(({ word }) => !chosen.some(({ word: other }) => other !== word && alike(other, word) && isUnder(word, other)));
  return firsts.map(({ name, word, boxes, frame }) => {
    const second = secondLine(word, level);
    if (!second) return { name, word, boxes, frame };
    return { name: joined(name, second.text), word, boxes: [...boxes, second.bbox], frame };
  });
}

/** What the figures of a page are numbered with: (a), (1), (ア), 図2, Fig. 3. The number is what the bracket holds, or the last figure. */
const NUMBERED: readonly RegExp[] = [
  /^[(（]\s*([a-z])\s*[)）]/u,
  /^[(（]\s*([A-Z])\s*[)）]/u,
  /^[(（]\s*(\d{1,2})\s*[)）]/u,
  /^[(（]\s*([ア-ン])\s*[)）]/u,
  FIGURE_NUMBER,
];
/** …and headings besides, which are none of a figure: 「2. 配当の状況」. */
const HEADING_NUMBER = /^(\d{1,2})\s*[.．、](?!\d)/u;
const KANA = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ';
const countOf = (mark: string) => (/^\d/u.test(mark) ? Number(mark) : KANA.includes(mark) ? KANA.indexOf(mark) + 1 : mark.toLowerCase().charCodeAt(0) - 96);
/** The name after a number is no longer than so many letters, a Han letter counted twice. */
const LONGEST = 80;

/**
 * Titles that are none by what they say, but by their numbers, which go on
 * from one to the next: 「(a) 注油逆止弁」, 「(b) 注油口金具」. Every such series of
 * a page, the one that goes over most of it first: inside of (a) there may be
 * a (1) and a (2).
 */
export function seriesOf(words: readonly Word[]): Title[][] {
  const level = words.filter(isLevel);
  const unnumbered = level.filter(({ text }) => !NUMBERED.some((pattern) => pattern.test(text)));
  return NUMBERED.flatMap((pattern) => {
    const found = level.flatMap((word) => {
      const [mark, number] = pattern.exec(word.text) ?? [];
      if (!mark) return [];
      const own = word.text.slice(mark.length).trim();
      const next = own ? undefined : nameAfter(word, level);
      const first = own || next?.text || '';
      const length = [...first].reduce((sum, letter) => sum + (letter > '\u2e80' ? 2 : 1), 0);
      const isSaid = /。|参照|による|とする|すること$|\bSEE\b/iu.test(first) || (pattern === FIGURE_NUMBER && GOES_ON.test(first));
      const isTitle = /\p{L}{2}/u.test(first) && length <= LONGEST && !isSaid;
      // What is said under a figure may go on for lines: then its number is its name.
      const second = pattern === FIGURE_NUMBER ? secondLine(next ?? word, unnumbered) : null;
      const isLong = second !== null && secondLine(second, unnumbered) !== null;
      const name = isLong ? mark.replace(/[:：.]?\s*$/u, '') : `${mark.trim()} ${second ? joined(first, second.text) : first}`;
      const title: Title = { name, word, boxes: [word, next, second].flatMap((one) => (one ? [one.bbox] : [])), frame: null };
      return [{ count: countOf(number!), isTitle, title }];
    });
    found.sort((a, b) => a.count - b.count);
    // Every number once, from the first there is on, which may go on from the
    // page before; all in one size, and none of them that is no title.
    const isInTurn = found.every(({ count, title }, n) => count === found[0]!.count + n && alike(title.word, found[0]!.title.word));
    return found.length > 1 && isInTurn && found.every(({ isTitle }) => isTitle) ? [found.map(({ title }) => title)] : [];
  }).sort((a, b) => {
    const extent = (titles: readonly Title[]) => {
      const [xs, ys] = [titles.map(({ word }) => word.bbox.x), titles.map(({ word }) => word.bbox.y)];
      return Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys);
    };
    return extent(b) - extent(a);
  });
}

/**
 * How far down the last of a series of titles goes: to the heading under them
 * that goes on from one over them all, as 「2. 配当の状況」 does after
 * 「(3) 資金の状況」. One that is the first of its kind begins in the last of them.
 * Or to a text that says something of another one of them: it is for them all.
 */
export function endOf(series: readonly Title[], words: readonly Word[]): number {
  const own = NUMBERED.find((pattern) => pattern.test(series[0]!.word.text));
  const others = [...NUMBERED.slice(0, -1), HEADING_NUMBER].filter((pattern) => pattern !== own);
  const boxes = series.map(({ word }) => word.bbox);
  const { size } = series[0]!.word;
  const [edge, under] = [Math.min(...boxes.map(({ x }) => x)) + 0.5 * size, Math.max(...boxes.map(foot))];
  const names = series.slice(0, -1).map(({ name }) => name.replace(own ?? '', '').trim());
  const saysOf = (text: string) => names.some((name) => name.length > 1 && text.startsWith(name) && /^\s*[:：はの]/u.test(text.slice(name.length)));
  const level = words.filter(isLevel);
  const [first] = level
    .flatMap((word) => {
      const { bbox, text } = word;
      if (bbox.y < under) return [];
      if (saysOf(text)) return [{ top: bbox.y, isFirst: false }];
      if (bbox.x > edge || word.size < 0.95 * size) return [];
      const [mark, number] = others.map((pattern) => pattern.exec(text)).find((one) => one !== null) ?? [];
      // 「イ」 with no 「ア」 over it is the first in the other order there is (イ, ロ, ハ).
      return mark && (text.length > mark.length || nameAfter(word, level)) ? [{ top: bbox.y, isFirst: number === 'イ' || countOf(number!) === 1 }] : [];
    })
    .sort((a, b) => a.top - b.top);
  return first && !first.isFirst ? first.top : Infinity;
}
