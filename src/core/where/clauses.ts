import { center, containsPoint, unionRect, type Rect } from '../geometry';
import { Grid } from '../planar';
import { grown, isLevel, middleOf, type Line, type Word } from './drawing';
import { isScale } from './titles';

// The notes of a sheet, a column of them beside the drawing or a sheet full of
// them. There a place is told by the heading it is under and the number of the
// clause it is in, as one is told where to read: CONCRETE 5; 三、地面工程 3.1.

/** What a place in the notes is under; nothing of both where there is no heading over it. */
export interface Clause {
  section?: string;
  clause?: string;
  /** The heading is over a few lines that are not numbered: it may as well be a room, with what is said of it. */
  isName?: true;
  /** The sheet has several notes with this heading, or it is only one letter (「注」): where that of this one stands. */
  among?: Rect;
  /** It has several. */
  isShared?: true;
}

/** A line of text, its number apart. */
interface TextLine {
  box: Rect;
  size: number;
  /** How large it is, is only known by what is noted of it: a bracket in it makes it larger. */
  isNoted: boolean;
  /** It is what a figure is called, or a line of that. */
  isName: boolean;
  text: string;
  number: string;
  /** Of its number; -1 where it has none. */
  rank: number;
  /** What it says after its number. */
  said: string;
  /** The heading that stands before it on its line: 「注」 before 「(1) …」, NOTES: before 1. */
  heading?: TextLine;
}

/** What follows a figure is what it counts or measures (「4.5寸勾配」, 「2階」), and it is no number of a clause. */
const COUNTED = '寸尺倍割階层層本枚個个点點年月日時时万千百坪帖畳間间号號級级種种次回台箇米厘毫度分元円以程項项面辺边室戸户人名段';
/** Numbers of clauses, and of what is over them: one that ranks higher is no clause of a lower one. */
const NUMBERS: readonly [pattern: RegExp, rank: number][] = [
  [/^第\s*[\d一二三四五六七八九十]+\s*[章編篇部節节]/u, 5],
  [/^(?:SECTION|DIVISION|CHAPTER|PART)\s+(?:[A-Z]|\d[\d .-]*?)\s*[:.–—-](?=\s|$)/iu, 5],
  [/^[一二三四五六七八九十]{1,3}(?:[、.．]|(?=\s|$))/u, 4],
  [/^(?:[A-Z]|[IVX]{1,4})[.、)](?=\s|$|\p{Script=Han})/u, 3],
  [new RegExp(`^\\d{1,2}(?:[-.]\\d{1,2}){1,3}(?:[.、)]|(?=\\s*(?![${COUNTED}])[\\p{Script=Han}\\p{Script=Katakana}\\p{Script=Hiragana}《「]|\\s|$))`, 'u'), 1.5],
  [/^\d{1,2}(?:[.、)]|(?=\s\p{L}{2}|$))(?!\d)/u, 2],
  [/^(?:[(（][\d一二三四五六七八九十a-zA-Zア-ン]{1,2}[)）]|[①-⑳])/u, 1],
  [/^[a-zア-ン][.、)](?=\s|$)/u, 0],
];

function numbered(text: string): Pick<TextLine, 'number' | 'rank' | 'said'> {
  for (const [pattern, rank] of NUMBERS) {
    const number = pattern.exec(text)?.[0];
    if (number) return { number, rank, said: text.slice(number.length).trim() };
  }
  return { number: '', rank: -1, said: text };
}

/** Between a number and what it is the number of, no more than so many letters… */
const APART = 2.6;
/** …and between two words of one line, no more than so many. */
const SPACE = 1.3;
/** Of one line of a note and the next, the larger letters are no more than so many times the others; the heading is one of the lines. */
const ALIKE = 2;
/** From one line of a note to the next, no more than so many letters; a heading stands a little further off. */
const STEP = 3;
/** So many lines under one another are notes. */
const LEAST = 3;
/** …without a heading only if they stand no further apart than so many letters, and begin no further out or in than so many. */
const CLOSE = 2.3;
const INDENT = 3;
/** …and one of them is a sentence, or longer than so many: a name is not, nor what stands on a drawing beside a thing. */
const LONG = 15;
/** A guard: no column has more lines. */
const MANY = 400;

/** What notes are headed with in many drawings: they are notes whatever number they begin with, as where they go on from another sheet. */
const NOTES = new RegExp(
  `^(?:${[
    '(?!(?:see|refer|ref|per|as|same|unless|follow)\\b)[\\p{L}&/ ]{0,24}\\bnotes?(?:\\s*\\(?cont[\\p{L}.\'’]*\\)?)?',
    '[【<＜〈]?(?:一般|共通|設計|構造|図面)?(?:特記事項|特記|注記|注意事項|備考|注)[】>＞〉]?',
    '(?:设计|结构|施工|图纸)?(?:总说明|说明|附注|备注|注)|技术要求',
  ].join('|')})\\s*[:：]?$`,
  'iu',
);
/** …and what they begin with where the heading stands on the line of the first one, and is one text with it. */
const NOTES_BEFORE =
  /^(?:NOTES?\s*[:：]|(?:特記事項|特記|注記|注意事項|備考|说明|附注|备注|注)(?:\s*[:：]|(?=\s|[(（]|\d{1,2}[)）.．、])))\s*(?=\S)/iu;
/** The heading stands no further before that line than so many letters. */
const BEFORE = 4;
/** A heading is so much larger than what is under it, if it is; as far as that is known. */
const LARGER = 1.08;
const LARGER_NOTED = 1.35;
/** It is no longer than this, a Han letter counted twice, or half as much again for a chapter; and no sentence, nor how something is made. */
const LONGEST = 40;
const NO_HEADING = /["'”’″′=@±]|\d\s*[/×xX*]\s*\d|[。、,;；.]$|[はをが]|による|参照/u;

/** A heading set in brackets: 【天井の高さ】. */
const isMark = (text: string) => /^【.+】$/u.test(text);

/** The texts of a sheet put together to lines: a number that stands apart with the text after it, and what is only a space apart. */
function linesOf(words: readonly Word[], names: ReadonlySet<Word>): TextLine[] {
  const usual = Math.max(1, middleOf(words.map(({ size }) => size)));
  const grid = new Grid<Word>(6 * usual);
  for (const word of words) grid.insert(word.bbox, word);
  const isNumber = ({ text }: Word) => {
    const { number, said } = numbered(text.replace(NOTES_BEFORE, ''));
    return number !== '' && said === '';
  };
  /** Whether another text begins where this one does, on a line close over it or under it: it is the first of a column. */
  const beginsColumn = ({ bbox: { x, y, height }, size }: Word) =>
    grid.query({ x, y: y - STEP * size, width: 0, height: height + 2 * STEP * size }).some(({ bbox: other }) => {
      const step = Math.abs(other.y - y);
      return Math.abs(other.x - x) < 0.3 * size && step > 0.6 * size && step < STEP * size;
    });
  const next = new Map<Word, Word>();
  const isNext = new Set<Word>();
  for (const word of [...words].sort((a, b) => a.bbox.x - b.bbox.x)) {
    const { bbox: box, size } = word;
    const [end, foot, apart] = [box.x + box.width, box.y + box.height, isNumber(word) ? APART : SPACE];
    let after: Word | null = null;
    for (const other of grid.query({ x: end - 0.3 * size, y: box.y, width: (apart + 0.3) * size, height: box.height })) {
      const gap = other.bbox.x - end;
      if (other === word || gap < -0.3 * size || gap > apart * size || Math.abs(other.bbox.y + other.bbox.height - foot) > 0.3 * size) continue;
      if (!after || other.bbox.x < after.bbox.x) after = other;
    }
    if (!after || isNext.has(after) || numbered(after.text).number !== '' || (!isNumber(word) && beginsColumn(after))) continue;
    next.set(word, after);
    isNext.add(after);
  }
  return words
    .filter((word) => !isNext.has(word))
    .map((first) => {
      const all = [first];
      for (let one = next.get(first); one && all.length < MANY; one = next.get(one)) all.push(one);
      return all;
    })
    .flatMap((all) => {
      const lineOf = (some: readonly Word[], box = some.map(({ bbox }) => bbox).reduce(unionRect), text = some.map((word) => word.text).join(' ')): TextLine => {
        const said = text.replace(/(?<=^\S{1,4}[、．])\s+/u, '');
        const [isNoted, isName] = [some.some((word) => word.noted), some.some((word) => names.has(word))];
        return { box, size: (some[1] ?? some[0]!).size, isNoted, isName, text: said, ...numbered(said) };
      };
      // 「注: 1. …」 is a heading and the first line under it.
      const [first, ...rest] = all as [Word, ...Word[]];
      if (rest.length > 0 && NOTES.test(first.text)) {
        const heading = lineOf([first]);
        return [heading, { ...lineOf(rest), heading }];
      }
      const before = NOTES_BEFORE.exec(first.text)?.[0];
      if (!before) return [lineOf(all)];
      const { x, y, width, height } = first.bbox;
      const share = (before.length / first.text.length) * width;
      const heading = lineOf([first], { x, y, width: share, height }, before.trim());
      const after = { ...first, text: first.text.slice(before.length), bbox: { x: x + share, y, width: width - share, height } };
      return [heading, { ...lineOf([after, ...rest]), heading }];
    });
}

/**
 * Reads the notes of a sheet, and tells of a place in them what it is under;
 * null for a place that is in none. `around`: the lines drawn on the sheet;
 * `names`: what its figures are called, which is not in the notes over it.
 */
export function clausesOf(words: readonly Word[], around: (box: Rect) => readonly Line[], names: ReadonlySet<Word> = new Set()): (box: Rect) => Clause | null {
  let grid: Grid<TextLine> | null = null;
  let all: TextLine[] = [];
  const known = new Map<TextLine, 'sure' | 'maybe' | null>();
  /** Of a heading that stands before the first line of its notes, that line. */
  const led = new Map<TextLine, TextLine>();
  const lines = () => {
    if (grid) return grid;
    all = linesOf(words.filter(isLevel), names);
    grid = new Grid<TextLine>(10 * Math.max(1, middleOf(all.map(({ size }) => size))));
    for (const line of all) grid.insert(line.box, line);
    // A heading that stands apart before the first line of its notes.
    for (const heading of all) {
      const { box, size, text } = heading;
      if (!NOTES.test(text) || all.some((line) => line.heading === heading)) continue;
      const end = box.x + box.width;
      const isOnLine = ({ box: other }: TextLine) => Math.abs(other.y + other.height - box.y - box.height) < 0.3 * size;
      const first = grid
        .query({ ...box, x: end, width: BEFORE * size })
        .filter((line) => line !== heading && line.rank >= 0 && line.box.x >= end && line.box.x < end + BEFORE * size && isOnLine(line))
        .sort((a, b) => a.box.x - b.box.x)[0];
      if (first) first.heading = heading;
    }
    for (const line of all) {
      if (!line.heading) continue;
      known.set(line.heading, 'sure');
      led.set(line.heading, line);
    }
    return grid;
  };
  /** The next line over a line, or under it, in its column; not a heading that stands before one. */
  const beside = ({ box, size }: TextLine, way: 1 | -1): TextLine | null => {
    let best: { line: TextLine; step: number; shared: number } | null = null;
    for (const line of lines().query({ ...box, y: way === 1 ? box.y : box.y - STEP * size, height: box.height + STEP * size })) {
      const step = way * (line.box.y - box.y);
      const shared = Math.min(line.box.x + line.box.width, box.x + box.width) - Math.max(line.box.x, box.x);
      if (step < 0.6 * size || step > STEP * size || shared <= 0 || Math.max(line.size, size) > ALIKE * Math.min(line.size, size)) continue;
      // Of two beside each other the one that is over more of it.
      if (!best || step < best.step - 0.3 * size || (step < best.step + 0.3 * size && shared > best.shared)) best = { line, step, shared };
    }
    return best && ((way === -1 && led.get(best.line)) || best.line);
  };
  /** Whether a line only goes on with what the one over it says. */
  const goesOn = (line: TextLine) => {
    const over = beside(line, -1);
    return over !== null && line.box.y - over.box.y < 1.7 * line.size && Math.abs(over.size - line.size) < 0.25 * line.size;
  };
  const isUnderlined = ({ box, size }: TextLine) => {
    const strip = { x: box.x, y: box.y + box.height - 0.2 * size, width: box.width, height: 0.6 * size };
    return around(strip).some(({ pts }) => {
      const [from, to, y] = [Math.min(pts[0]!, pts[2]!), Math.max(pts[0]!, pts[2]!), pts[1]!];
      const isInStrip = pts.length === 4 && Math.abs(y - pts[3]!) < 0.05 * size && y > strip.y && y < strip.y + strip.height;
      return isInStrip && Math.max(Math.abs(from - box.x), Math.abs(to - box.x - box.width)) < 0.15 * box.width;
    });
  };

  /**
   * Whether a line is a heading. It is, if it ranks over the numbers of what
   * is under it (「三、」 over 「3.1」), or stands without a number over the first
   * of them (NOTES over 1.), or is larger, or underlined, and has a column of
   * lines under it. Not so sure is 「2.」 over 「a.」, 「2.2.8」 over 「(1)」: that
   * may be a clause, too, and one that is sure goes before it.
   */
  const headingOf = (line: TextLine): 'sure' | 'maybe' | null => {
    const had = known.get(line);
    if (had !== undefined) return had;
    const under: TextLine[] = [];
    for (let next = beside(line, 1); next && under.length < LEAST; next = beside(next, 1)) under.push(next);
    const kind = (() => {
      const { said, rank, size, isNoted, box } = line;
      const first = under[0];
      if (!first || (first.box.x < box.x - 4 * size && first.box.x + first.box.width < box.x + box.width)) return null;
      if (NOTES.test(said)) return 'sure';
      const long = [...said].reduce((sum, letter) => sum + (/[\u3000-\u9fff]/u.test(letter) ? 2 : 1), 0);
      if (!/\p{L}{2}/u.test(said) || /^[(（]/u.test(said) || long > (rank > 4 ? 1.5 : 1) * LONGEST || NO_HEADING.test(said) || isScale(said)) return null;
      const isOver = under.some((one) => one.rank >= 0 && one.rank < rank) && !under.some((one) => one.rank > rank);
      if (isOver && rank > 2) return 'sure';
      const isFirst = /^[(（]?(?:1|一|a|A|ア|①)(?!\d)/u.test(first.number) || /[-.]1(?!\d)/u.test(first.number);
      if (rank < 0 && (isFirst || isMark(said)) && !goesOn(line)) return 'sure';
      const isMarked = size > (isNoted || first.isNoted ? LARGER_NOTED : LARGER) * first.size || (isUnderlined(line) && !isUnderlined(first));
      // Words, that is: under the head of a table there are figures.
      const isColumn =
        under.length === LEAST &&
        under.every((one) => /\p{L}{2}/u.test(one.text) && Math.abs(one.box.x - first.box.x) < 0.5 * size && Math.abs(one.size - first.size) < 0.1 * first.size);
      if (isMarked && ((first.rank >= 0 && first.said !== '') || isColumn)) return 'sure';
      return isOver && rank > 1 ? 'maybe' : null;
    })();
    known.set(line, kind);
    return kind;
  };

  const lineAt = (box: Rect) => {
    const at = center(box);
    return lines().query(grown(box, 1)).find((line) => containsPoint(line.box, at, 0.3 * line.size)) ?? null;
  };
  const nameOf = (heading: TextLine) => heading.text.replace(/\s*[:：]$/u, '');
  const sectionOf = (heading: TextLine, count = LEAST): Clause & { section: string } => {
    const section = nameOf(heading);
    const isShared = all.some((line) => line !== heading && nameOf(line) === section && headingOf(line) === 'sure');
    if (isShared) return { section, among: heading.box, isShared };
    return [...section].length > 1 && count >= LEAST ? { section } : { section, among: heading.box };
  };
  /**
   * Whether lines go on with the note that `first` begins, on the line of its
   * heading: they are set in as far as it is, or as its numbers, which may go
   * on right under the heading. What stands further out is of something else.
   */
  const goesWith = (first: TextLine, lines: readonly TextLine[]): boolean => {
    let left = first.box.x;
    return lines.every((line) => {
      const slack = 0.7 * line.size;
      if (line.box.x > left - slack) return true;
      if (first.rank < 0 || line.rank !== first.rank || line.box.x < first.heading!.box.x - slack) return false;
      left = line.box.x;
      return true;
    });
  };
  /** Whether a line is one of a text: enough of them close under one another, not all of them short. Labels may stand under one another, too. */
  const isInText = (own: TextLine): boolean => {
    const text = [own];
    for (const way of [-1, 1] as const) {
      for (let line = own, next = beside(line, way), steps = 1; next && steps < LEAST; line = next, next = beside(line, way), steps++) {
        if (Math.abs(next.box.y - line.box.y) > CLOSE * line.size || Math.abs(next.box.x - line.box.x) > INDENT * line.size) break;
        text.push(next);
      }
    }
    return text.length >= LEAST && text.some(({ box, size, text: said }) => box.width > LONG * size || said.endsWith('。'));
  };
  const under = (own: TextLine): Clause | null => {
    const isEnd = (line: TextLine) => line.isName && headingOf(line) !== 'sure';
    if (isEnd(own)) return null;
    const over: TextLine[] = [];
    let before = own.heading;
    for (let line = before ? null : beside(own, -1); line && !isEnd(line) && over.length < MANY; line = before ? null : beside(line, -1)) {
      if (line.heading && goesWith(line, [own, ...over].reverse())) before = line.heading;
      over.push(line);
    }
    let count = 1 + over.length;
    for (let line = beside(own, 1); line && !isEnd(line) && count < LEAST; line = beside(line, 1)) count++;
    if (count < LEAST && !before) return null;
    if (headingOf(own) === 'sure') return {};

    // A figure alone is the number of the page, or one of a drawing.
    const isClause = ({ number, said }: TextLine) => number !== '' && said !== '';
    let clause: TextLine | null = isClause(own) ? own : null;
    let heading: { line: TextLine; clause: TextLine | null } | null = null;
    for (const line of over) {
      const kind = headingOf(line);
      if (kind && (line.rank < 0 || !clause || line.rank > clause.rank)) {
        heading ??= { line, clause };
        if (kind === 'sure') {
          heading = { line, clause };
          break;
        }
      }
      if (isClause(line) && line.rank > (clause?.rank ?? -1)) clause = line;
    }
    if (before && (!heading || headingOf(heading.line) !== 'sure')) heading = { line: before, clause };
    if (!heading) return isInText(own) ? {} : null;
    const inIt = heading.clause?.number.replace(/[.、．]$|(?<=^[^(（]*)[)）]$/u, '');
    const named = sectionOf(heading.line, count);
    if (inIt) return { ...named, clause: inIt };
    return heading.line.rank < 0 && !NOTES.test(named.section) && !isMark(named.section) ? { ...named, isName: true } : named;
  };

  return (place) => {
    const area = grown(place, 1);
    const middle = place.x + place.width / 2;
    const inside = lines()
      .query(place)
      .filter(({ box }) => containsPoint(area, { x: Math.max(box.x, Math.min(middle, box.x + box.width)), y: box.y + box.height / 2 }));
    // A small figure set higher or lower, as in m², is of the line beside it.
    const largest = inside.reduce((most, { size }) => Math.max(most, size), 0);
    const over = inside.filter((line) => line.size > 0.75 * largest && !inside.some(({ heading }) => heading === line));
    if (over.length < 2) {
      const own = over[0] ?? lineAt(place);
      return own && under(own);
    }
    // Several lines, as of a part that moved or of numbers that all changed: what all of them are under, a heading under itself.
    const told = over.map((line): Clause | null => (headingOf(line) === 'sure' ? sectionOf(line) : under(line)));
    const first = told[0]!;
    if (told.some((one) => one === null)) return null;
    if (told.some((one) => one!.section !== first!.section)) return {};
    if (told.every((one) => one!.clause === first!.clause)) return told.find((one) => !one!.isName) ?? first;
    const { section, among, isShared } = first!;
    return section ? { section, ...(among ? { among } : {}), ...(isShared ? { isShared } : {}) } : {};
  };
}
