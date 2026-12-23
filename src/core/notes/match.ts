import { flowOutcome, type FlowOutcome } from '../flow/changes';
import { matchTokens } from '../flow/diff';
import { buildStream, LABEL, type Stream } from '../flow/stream';
import { tokenize, type Token } from '../flow/tokens';
import { unitsOf, type FlowSide } from '../flow/units';
import type { FlowParams } from '../params';
import { STOP, headOf, type Piece } from './lines';

// Notes as one text, line after line and note after note, and compared like
// the text of a document (see flow/): how it is broken into lines says nothing.

/** What stands for the number of a note, whatever it is: a list numbered anew is the same list. */
const NUMBER = '\u0001';
/** 「□勤労学生」: a box to tick. */
const BOX = /^[□☐☑☒■]/u;

export interface NoteText extends FlowSide {
  /** For each word: the line it is on… */
  pieces: Piece[];
  /** …which of the texts of the sheet that line is in, which of the notes there the word is of, and how far down the list. */
  blocks: Int32Array;
  notes: Int32Array;
  depths: Int32Array;
  /** What a note is numbered with, by the word that stands for it. */
  numbers: Map<number, NoteNumber>;
}

/** 「注(2)」: all of it; the word for a note, which may be missing; and the number, which may be too. */
export interface NoteNumber {
  lead: string;
  head: string;
  number: string;
}

export function noteText(blocks: readonly (readonly Piece[])[], params: FlowParams): NoteText {
  const lines = blocks.flat();
  // No gap in a line parts it: what is further apart is not on one line here.
  const stream = buildStream(blocks.map((block) => block.flatMap((piece) => piece.runs)), { ...params.stream, cellGap: Infinity }, true);
  /** Of each run, the line it is on; of each line, where it begins in the text. */
  const lineOf: number[] = [];
  const starts: number[] = [];
  lines.forEach((piece, n) => {
    starts.push(stream.starts[lineOf.length] ?? stream.text.length);
    for (let run = 0; run < piece.runs.length; run++) lineOf.push(n);
  });
  const begins = beginnings(blocks, starts, stream);
  if (begins.length > 0) stream.breaks = [...new Set([...stream.breaks, ...begins])].sort((a, b) => a - b);

  const words = tokenize(stream, params.tokens.locale);
  const units = unitsOf(stream, words);
  const tokens: Token[] = [];
  const kept: number[] = [];
  const pieces: Piece[] = [];
  const numbers = new Map<number, NoteNumber>();
  let run = 0;
  for (let i = 0; i < words.length; ) {
    const word = words[i]!;
    while (run + 1 < stream.starts.length && stream.starts[run + 1]! <= word.start) run++;
    const line = lineOf[run]!;
    const piece = lines[line]!;
    pieces.push(piece);
    kept.push(units[i]!);
    // The number at the beginning of a line, where that begins something new, is one word.
    if (piece.lead && word.start === starts[line] && (i === 0 || units[i] !== units[i - 1])) {
      const first = run;
      const end = stream.starts[first + piece.lead.run]! + piece.lead.chars;
      let to = i;
      while (to < words.length && words[to]!.end <= end) to++;
      if (to > i && to < words.length && words[to - 1]!.end === end) {
        const lead = stream.text.slice(word.start, end);
        const head = headOf(lead);
        numbers.set(tokens.length, { lead, head: head.trimEnd(), number: lead.slice(head.length) });
        tokens.push({ text: NUMBER, alt: null, start: word.start, end, word: false });
        // "2." and a capital letter after it is no sentence of its own here.
        kept[kept.length - 1] = units[to]!;
        i = to;
        continue;
      }
    }
    tokens.push(word);
    i++;
  }
  // Counted from 0, and none left out.
  let unit = 0;
  const counted = Int32Array.from(kept, (own, n) => (n > 0 && own !== kept[n - 1] ? ++unit : unit));
  const blockOf = new Map(blocks.flatMap((block, n) => block.map((piece) => [piece, n] as const)));
  const text = { stream, tokens, units: counted, pieces, blocks: Int32Array.from(pieces, (piece) => blockOf.get(piece)!), numbers };
  return { ...text, ...notesOf(text) };
}

/**
 * Of which note each word is, or of which item of a note; and how far down the
 * list that is: 0 for a note, 1 for an item of its own. A number further in
 * than the one before, and written otherwise, is that of an item of it. A
 * title is of the note that comes after it.
 */
function notesOf({ stream, tokens, units, pieces, blocks, numbers }: Omit<NoteText, 'notes' | 'depths'>): Pick<NoteText, 'notes' | 'depths'> {
  const isTitle = (at: number) => {
    if (numbers.has(at) || (at > 0 && pieces[at] === pieces[at - 1])) return false;
    let to = at + 1;
    while (to < tokens.length && units[to] === units[at] && blocks[to] === blocks[at]) to++;
    return numbers.has(to) && blocks[to] === blocks[at] && !STOP.test(stream.text.slice(tokens[at]!.start, tokens[to - 1]!.end));
  };
  /** 「注(ア)」, 「(イ)」 and 「(ウ)」 are written alike: they number the notes of one list. */
  const formOf = ({ number }: NoteNumber) =>
    number.normalize('NFKC').replace(/\d+/gu, '1').replace(/\p{Script=Katakana}+/gu, 'ア').replace(/[a-z]+/gu, 'a').replace(/[A-Z]+/gu, 'A').replace(/[一二三四五六七八九十百]+/gu, '一');
  let note = -1;
  /** The number of the note, that of the item of it, and so on: where it stands in its line, and how it is written. */
  let own: { start: number; form: string }[] = [];
  let titled = false;
  const depths = new Int32Array(tokens.length);
  const notes = Int32Array.from(tokens, (_, at) => {
    const block = at === 0 || blocks[at] !== blocks[at - 1];
    const number = numbers.get(at);
    if (block) {
      note++;
      own = [];
      titled = false;
    }
    if (number) {
      const { lie, size } = pieces[at]!;
      const is = { start: lie.start, form: formOf(number) };
      const alike = own.findIndex(({ form }) => form === is.form);
      // Boxes to tick are the answers to one question.
      const ticked = alike >= 0 && alike === own.length - 1 && BOX.test(is.form);
      if (!ticked) {
        const further = own.findIndex(({ start }) => is.start <= start + 0.5 * size);
        const up = alike >= 0 ? alike : further;
        if (up >= 0) own = own.slice(0, up);
        own.push(is);
        if (!block && !titled) note++;
      }
      titled = false;
    } else if ((block || units[at] !== units[at - 1]) && isTitle(at)) {
      if (!block) note++;
      own = [];
      titled = true;
    }
    depths[at] = Math.max(0, own.length - 1);
    return note;
  });
  return { notes, depths };
}

/**
 * Where something new begins that the text of a document would not tell: at
 * 「注(1)」, wherever it stands; at a number out to the left of where the text
 * before it goes on; and in a list of names, one on each line, at each of them.
 */
function beginnings(blocks: readonly (readonly Piece[])[], starts: readonly number[], stream: Stream): number[] {
  const broken = new Set(stream.breaks);
  const begins: number[] = [];
  let first = 0;
  for (const block of blocks) {
    const own = starts.slice(first + 1, first + block.length);
    first += block.length;
    const names = block.length >= NAMES && !block.some((piece) => piece.lead || STOP.test(piece.text));
    if (names && own.filter((start) => broken.has(start)).length * 3 >= own.length * 2) begins.push(...own);
    own.forEach((start, n) => {
      const [before, piece] = [block[n]!, block[n + 1]!];
      if (!piece.lead) return;
      // 「(60) days」 may go on with the line before, as "3." may: what else numbers a line is of a list.
      if (/^[^\d(]/u.test(piece.text) || !LABEL.test(piece.text) || piece.lie.start < before.body - 0.5 * piece.size) begins.push(start);
    });
  }
  return begins;
}

/** So many lines with a name each are a list of names. */
const NAMES = 4;

/** What changed from one text of notes to another, and which word is which. */
export function compareNoteTexts(older: NoteText, newer: NoteText, params: FlowParams): FlowOutcome {
  // On one sheet there is little text: it takes no time worth limiting.
  const { match } = matchTokens(older.tokens, newer.tokens, params.diff, { now: () => 0, deadline: Infinity });
  numbersWithText(match, older, newer);
  return flowOutcome(older, newer, match, params);
}

/**
 * A number is that of the note its text is: one is as good as another where
 * words are paired, so each goes to the note that has most of the words of
 * its own. Where nothing of them is left, the number is none of the new ones.
 */
function numbersWithText(match: Int32Array, older: NoteText, newer: NoteText): void {
  // A note reaches from its number to the next one, or to where the lines end.
  const notesOf = (text: NoteText) => {
    let note = 0;
    return Int32Array.from(text.tokens, (_, i) => (text.numbers.has(i) || (i > 0 && text.blocks[i] !== text.blocks[i - 1]) ? ++note : note));
  };
  const [was, is] = [notesOf(older), notesOf(newer)];
  /** For each note of the old text: how many of its words are in which note of the new one. */
  const found = new Map<number, Map<number, number>>();
  match.forEach((j, i) => {
    if (j < 0 || older.numbers.has(i) || !older.tokens[i]!.word) return;
    const notes = found.get(was[i]!) ?? new Map<number, number>();
    found.set(was[i]!, notes.set(is[j]!, (notes.get(is[j]!) ?? 0) + 1));
  });
  const numberOf = new Map([...newer.numbers.keys()].map((j) => [is[j]!, j] as const));
  for (const i of older.numbers.keys()) match[i] = -1;
  // The numbers rise, as the words do: none is passed by a word that came before it.
  let last = -1;
  match.forEach((j, i) => {
    if (older.numbers.has(i)) {
      const [note] = [...(found.get(was[i]!) ?? [])].sort((p, q) => q[1] - p[1])[0] ?? [];
      const number = note === undefined ? undefined : numberOf.get(note);
      if (number === undefined || number <= last) return;
      match[i] = number;
      last = number;
    } else if (j >= 0) last = j;
  });
}
