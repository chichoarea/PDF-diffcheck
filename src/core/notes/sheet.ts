import type { RawText } from '../engine';
import { widthOf } from '../flow/runs';
import { spansOf } from '../flow/stream';
import { textOf } from '../flow/tokens';
import type { FlowChange } from '../flow/changes';
import { center, containsPoint, distance, intersectionArea, unionRect, type Point, type Rect } from '../geometry';
import { normalizeString, normalizeTexts } from '../normalize';
import type { PipelineParams } from '../params';
import { readingOrder } from '../reading';
import { applyRegistration, meanScale, registerRect, type Registration } from '../registration';
import type { ChangePart, PageSpan } from '../report';
import type { Both, Sheet, SheetItem } from '../tables/sheet';
import type { ToldText, Underlined } from '../underline';
import { ONE_PLACE, blocksOf, extentOf, isNote, labelsOf, piecesOf, type Piece } from './lines';
import { compareNoteTexts, noteText, type NoteText } from './match';
import { isOneChange, numberedAnew } from './numbers';
import { rulesOf, type Rules } from './rules';

// The notes of two sheets, page against page. Text on a sheet is compared
// where it lies; a note over several lines is not: with a word more in it, or
// set a little wider, each of its lines says something else, and where the
// line before it was stands another. Notes are compared by what they say, as
// the text of a document is, and told by what was put in, taken out or changed
// in them; that they are broken otherwise or stand elsewhere is said once.
// Notes that are the same where they were are left to be compared by place.

type Side = 'old' | 'new';

export interface NotesOutcome {
  items: SheetItem[];
  /** The text compared here, which is not compared by its place. */
  aside: Both<ReadonlySet<RawText>>;
  /** Where the sheets differ for what is told here, on the new sheet. */
  rects: Rect[];
  /** Lines that are the same in their place: where each was (on the new sheet) and is. */
  same: [Rect, Rect][];
  /** What is told of, for the lines drawn under it (on the new sheet). */
  told: ToldText;
  /** Where the new sheet has notes, the same as before or not. */
  places: Rect[];
}

/** The outcome, as it is put together. */
interface Told extends Omit<NotesOutcome, 'aside' | 'told' | 'places'> {
  told: { old: Underlined[]; new: Underlined[]; moved: [Underlined, Underlined][] };
}

const boxOf = (raws: readonly { bbox: Rect }[]): Rect => raws.map((raw) => raw.bbox).reduce(unionRect);

/** What a line says, its number and its spaces aside. */
const wordsOf = (piece: Piece) => piece.text.slice(piece.number.length).replace(/\s+/gu, '');

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

/** Every so many letters in a row of a text. */
function grams(text: string, length: number): string[] {
  const letters = [...text];
  return Array.from({ length: Math.max(0, letters.length - length + 1) }, (_, at) => letters.slice(at, at + length).join(''));
}

/** Two letters in a row tell little, six which sentence it is. */
const PAIR = 2;
const TELLING = 6;

/** Some texts, blank where one of the others says the same, so many letters in a row; as often as it does. */
function without(texts: readonly string[], others: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const gram of others.flatMap((text) => grams(text, TELLING))) left.set(gram, (left.get(gram) ?? 0) + 1);
  return texts.map((text) => {
    const letters = [...text];
    grams(text, TELLING).forEach((gram, at) => {
      const count = left.get(gram) ?? 0;
      if (count === 0) return;
      left.set(gram, count - 1);
      letters.fill(' ', at, at + TELLING);
    });
    return letters.join('');
  });
}

/** How much two texts have in common, letter by letter: 1 if they say the same. */
function likeness(one: string, other: string): number {
  const [a, b] = [new Set(grams(one, PAIR)), new Set(grams(other, PAIR))];
  let both = 0;
  for (const gram of a) if (b.has(gram)) both++;
  return a.size + b.size === 0 ? Number(one === other) : (2 * both) / (a.size + b.size);
}

/** How far two boxes are from one another. */
const gapOf = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width), Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height));

/** A label goes over so many lines at most, and the same one stands so many times on a sheet: a guard, no more. */
const LABEL_LINES = 5;
const MANY = 40_000;

/** Which text of the one sheet stands on the other as it was: what it says, where, and how it looks. */
function settledTexts(older: readonly RawText[], newer: readonly RawText[], registration: Registration, params: PipelineParams): Both<Map<RawText, RawText>> {
  const { positionTolerance, sizeTolerance, angleTolerance } = params.text;
  const scale = meanScale(registration);
  const cell = 2 * positionTolerance;
  const keyAt = (text: string, x: number, y: number) => `${x} ${y} ${text}`;
  const places = new Map<string, RawText[]>();
  for (const raw of newer) push(places, keyAt(normalizeString(raw.str), Math.floor(raw.x / cell), Math.floor(raw.y / cell)), raw);
  const sameSize = (a: number, b: number) => Math.abs(a - b) <= sizeTolerance * Math.max(a, b);
  const found = { old: new Map<RawText, RawText>(), new: new Map<RawText, RawText>() };
  for (const raw of older) {
    const text = normalizeString(raw.str);
    for (const at of [applyRegistration(registration, raw), raw] as Point[]) {
      const [cx, cy] = [Math.floor(at.x / cell), Math.floor(at.y / cell)];
      const near = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => places.get(keyAt(text, cx + dx, cy + dy)) ?? []));
      const one = near.find(
        (other) =>
          !found.new.has(other) &&
          distance(at, other) <= positionTolerance &&
          Math.abs(raw.angle - other.angle) <= angleTolerance &&
          (sameSize(raw.size * scale, other.size) || sameSize(raw.size, other.size)),
      );
      if (!one) continue;
      found.old.set(raw, one);
      found.new.set(one, raw);
      break;
    }
  }
  return found;
}

/** The lines of a sheet, and which of them are a note. */
interface Read {
  rules: Rules;
  pieces: Piece[];
  pieceOf: Map<RawText, Piece>;
  /** The lines a line stands among, itself with them. */
  blockOf: Map<Piece, Piece[]>;
  noteOf: Map<Piece, Piece[]>;
}

function readNotes({ page, texts, strokes }: Pick<Sheet, 'page' | 'texts' | 'strokes'>, params: PipelineParams): Read {
  const rules = rulesOf(strokes, params.tables.straight);
  const pieces = piecesOf(texts, page, params.notes, rules);
  const blocks = blocksOf(pieces, params.notes, rules);
  const linesOf = (some: readonly Piece[][]) => new Map(some.flatMap((block) => block.map((piece) => [piece, block] as const)));
  return {
    rules,
    pieces,
    pieceOf: new Map(pieces.flatMap((piece) => piece.raws.map((raw) => [raw, piece] as const))),
    blockOf: linesOf(blocks),
    noteOf: linesOf(blocks.filter((block) => isNote(block, params.notes))),
  };
}

/**
 * The lines to compare by what they say: those of the notes that are not all
 * as they were; and, on either sheet, the lines that are no note there but
 * have what a note of the other one says. (A note of two lines is one of one
 * line if the sheet has room for it; a line stands a little too far off.)
 */
function linesToCompare(
  read: Both<Read>,
  settled: Both<Map<RawText, RawText>>,
  registration: Registration,
  params: PipelineParams,
): Both<Set<Piece>> {
  const { maxStep, minSame, minAlike, minNumbered, alike } = params.notes;
  const taken = { old: new Set<Piece>(), new: new Set<Piece>() };
  const waiting: [Side, Piece][] = [];
  const isSettled = (side: Side, piece: Piece) => piece.raws.every((raw) => settled[side].has(raw));
  const take = (side: Side, piece: Piece) => {
    if (taken[side].has(piece)) return;
    for (const one of read[side].noteOf.get(piece) ?? [piece]) {
      if (taken[side].has(one)) continue;
      taken[side].add(one);
      waiting.push([side, one]);
    }
  };
  /** What a line of a note is on the other sheet, as it was, is of the note there. */
  const follow = () => {
    for (let one = waiting.pop(); one; one = waiting.pop()) {
      const [side, piece] = one;
      const other = side === 'old' ? 'new' : 'old';
      for (const raw of piece.raws) {
        const there = settled[side].get(raw);
        const match = there && read[other].pieceOf.get(there);
        if (match) take(other, match);
      }
    }
  };
  for (const side of ['old', 'new'] as const) for (const piece of read[side].noteOf.keys()) if (!isSettled(side, piece)) take(side, piece);

  const free = (side: Side) => read[side].pieces.filter((piece) => !taken[side].has(piece) && !read[side].noteOf.has(piece) && !isSettled(side, piece));
  const boxOn = (side: Side, lines: readonly Piece[]): Rect => {
    const box = boxOf(lines.flatMap((piece) => piece.raws));
    return side === 'old' ? registerRect(registration, box) : box;
  };
  const placeOf = (side: Side, piece: Piece): Point => center(boxOn(side, [piece]));
  /** Whether two lines are about where the other is, in the drawing or on the sheet. */
  const near = (side: Side, piece: Piece, other: Piece) => {
    const [old, now] = side === 'old' ? [piece, other] : [other, piece];
    const reach = maxStep * Math.max(piece.size, other.size);
    return [placeOf('old', old), placeOf('new', old)].some((from) => distance(from, placeOf('new', now)) <= reach);
  };
  /** Of some lines, the one nearest to a place on the new sheet. */
  const nearest = (side: Side, pieces: readonly Piece[], to: Point) =>
    pieces.reduce<Piece | null>((best, piece) => (!best || distance(placeOf(side, piece), to) < distance(placeOf(side, best), to) ? piece : best), null);
  // A line by itself with a number before it is a note too, and told as one:
  // by their places, its number and its text would be told each. With it, the
  // lines it goes on in: those under it that begin where its text does.
  const goesOnIn = (side: Side, piece: Piece) => {
    const block = read[side].blockOf.get(piece)!;
    const after = block.slice(block.indexOf(piece) + 1);
    const end = after.findIndex((line) => line.lead || Math.abs(line.lie.start - piece.body) > ONE_PLACE * line.size);
    return end < 0 ? after : after.slice(0, end);
  };
  for (const side of ['old', 'new'] as const) {
    for (const piece of free(side)) {
      if (!piece.lead || widthOf(wordsOf(piece)) < minNumbered) continue;
      for (const line of [piece, ...goesOnIn(side, piece)]) take(side, line);
    }
  }
  /** Lines whose other half is found, however that is cut. */
  const paired = new Set<Piece>();
  for (const [was, is] of cutOtherwise(read, { old: free('old'), new: free('new') }, settled, params, boxOn)) {
    for (const piece of was) take('old', piece);
    for (const piece of is) take('new', piece);
    for (const piece of [...was, ...is]) paired.add(piece);
  }
  follow();

  /** The lines of the notes of one sheet that say what no line of the notes of the other one does. */
  const missingThere = (side: Side, other: Side) => {
    const count = new Map<string, number>();
    for (const piece of taken[other]) if (!isSettled(other, piece) && !paired.has(piece)) count.set(wordsOf(piece), (count.get(wordsOf(piece)) ?? 0) + 1);
    return [...taken[side]].filter((piece) => {
      if (isSettled(side, piece) || paired.has(piece)) return false;
      const left = count.get(wordsOf(piece)) ?? 0;
      count.set(wordsOf(piece), left - 1);
      return left <= 0;
    });
  };
  /**
   * …line after line, and blank where the notes of the other one do say it,
   * in lines broken otherwise: a label that says the same is no part of them.
   */
  const missingWords = (side: Side, other: Side) => {
    const [lines, others] = [missingThere(side, other), missingThere(other, side)].map((some, n) =>
      blocksOf(some, params.notes, read[n === 0 ? side : other].rules, true),
    ) as [Piece[][], Piece[][]];
    const saying = (blocks: readonly Piece[][]) => blocks.map((block) => block.map(wordsOf).join(''));
    return without(saying(lines), saying(others)).map((words, n) => ({ lines: lines[n]!, words }));
  };
  for (let more = true; more; ) {
    more = false;
    for (const [side, other] of [['old', 'new'], ['new', 'old']] as const) {
      if (free(other).length === 0) continue;
      // Lines with most of what a note says, wherever that is broken into
      // lines: several that follow one another, or one. (What both sheets
      // have beside their notes is no part of them.)
      const takeAlike = (blocks: readonly Piece[][]) => {
        const said = new Map<string, number[]>();
        missingWords(side, other).forEach(({ words }, n) => {
          for (const gram of new Set(grams(words, PAIR))) if (!gram.includes(' ')) push(said, gram, n);
        });
        for (const lines of blocks) {
          const words = lines.map(wordsOf).join('');
          if (widthOf(words) < minAlike || lines.some((piece) => taken[other].has(piece))) continue;
          const all = grams(words, PAIR);
          const shares = new Map<number, number>();
          for (const gram of all) for (const n of said.get(gram) ?? []) shares.set(n, (shares.get(n) ?? 0) + 1);
          if (Math.max(0, ...shares.values()) < alike * all.length) continue;
          for (const piece of lines) take(other, piece);
          more = true;
        }
      };
      const beside = new Set(free(side).map(wordsOf));
      const rest = () => free(other).filter((piece) => !beside.has(wordsOf(piece)));
      takeAlike(blocksOf(rest(), params.notes, read[other].rules).filter((lines) => lines.length > 1));

      // The same line, word for word: as many of it as are missing there. A
      // short one says little: it is the same if it is near, or among others that are.
      const same = new Map<string, Piece[]>();
      for (const piece of free(other)) push(same, wordsOf(piece), piece);
      const among = (piece: Piece) => read[other].blockOf.get(piece)!.some((line) => taken[other].has(line));
      const isMissing = ({ lines, words }: { lines: readonly Piece[]; words: string }) => {
        const letters = [...words];
        return lines.filter((piece) => letters.splice(0, [...wordsOf(piece)].length).some((letter) => letter !== ' '));
      };
      for (const piece of missingWords(side, other).flatMap(isMissing)) {
        const words = wordsOf(piece);
        const left = (same.get(words) ?? []).filter((one) => !taken[other].has(one));
        const one = nearest(other, widthOf(words) >= minSame ? left : left.filter((line) => near(side, piece, line) || among(line)), placeOf(side, piece));
        if (!one) continue;
        take(other, one);
        more = true;
      }
      takeAlike(rest().map((piece) => [piece]));
      follow();
    }
  }
  return taken;
}

/**
 * Lines by themselves and labels that say the same on both sheets, but are cut
 * otherwise: one text here and two there (a raised figure may be one of its
 * own), or broken into other lines. By their places, each text of them would
 * read as another. `free`: the lines to look among; `boxOn`: where some lines
 * are, on the new sheet. A line with two labels on it is two lines in `read`
 * from then on, if one of them is found.
 */
function cutOtherwise(
  read: Both<Read>,
  free: Both<Piece[]>,
  settled: Both<Map<RawText, RawText>>,
  params: PipelineParams,
  boxOn: (side: Side, lines: readonly Piece[]) => Rect,
): [Piece[], Piece[]][] {
  const { maxStep, minSame, minNumbered, alike } = params.notes;
  const found: [Piece[], Piece[]][] = [];
  const used = new Set<RawText>();
  const isUsed = (lines: readonly Piece[]) => lines.some(({ raws }) => raws.some((raw) => used.has(raw)));
  const use = (lines: readonly Piece[]) => lines.forEach(({ raws }) => raws.forEach((raw) => used.add(raw)));
  const cutOf = (lines: readonly Piece[]) =>
    lines.map((piece) => normalizeTexts(piece.raws, params.normalize).map(({ text }) => text.replace(/\s+/gu, '').length).join('+')).join('/');
  const join = (was: Piece[], is: Piece[]) => {
    use([...was, ...is]);
    // The lines over and under it that are the same on both are another label.
    const isSame = (one: Piece, other: Piece) => wordsOf(one) === wordsOf(other) && cutOf([one]) === cutOf([other]);
    let [from, end] = [0, 0];
    const more = () => from + end + 1 < Math.min(was.length, is.length);
    while (more() && isSame(was[from]!, is[from]!)) from++;
    while (more() && isSame(was[was.length - 1 - end]!, is[is.length - 1 - end]!)) end++;
    found.push([was.slice(from, was.length - end), is.slice(from, is.length - end)]);
  };

  // At their places still, though they run together on one of the sheets.
  for (const piece of read.old.pieces) {
    const there = settled.old.get(piece.raws[0]!);
    const other = there && read.new.pieceOf.get(there);
    if (!other || piece.raws.length === 1 || other.raws.length !== piece.raws.length) continue;
    const isThere = piece.raws.every((raw) => read.new.pieceOf.get(settled.old.get(raw)!) === other);
    if (isThere && cutOf([piece]) !== cutOf([other])) join([piece], [other]);
  }

  // The same words, wherever they stand: the longest first, then the nearest.
  // Those that are cut alike stay with one another, to be compared by place.
  // A line may be one label or two, side by side: both are tried.
  const labels: Both<Piece[][]> = { old: [], new: [] };
  const lineOf = new Map<Piece, { side: Side; line: Piece; parts: Piece[] }>();
  const runsOf = (side: Side) => {
    const { pieces, noteOf, rules } = read[side];
    const left = new Set(free[side].filter((line) => !isUsed([line])));
    const whole = pieces.filter((line) => !noteOf.has(line));
    const parted = whole.flatMap((line) => {
      const parts = labelsOf(line);
      if (parts.length > 1 && left.has(line)) {
        for (const part of parts) {
          left.add(part);
          lineOf.set(part, { side, line, parts });
        }
      }
      return parts;
    });
    const runs = new Map<string, { lines: Piece[]; isLabel: boolean }[]>();
    for (const all of [whole, parted]) {
      for (const block of blocksOf(all, params.notes, rules)) {
        const isNew = (lines: readonly Piece[]) => all === whole || lines.some((line) => lineOf.has(line));
        const ends = (at: number) => !block[at] || !left.has(block[at]);
        block.forEach((_, from) => {
          const lines: Piece[] = [];
          for (let at = from; at < from + LABEL_LINES && !ends(at); at++) {
            lines.push(block[at]!);
            const words = lines.map(wordsOf).join('');
            const isLabel = ends(from - 1) && ends(at + 1);
            if (isNew(lines) && widthOf(words) >= (lines.length === 1 ? minNumbered : minSame)) push(runs, words, { lines: [...lines], isLabel });
          }
          if (lines.length > 0 && isNew(lines) && ends(from - 1)) labels[side].push(lines);
        });
      }
    }
    return runs;
  };
  const runs = { old: runsOf('old'), new: runsOf('new') };
  const pairs: { was: Piece[]; is: Piece[]; width: number; off: number; same: boolean }[] = [];
  for (const [words, olds] of runs.old) {
    const news = runs.new.get(words) ?? [];
    if (news.length === 0 || olds.length * news.length > MANY) continue;
    const cuts = { old: olds.map(({ lines }) => cutOf(lines)), new: news.map(({ lines }) => cutOf(lines)) };
    const isCutOnce = new Set([...cuts.old, ...cuts.new]).size === 1;
    const at = { old: olds.map(({ lines }) => center(boxOn('old', lines))), new: news.map(({ lines }) => center(boxOn('new', lines))) };
    olds.forEach((was, o) =>
      news.forEach((is, n) => {
        // A line of a label that is on the other sheet too says nothing of the label.
        if (isCutOnce && !(was.isLabel && is.isLabel)) return;
        pairs.push({ was: was.lines, is: is.lines, width: widthOf(words), off: distance(at.old[o]!, at.new[n]!), same: cuts.old[o] === cuts.new[n] });
      }),
    );
  }
  pairs.sort((a, b) => b.width - a.width || a.off - b.off);
  for (const { was, is, same } of pairs) {
    if (isUsed([...was, ...is])) continue;
    if (same) use([...was, ...is]);
    else join(was, is);
  }

  // …or nearly the same, about where it was: a word of it is another, too.
  const goesOver = (one: readonly string[], other: readonly string[]) => {
    const all = other.join('');
    return one.some((line) => widthOf(line) >= minNumbered && !other.includes(line) && all.includes(line));
  };
  const near: { was: Piece[]; is: Piece[]; share: number }[] = [];
  for (const was of labels.old) {
    if (isUsed(was)) continue;
    const [said, box] = [was.map(wordsOf), boxOn('old', was)];
    for (const is of labels.new) {
      if (was.length + is.length < 3 || isUsed(is)) continue;
      if (gapOf(box, boxOn('new', is)) > maxStep * is[0]!.size) continue;
      const says = is.map(wordsOf);
      if (!goesOver(said, says) && !goesOver(says, said)) continue;
      const share = likeness(said.join(''), says.join(''));
      if (share >= alike) near.push({ was, is, share });
    }
  }
  near.sort((a, b) => b.share - a.share);
  for (const { was, is } of near) if (!isUsed([...was, ...is])) join(was, is);

  for (const label of found.flat(2)) {
    const own = lineOf.get(label);
    if (own && read[own.side].blockOf.has(own.line)) partLine(read[own.side], own.line, own.parts);
  }
  return found;
}

/** Puts the labels that stand on a line in its place. */
function partLine({ pieces, pieceOf, blockOf }: Read, line: Piece, labels: readonly Piece[]): void {
  const block = blockOf.get(line)!;
  for (const lines of [pieces, block]) lines.splice(lines.indexOf(line), 1, ...labels);
  blockOf.delete(line);
  for (const label of labels) {
    blockOf.set(label, block);
    for (const raw of label.raws) pieceOf.set(raw, label);
  }
}

/** Notes of the two sheets that are the same ones, as far as can be told: which of them belong together. */
interface Group extends Both<Piece[][]> {}

/**
 * Puts the notes of the old sheet and of the new one together that have text
 * in common, however it moved between them; and, of the others, those that
 * stand at one place: the one was put there for the other. They come as they
 * are read, those of the new sheet in the order the old one has what they say.
 */
function groupsOf(blocks: Both<Piece[][]>, registration: Registration, params: PipelineParams): Group[] {
  const { old, new: now } = blocks;
  const parent = Array.from({ length: old.length + now.length }, (_, n) => n);
  const find = (n: number): number => (parent[n] === n ? n : (parent[n] = find(parent[n]!)));
  const linked = new Uint8Array(parent.length);
  const link = (o: number, n: number) => {
    parent[find(o)] = find(old.length + n);
    linked[o] = linked[old.length + n] = 1;
  };
  const says = { old: old.map((block) => block.map(wordsOf).join('')), new: now.map((block) => block.map(wordsOf).join('')) };
  const boxes = {
    old: old.map((block) => registerRect(registration, boxOf(block.flatMap((piece) => piece.raws)))),
    new: now.map((block) => boxOf(block.flatMap((piece) => piece.raws))),
  };

  // What stands once on each sheet tells which note it is.
  const once = (texts: readonly string[]) => {
    const at = new Map<string, { block: number; at: number } | null>();
    texts.forEach((text, block) => grams(text, TELLING).forEach((gram, n) => at.set(gram, at.has(gram) ? null : { block, at: n })));
    return at;
  };
  const [was, is] = [once(says.old), once(says.new)];
  const common = new Map<string, number>();
  /** For each new note: in which old one, and where in it, what it says stands. */
  const places = now.map((): { block: number; at: number }[] => []);
  for (const [gram, one] of is) {
    const other = one && was.get(gram);
    if (!one || !other) continue;
    places[one.block]!.push(other);
    const key = `${other.block} ${one.block}`;
    common.set(key, (common.get(key) ?? 0) + 1);
  }
  for (const [key, count] of common) {
    const [o, n] = key.split(' ').map(Number) as [number, number];
    const least = Math.min(says.old[o]!.length, says.new[n]!.length) - TELLING + 1;
    if (count >= Math.min(TELLING, params.notes.common * least)) link(o, n);
  }
  /** Whether one note is all in another: as a line of it, or as some words of it. */
  const holds = (words: string, block: readonly Piece[], all: string) =>
    block.some((piece) => wordsOf(piece) === words) || (words.length >= TELLING && all.includes(words));
  const joinToWhole = (side: Side) => {
    const other = side === 'old' ? 'new' : 'old';
    const at = (which: Side, n: number) => (which === 'old' ? n : old.length + n);
    blocks[side].forEach((block, n) => {
      const words = says[side][n]!;
      if (linked[at(side, n)] || words === '') return;
      const reach = widthOf(words) < params.notes.minSame ? params.notes.maxStep * block[0]!.size : Infinity;
      let best: { m: number; gap: number } | null = null;
      blocks[other].forEach((whole, m) => {
        const gap = gapOf(boxes[side][n]!, boxes[other][m]!);
        if (gap <= reach && gap < (best?.gap ?? Infinity) && holds(words, whole, says[other][m]!)) best = { m, gap };
      });
      const { m } = (best as { m: number } | null) ?? {};
      if (m !== undefined) link(side === 'old' ? n : m, side === 'old' ? m : n);
    });
  };
  // The same note several times over, or a short one: each with the nearest that is left.
  const pairs = (fits: (o: number, n: number) => number | null) => {
    const all: { o: number; n: number; cost: number }[] = [];
    old.forEach((_, o) => {
      if (linked[o]) return;
      now.forEach((_, n) => {
        const cost = linked[old.length + n] ? null : fits(o, n);
        if (cost !== null) all.push({ o, n, cost });
      });
    });
    all.sort((a, b) => a.cost - b.cost);
    for (const { o, n } of all) if (!linked[o] && !linked[old.length + n]) link(o, n);
  };
  pairs((o, n) => (says.old[o] === says.new[n] ? distance(center(boxes.old[o]!), center(boxes.new[n]!)) : null));
  // One note here may be two there, with more room between its lines.
  joinToWhole('old');
  joinToWhole('new');
  // One that says nearly the same, wherever it went: the most alike first.
  const pairsOf = (text: string) => new Set(grams(text, PAIR));
  const letters = { old: says.old.map(pairsOf), new: says.new.map(pairsOf) };
  const having = new Map<string, number[]>();
  letters.old.forEach((own, o) => {
    if (linked[o] || widthOf(says.old[o]!) < params.notes.minAlike) return;
    for (const gram of own) push(having, gram, o);
  });
  const shared = letters.new.map((own, n) => {
    const counts = new Map<number, number>();
    if (!linked[old.length + n]) for (const gram of own) for (const o of having.get(gram) ?? []) counts.set(o, (counts.get(o) ?? 0) + 1);
    return counts;
  });
  pairs((o, n) => {
    const share = (2 * (shared[n]!.get(o) ?? 0)) / (letters.old[o]!.size + letters.new[n]!.size);
    return share >= params.notes.alike ? -share : null;
  });
  pairs((o, n) => {
    const [a, b] = [boxes.old[o]!, boxes.new[n]!];
    const share = intersectionArea(a, b) / Math.max(1e-9, Math.min(a.width * a.height, b.width * b.height));
    return share >= params.text.changeOverlap ? -share : null;
  });
  // A line with the same number, a little further on.
  const leads = { old: old.map(([line]) => line!.number.trim()), new: now.map(([line]) => line!.number.trim()) };
  pairs((o, n) => {
    const off = distance(boxes.old[o]!, boxes.new[n]!);
    return leads.old[o] !== '' && leads.old[o] === leads.new[n] && off <= params.notes.maxStep * now[n]![0]!.size ? off : null;
  });

  const groups = new Map<number, Both<number[]>>();
  const groupOf = (n: number) => {
    const root = find(n);
    const group = groups.get(root) ?? { old: [], new: [] };
    groups.set(root, group);
    return group;
  };
  old.forEach((_, o) => groupOf(o).old.push(o));
  now.forEach((_, n) => groupOf(old.length + n).new.push(n));
  return [...groups.values()].map((group) => {
    const inOrder = (all: readonly Piece[][], some: readonly number[]) => readingOrder(some.map((n) => extentOf(all[n]!))).map((at) => some[at]!);
    const read = { old: inOrder(old, group.old), new: inOrder(now, group.new) };
    const from = new Map<number, number>();
    let length = 0;
    for (const o of read.old) {
      from.set(o, length);
      length += says.old[o]!.length;
    }
    // Where in the old text most of a note is; a note that has nothing of it stays after the one before it.
    let before = -1;
    const order = read.new.map((n, nth) => {
      const at = places[n]!.flatMap((place) => (from.has(place.block) ? [from.get(place.block)! + place.at] : [])).sort((a, b) => a - b);
      before = at.length > 0 ? at[at.length >> 1]! : before;
      return { n, nth, at: before };
    });
    order.sort((a, b) => a.at - b.at || a.nth - b.nth);
    return { old: read.old.map((o) => old[o]!), new: order.map(({ n }) => now[n]!) };
  });
}

/** The notes of two sheets, compared by what they say. `texts`: those of each sheet that are not compared with its tables. */
export function compareSheetNotes(
  older: Pick<Sheet, 'page' | 'texts' | 'strokes'>,
  newer: Pick<Sheet, 'page' | 'texts' | 'strokes'>,
  registration: Registration,
  params: PipelineParams,
): NotesOutcome {
  const read = { old: readNotes(older, params), new: readNotes(newer, params) };
  const out: Told = { items: [], rects: [], same: [], told: { old: [], new: [], moved: [] } };
  const shown = (side: Side) => read[side].pieces.flatMap((piece) => piece.raws);
  const settled = settledTexts(shown('old'), shown('new'), registration, params);
  const taken = linesToCompare(read, settled, registration, params);
  const blocks = {
    old: blocksOf([...taken.old], params.notes, read.old.rules, true),
    new: blocksOf([...taken.new], params.notes, read.new.rules, true),
  };
  for (const group of groupsOf(blocks, registration, params)) {
    const texts = { old: noteText(group.old, params.flow), new: noteText(group.new, params.flow) };
    compareGroup(texts, registration, params, out);
  }
  const rawsOf = (pieces: ReadonlySet<Piece>) => new Set([...pieces].flatMap((piece) => piece.raws));
  return { ...out, aside: { old: rawsOf(taken.old), new: rawsOf(taken.new) }, places: placesOf(read.new, params) };
}

/** Where the notes of a sheet stand, also those of one line; the turned ones aside. */
function placesOf({ pieces, noteOf }: Read, { notes }: PipelineParams): Rect[] {
  const alone = pieces.filter((piece) => !noteOf.has(piece) && piece.lead && widthOf(wordsOf(piece)) >= notes.minNumbered);
  return [...new Set(noteOf.values()), ...alone.map((piece) => [piece])]
    .filter((note) => note[0]!.lie.turn === 0)
    .map((note) => boxOf(note.flatMap((piece) => piece.raws)));
}

const NOWHERE = -1;

/** Compares notes that belong together, and tells what there is to tell of them. */
function compareGroup(texts: Both<NoteText>, registration: Registration, params: PipelineParams, out: Told): void {
  const { old: a, new: b } = texts;
  const { changes, same, moves } = compareNoteTexts(a, b, params.flow);
  const register = (box: Rect) => registerRect(registration, box);
  const back = new Int32Array(b.tokens.length).fill(NOWHERE);
  same.forEach((j, i) => {
    if (j >= 0) back[j] = i;
  });

  // ---- Which line is which, and whether it is where it was ----
  const linesOf = (text: NoteText, to: Int32Array, other: NoteText) => {
    const lines = new Map<Piece, { from: number; to: number; whole: Piece | null }>();
    text.pieces.forEach((piece, n) => {
      const there = to[n]! >= 0 ? other.pieces[to[n]!]! : null;
      const line = lines.get(piece);
      if (!line) lines.set(piece, { from: n, to: n + 1, whole: there });
      else {
        line.to = n + 1;
        if (line.whole !== there) line.whole = null;
      }
    });
    return lines;
  };
  const [oldLines, newLines] = [linesOf(a, same, b), linesOf(b, back, a)];
  const { positionTolerance, sizeTolerance } = params.text;
  const scale = meanScale(registration);
  /** Letters this far off as a line goes on are set a little wider, no more. */
  const slack = params.residual.setOffReach / params.residual.scale;
  const sameSize = (x: number, y: number) => Math.abs(x - y) <= sizeTolerance * Math.max(x, y);
  const sameLook = (p: Piece, q: Piece) => p.lie.turn === q.lie.turn && (sameSize(p.size * scale, q.size) || sameSize(p.size, q.size));
  /** Where a place along a line of the old sheet is on the new one. */
  const along = (at: number, turn: number) => {
    const [factor, shift] = turn % 2 === 0 ? [registration.scaleX, registration.dx] : [registration.scaleY, registration.dy];
    return turn < 2 ? at * factor + shift : at * factor - shift;
  };
  const begin = ({ raws }: Piece): Point => raws[0]!;
  /** How far a line is from where it was, in the drawing or on the sheet: whichever is less. */
  const offOf = (p: Piece, q: Piece): Point => {
    const [now, there, here] = [begin(q), applyRegistration(registration, begin(p)), begin(p)];
    const [inDrawing, onSheet] = [there, here].map((from) => ({ x: now.x - from.x, y: now.y - from.y })) as [Point, Point];
    return Math.hypot(onSheet.x, onSheet.y) < Math.hypot(inDrawing.x, inDrawing.y) ? onSheet : inDrawing;
  };
  const starts = (p: Piece, q: Piece) => {
    const off = offOf(p, q);
    return Math.hypot(off.x, off.y) <= positionTolerance;
  };
  const inPlace = (p: Piece, q: Piece) =>
    sameLook(p, q) &&
    starts(p, q) &&
    [along, (at: number) => at].some((to) => Math.abs(to(p.body, p.lie.turn) - q.body) <= slack && Math.abs(to(p.lie.end, p.lie.turn) - q.lie.end) <= slack);
  /** The lines that are the same ones still, all of each. */
  const wholes = [...oldLines].flatMap(([piece, { whole }]) => (whole && newLines.get(whole)?.whole === piece ? [[piece, whole] as const] : []));
  /** Which note of the one sheet has words of which of the other, and which words those are. */
  const links = new Map<string, { o: number; n: number; pairs: [number, number][] }>();
  const linkAt = (i: number, j: number) => `${a.blocks[i]} ${b.blocks[j]}`;
  same.forEach((j, i) => {
    if (j < 0) return;
    const link = links.get(linkAt(i, j)) ?? { o: a.blocks[i]!, n: b.blocks[j]!, pairs: [] };
    link.pairs.push([i, j]);
    links.set(linkAt(i, j), link);
  });
  // Taken out here and put in there, though it never left its place: the notes
  // come in another order, no more. Nor did a sentence move that comes after
  // the same ones of its note as before: something was put in between, or it is
  // in another note now, which is told below.
  const isStill = (change: FlowChange) => {
    const move = moves.get(change);
    if (!move || change.parts) return false;
    const { oldSpans, newSpans } = change;
    const isThere = [register, (box: Rect) => box].some((from) =>
      oldSpans.every(({ box }, n) => {
        const [was, now] = [from(box), newSpans[n]!.box];
        return Math.abs(was.x - now.x) <= slack && Math.abs(was.y - now.y) <= positionTolerance;
      }),
    );
    if (isThere && oldSpans.length === newSpans.length) return true;
    const link = linkAt(move.old[0], move.new[0]);
    if (link !== linkAt(move.old[1] - 1, move.new[1] - 1)) return false;
    return links.get(link)!.pairs.every(([, j], n, pairs) => n === 0 || j > pairs[n - 1]![1]);
  };
  const told = changes.filter((change) => !isStill(change));
  const gone = told.flatMap((change) => moves.get(change) ?? []);
  const isGone = (i: number, j: number) => gone.some((move) => i >= move.old[0] && i < move.old[1] && j >= move.new[0] && j < move.new[1]);
  const renumbered = numberedAnew(a, b, back, isGone);
  /** With another number before it, a line is not the same, wherever its words are. */
  const renamed = new Set(renumbered.flatMap((run) => run.flatMap(({ old, new: now }) => [a.pieces[old]!, b.pieces[now]!])));
  const stayed = new Set<Piece>();
  for (const [p, q] of wholes) {
    if (!inPlace(p, q)) continue;
    stayed.add(p).add(q);
    if (!renamed.has(q)) out.same.push([register(boxOf(p.raws)), boxOf(q.raws)]);
  }
  const isOther = (piece: Piece) => !stayed.has(piece) || renamed.has(piece);
  for (const piece of oldLines.keys()) if (isOther(piece)) out.rects.push(register(boxOf(piece.raws)));
  for (const piece of newLines.keys()) if (isOther(piece)) out.rects.push(boxOf(piece.raws));
  // A line drawn under what changed goes under more of its line than that.
  const tell = (side: Side, box: Rect, size: number) => out.told[side].push({ bbox: side === 'old' ? register(box) : box, size: side === 'old' ? size * scale : size });
  const changedLines = (side: Side, text: NoteText, to: Int32Array) => {
    for (const piece of new Set(text.pieces.filter((_, n) => to[n]! < 0))) tell(side, boxOf(piece.raws), piece.size);
  };
  changedLines('old', a, same);
  changedLines('new', b, back);

  // ---- What changed in what they say ----
  const aroundOf = (spans: readonly PageSpan[]) => spans.map((span) => span.box).reduce(unionRect);
  const looks = (piece: Piece) => ({ size: piece.size, angle: piece.raws[0]!.angle });
  /** How the text of the line looks that a place is on. */
  const looksAt = (lines: ReturnType<typeof linesOf>, spans: readonly PageSpan[]) => {
    const at = center(spans[0]!.box);
    const piece = [...lines.keys()].find(({ raws }) => containsPoint(boxOf(raws), at));
    return piece ? looks(piece) : null;
  };
  const itemOf = (item: Pick<SheetItem, 'kind' | 'oldValue' | 'newValue' | 'count'> & Partial<SheetItem>, oldSpans: PageSpan[], newSpans: PageSpan[]): SheetItem => {
    const oldBox = item.kind === 'added' || oldSpans.length === 0 ? null : aroundOf(oldSpans);
    const newBox = item.kind === 'removed' || newSpans.length === 0 ? null : aroundOf(newSpans);
    return {
      target: 'text',
      oldAttrs: oldBox && looksAt(oldLines, oldSpans),
      newAttrs: newBox && looksAt(newLines, newSpans),
      oldBox,
      newBox,
      ...(oldSpans.length > 0 ? { oldSpans } : {}),
      ...(newSpans.length > 0 ? { newSpans } : {}),
      ...item,
      at: newSpans[0]?.box ?? register(oldBox!),
    };
  };
  const fromChange = ({ kind, oldValue, newValue, oldSpans, newSpans, count, parts, partSpans, sentence, renumbered, context }: FlowChange) => {
    // The number of a note on the one sheet, words of a line on the other.
    if (kind === 'changed' && (parts ?? [{ oldValue, newValue }]).every((part) => part.oldValue === part.newValue)) return;
    // What moved and changed on the way is a change: 移動のみ is for what says the same.
    const changed = kind === 'moved' && parts !== undefined;
    // The clauses of a list numbered anew: a place for each.
    const places = partSpans ?? (renumbered && newSpans.length === parts?.length ? newSpans.map((_, n) => n) : []);
    out.items.push(
      itemOf(
        {
          kind: changed ? 'changed' : kind,
          oldValue,
          newValue,
          count: changed ? parts.length : count,
          ...(parts ? { parts: parts.map((part, n) => ({ ...part, ...(places[n] == null ? {} : { span: places[n] }) })) } : {}),
          ...(sentence || changed ? { sentence: true as const } : {}),
          ...(renumbered ? { renumbered } : {}),
          ...(context !== undefined ? { context } : {}),
        },
        oldSpans,
        newSpans,
      ),
    );
  };
  told.forEach(fromChange);

  // ---- The notes that have another number ----
  const spansAt = (text: NoteText, n: number) => spansOf(text.stream, text.tokens[n]!.start, text.tokens[n]!.end);
  for (const run of renumbered) {
    const parts: ChangePart[] = run.map(({ was, is }, span) => ({ oldValue: was, newValue: is, span }));
    const spans = { old: run.flatMap(({ old }) => spansAt(a, old)), new: run.flatMap(({ new: now }) => spansAt(b, now)) };
    for (const { old, new: now } of run) {
      for (const { box } of spansAt(a, old)) tell('old', box, a.pieces[old]!.size);
      for (const { box } of spansAt(b, now)) tell('new', box, b.pieces[now]!.size);
    }
    if (parts.length > 1 && !isOneChange(run)) {
      const range = (side: 'oldValue' | 'newValue') => `${parts[0]![side]}–${parts.at(-1)![side]}`;
      out.items.push(itemOf({ kind: 'changed', oldValue: range('oldValue'), newValue: range('newValue'), count: parts.length, parts, renumbered: true }, spans.old, spans.new));
      continue;
    }
    // One number, or one mark for all of a list: by the note it is of, or the first of them.
    const { new: j } = run[0]!;
    let end = j;
    while (end < b.tokens.length && b.units[end] === b.units[j]) end++;
    const whole = [...textOf(b.stream, b.tokens, j, end)];
    const context = whole.length > CONTEXT ? `${whole.slice(0, CONTEXT).join('')}…` : whole.join('');
    out.items.push(itemOf({ kind: 'changed', ...parts[0]!, count: parts.length, ...(parts.length > 1 ? { parts } : {}), context }, spans.old, spans.new));
  }

  // ---- Where the notes are, and how they look ----
  const partners = { old: new Map<number, number>(), new: new Map<number, number>() };
  for (const { o, n } of links.values()) {
    partners.old.set(o, (partners.old.get(o) ?? 0) + 1);
    partners.new.set(n, (partners.new.get(n) ?? 0) + 1);
  }
  for (const { o, n, pairs } of links.values()) {
    const words = pairs.filter(([i]) => a.tokens[i]!.word).length;
    if (words === 0) continue;
    // All of the note, or what of it is in the other one.
    const rangeOf = (text: NoteText, block: number, only: boolean, at: readonly number[]) => {
      if (only) return [text.blocks.indexOf(block), text.blocks.lastIndexOf(block) + 1] as const;
      return [Math.min(...at), Math.max(...at) + 1] as const;
    };
    const range = {
      old: rangeOf(a, o, partners.old.get(o) === 1, pairs.map(([i]) => i)),
      new: rangeOf(b, n, partners.new.get(n) === 1, pairs.map(([, j]) => j)),
    };
    const complete = (to: Int32Array, blocks: Int32Array, other: number, [from, end]: readonly [number, number]) => {
      for (let at = from; at < end; at++) if (to[at]! < 0 || blocks[to[at]!] !== other) return false;
      return true;
    };
    const all = complete(same, b.blocks, n, range.old) && complete(back, a.blocks, o, range.new);
    const pieces = {
      old: [...new Set(a.pieces.slice(...range.old))],
      new: [...new Set(b.pieces.slice(...range.new))],
    };
    const boxes = { old: boxOf(pieces.old.flatMap((piece) => piece.raws)), new: boxOf(pieces.new.flatMap((piece) => piece.raws)) };
    const base = { target: 'text', count: 1, oldBox: boxes.old, newBox: boxes.new, at: boxes.new } as const;

    // Lines set in another size, or turned: those that follow one another, once.
    const others = new Map<Piece, [number, number][]>();
    for (const line of pieces.new) {
      const own = pairs.filter(([, j]) => b.pieces[j] === line);
      const other = own.filter(([i]) => !sameLook(a.pieces[i]!, line));
      if (other.length * 2 > own.length) others.set(line, other);
    }
    const isAs = (p: Piece, q: Piece) => p.lie.turn === q.lie.turn && sameSize(p.size, q.size);
    let run: Piece[] = [];
    pieces.new.forEach((line, n) => {
      const own = others.get(line);
      if (own) run.push(line);
      const next = pieces.new[n + 1];
      const goesOn = own && next && others.has(next) && isAs(line, next) && isAs(a.pieces[own[0]![0]]!, a.pieces[others.get(next)![0]![0]]!);
      if (run.length === 0 || goesOn) return;
      const lines = new Set(run);
      const at = b.pieces.flatMap((piece, j) => (lines.has(piece) && j >= range.new[0] && j < range.new[1] ? [j] : []));
      const from = run.flatMap((piece) => others.get(piece)!.map(([i]) => a.pieces[i]!));
      const value = textOf(b.stream, b.tokens, at[0]!, at.at(-1)! + 1);
      const newBox = boxOf(run.flatMap((piece) => piece.raws));
      const oldBox = boxOf([...new Set(from)].flatMap((piece) => piece.raws));
      out.items.push({ ...base, kind: 'changed', oldValue: value, newValue: value, oldAttrs: looks(from[0]!), newAttrs: looks(run[0]!), oldBox, newBox, at: newBox });
      run = [];
    });
    if (!pairs.some(([i, j]) => a.tokens[i]!.word && !others.has(b.pieces[j]!))) {
      tellMoved(pairs);
      continue;
    }
    // The lines that begin with the same word: how far each is from where it was.
    const firstOf = (lines: ReturnType<typeof linesOf>, piece: Piece) => lines.get(piece)!.from;
    const lines = pairs.flatMap(([i, j]) => {
      const [p, q] = [a.pieces[i]!, b.pieces[j]!];
      return !others.has(q) && firstOf(oldLines, p) === i && firstOf(newLines, q) === j ? [[p, q] as const] : [];
    });
    const broken = pairs.some(([i, j]) => (firstOf(oldLines, a.pieces[i]!) === i) !== (firstOf(newLines, b.pieces[j]!) === j));
    // At its place still, if it begins or ends where it did; or all of the note does.
    const near = (was: Point, now: Point) => distance(was, now) <= Math.max(params.tables.join, 0.5 * pieces.new[0]!.size);
    const corners = (box: Rect): [Point, Point] => [{ x: box.x, y: box.y }, { x: box.x, y: box.y + box.height }];
    const isAt = (was: Rect, now: Rect) => [register(was), was].some((box) => corners(box).some((corner, at) => near(corner, corners(now)[at]!)));
    const noteStays = isAt(wholeOf(a, o), wholeOf(b, n));
    const stays = noteStays || isAt(boxes.old, boxes.new);
    let relaid = false;
    if (all) {
      if (!broken && lines.every(([p, q]) => stayed.has(p) && stayed.has(q))) continue;
      // Another number, and another space after it: that it has another number is told.
      if (!broken && renumbered.length > 0 && lines.every(([p, q]) => starts(p, q))) continue;
      // Pushed on by what came to its note from another, or pulled up by what went.
      if (!broken && noteStays && partners.old.get(o)! + partners.new.get(n)! > 2) continue;
      const offs = lines.map(([p, q]) => offOf(p, q));
      const together = (values: readonly number[]) => Math.max(...values) - Math.min(...values) <= 2 * positionTolerance;
      // The space after a number, too.
      const apart = lines.some(([p, q]) => Math.abs(q.body - q.lie.start - (p.body - p.lie.start) * scale) > slack);
      relaid = stays && (broken || apart || !together(offs.map((off) => off.x)) || !together(offs.map((off) => off.y)));
    } else if (stays || lines.some(([p, q]) => starts(p, q))) {
      // Its lines stand elsewhere for what was put in or taken out over them.
      continue;
    }
    tellMoved(pairs);
    // What was put in before it or after it did not move with it.
    const went = {
      old: wentOf(a, range.old, pairs.map(([i]) => i)),
      new: wentOf(b, range.new, pairs.map(([, j]) => j)),
    };
    // Another one stands there, with a few of its words: told as changed.
    if (words < params.notes.common * Math.max(went.old.words, went.new.words)) continue;
    const isSame = told.every((change) => change.kind === 'moved') && renumbered.length === 0;
    out.items.push({
      ...base,
      kind: 'moved',
      oldValue: all && isSame ? went.new.says : went.old.says,
      newValue: went.new.says,
      oldBox: went.old.box,
      newBox: went.new.box,
      at: went.new.box,
      oldAttrs: looks(pieces.old[0]!),
      newAttrs: looks(pieces.new[0]!),
      ...(relaid ? { relaid: true as const } : {}),
    });
  }

  function wholeOf(text: NoteText, block: number): Rect {
    return boxOf([...new Set(text.pieces.filter((_, n) => text.blocks[n] === block))].flatMap((piece) => piece.raws));
  }

  /** Of a range of a text, the sentences from the first that has one of these words to the last. */
  function wentOf(text: NoteText, [first, last]: readonly [number, number], at: readonly number[]): { says: string; words: number; box: Rect } {
    let [from, to] = [Math.min(...at), Math.max(...at) + 1];
    while (from > first && text.units[from - 1] === text.units[from]) from--;
    while (to < last && text.units[to] === text.units[to - 1]) to++;
    return {
      says: textOf(text.stream, text.tokens, from, to),
      words: text.tokens.slice(from, to).filter((token) => token.word).length,
      box: boxOf([...new Set(text.pieces.slice(from, to))].flatMap((piece) => piece.raws)),
    };
  }

  /** The lines drawn under what stands elsewhere went with it: told piece by piece, as far as it is on one line on both sheets. */
  function tellMoved(pairs: readonly (readonly [number, number])[]): void {
    for (let from = 0; from < pairs.length; ) {
      const [i, j] = pairs[from]!;
      let to = from + 1;
      while (to < pairs.length && a.pieces[pairs[to]![0]] === a.pieces[i] && b.pieces[pairs[to]![1]] === b.pieces[j] && pairs[to]![0] === i + to - from) to++;
      const box = (text: NoteText, first: number, last: number) => aroundOf(spansOf(text.stream, text.tokens[first]!.start, text.tokens[last]!.end));
      const [was, now] = [register(box(a, i, i + to - from - 1)), box(b, j, pairs[to - 1]![1])];
      out.told.moved.push([{ bbox: was, size: was.height }, { bbox: now, size: now.height }]);
      from = to;
    }
  }
}

/** Of a long note, this many characters say which one it is. */
const CONTEXT = 100;
