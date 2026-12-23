import type { RawText } from '../engine';
import { isAmount } from '../flow/numbers';
import { flowRuns, isCjk, lieOf, partOf, widthOf, type FlowRun, type Lie } from '../flow/runs';
import { LABEL } from '../flow/stream';
import { center, containsPoint } from '../geometry';
import type { NoteParams } from '../params';
import type { Extent } from '../reading';
import { NO_RULES, type Rules } from './rules';

// The running text of a sheet: the lines its texts stand on, and which lines
// one under the other are a note. Text on a drawing comes in no order that
// says anything, so this goes by where it lies.

/** What a note may begin with before its number: 「注」「備考」, "NOTES:". Not 「注意」, nor 「注3階の…」. */
const HEAD = /^[([【]?(?:注記?|備考|备注|附注|説明|说明|NOTES?|Notes?|REMARKS?|Remarks?)[)\]】]?(?:[\s:.、]+|(?=[([※\d])|$)/u;
/** A number right after that, without brackets: 「注1」. */
const HEADED = /^\d{1,2}(?:[).、:]|(?=\s|$))/u;
/** 「※1」, 「*2」. (「※印は…」 speaks of the mark.) */
const STARRED = /^[※*]\s?\d{1,2}[).]?(?=\D|$)/u;
/**
 * More that notes are numbered with than the items of a document are: 「1、」
 * and 「一、」, but not of 「1、2階」 or 「一、二级」; 「1.2.」; "A.", "IV.".
 */
const NOTED =
  /^(?:[1-9]\d?(?:\.[1-9]\d?)*、(?!\d)|[一二三四五六七八九十]{1,3}、(?![一二三四五六七八九十])|[1-9]\d?(?:\.[1-9]\d?)+\.(?!\d)|(?:[A-Za-z]|[IVX]{2,4})\.(?=\s|$))/u;
/** The dots from a name to its page in a list of contents: no bullet. */
const DOTS = /^([・•.…])\1/u;

/** The word for a note that a line begins with: 「注」 of 「注(イ)」. '' where there is none. */
export const headOf = (text: string): string => HEAD.exec(text)?.[0] ?? '';

/** What a line begins with that numbers it as a note, or an item of a list: 「注(イ)」, 「(1)」, "NOTE 2."; with the space after it. '' where nothing does. */
export function leadOf(text: string): string {
  const head = headOf(text);
  const after = text.slice(head.length);
  if (DOTS.test(after)) return head;
  const number = (STARRED.exec(after) ?? (after.startsWith('※') ? null : (LABEL.exec(after) ?? NOTED.exec(after))) ?? (head === '' ? null : HEADED.exec(after)))?.[0] ?? '';
  // 「注3階の…」: neither the number of a note, nor the word for one.
  if (number === '' && (head === '' || /^\d/u.test(after))) return '';
  const end = head.length + number.length;
  return text.slice(0, end + /^\s*/u.exec(text.slice(end))![0].length);
}

/** Whether a text is the number of a note and nothing else. */
export const isLead = (text: string): boolean => text !== '' && leadOf(text) === text;

/** A piece of a line: texts that stand one after the other, with no wide gap between them. */
export interface Piece {
  raws: RawText[];
  runs: FlowRun[];
  text: string;
  lie: Lie;
  size: number;
  /** What of `text` numbers it as a note, with the space after it (see `leadOf`); '' where nothing does. */
  number: string;
  /** Where its text begins along the line, after that. */
  body: number;
  /** Where that number ends: in which of its runs, after how many of its characters; null where there is none, or nothing else. */
  lead: { run: number; chars: number } | null;
}

interface Placed {
  raws: RawText[];
  run: FlowRun;
  lie: Lie;
  /** The figures raised or lowered right after it. */
  raised: Placed[];
}

/** 「( )」: brackets that a letter may be drawn into. */
const EMPTY = /\(\s\)/gu;

/**
 * The runs of a sheet, along their lines. A letter that is drawn into empty
 * brackets is read in them: 「( )」 and a 「ア」 of its own there are 「(ア)」 to
 * whoever sees them. Slanted text is left out: it is no running text.
 */
function placedRuns(texts: readonly RawText[], page: number): Placed[] {
  const placed: Placed[] = [];
  for (const raw of texts) {
    const [run] = flowRuns([raw], page);
    if (!run || run.text === '' || Math.abs(raw.angle - Math.round(raw.angle / 90) * 90) > 1) continue;
    placed.push({ raws: [raw], run, lie: lieOf(run), raised: [] });
  }
  const drawnIn = new Set<Placed>();
  for (const one of placed) {
    let { text, edges } = one.run;
    for (const { index } of [...text.matchAll(EMPTY)].reverse()) {
      const gap = partOf(one.run, index, index + 3);
      const letter = placed.find((other) => other !== one && !drawnIn.has(other) && [...other.run.text].length <= 2 && containsPoint(gap, center(other.run.bbox)));
      if (!letter) continue;
      drawnIn.add(letter);
      one.raws.push(...letter.raws);
      const { length } = letter.run.text;
      text = text.slice(0, index + 1) + letter.run.text + text.slice(index + 2);
      edges &&= [...edges.slice(0, index + 1), ...Array.from({ length }, () => edges![index + 1]!), ...edges.slice(index + 2)];
    }
    if (text !== one.run.text) one.run = { ...one.run, text, edges };
  }
  return drawnIn.size === 0 ? placed : placed.filter((one) => !drawnIn.has(one));
}

/** How far from the end of a text (in units of its size) a raised figure begins, at most. */
const RIGHT_AFTER = 0.25;
/** Points: the ends of the texts are looked up in steps of this. */
const STEP = 8;

/** Puts each raised or lowered figure with the text it stands right after (see NoteParams.raisedLength); returns the other texts. */
function withRaised(placed: readonly Placed[], params: NoteParams): Placed[] {
  const keyOf = (turn: number, at: number) => `${turn} ${Math.round(at / STEP)}`;
  const ending = new Map<string, Placed[]>();
  for (const one of placed) {
    const key = keyOf(one.lie.turn, one.lie.end);
    const list = ending.get(key);
    if (list) list.push(one);
    else ending.set(key, [one]);
  }
  const raised = new Set<Placed>();
  for (const one of placed) {
    const { run, lie } = one;
    if ([...run.text].length > params.raisedLength) continue;
    const gapTo = (host: Placed) => Math.abs(lie.start - host.lie.end);
    const isOf = (host: Placed) => {
      if (host === one || run.size > params.raisedSize * host.run.size || gapTo(host) > RIGHT_AFTER * host.run.size) return false;
      const [top, bottom] = [Math.max(lie.across - lie.thick, host.lie.across - host.lie.thick), Math.min(lie.across, host.lie.across)];
      return bottom - top > 0.3 * lie.thick;
    };
    const hosts = [-STEP, 0, STEP].flatMap((off) => ending.get(keyOf(lie.turn, lie.start + off)) ?? []).filter(isOf);
    if (hosts.length === 0) continue;
    hosts.reduce((best, host) => (gapTo(host) < gapTo(best) ? host : best)).raised.push(one);
    raised.add(one);
  }
  for (const { raised: own } of placed) own.sort((a, b) => a.lie.across - b.lie.across);
  return raised.size === 0 ? [...placed] : placed.filter((one) => !raised.has(one));
}

/** Words this far apart on one line (in units of their size) are two labels, side by side; a number is set apart from its text. */
const APART = 0.5;

/** What may number a note, and may be an amount: 「4.1」, 「2」. */
const FIGURES = /^[1-9]\d{0,2}(?:\.[1-9]\d{0,2}){0,3}(?![\d.,])/u;

/** The numbers that come right after another in a list: after 4.1, 4.2 and 4.1.1; and 5, 5.1. */
function nextNumbers(levels: readonly number[]): string[] {
  return Array.from({ length: levels.length + 1 }, (_, level) => {
    const next = [...levels.slice(0, level), (levels[level] ?? 0) + 1];
    return [next, [...next, 1], [...next, 1, 1]].map((one) => one.join('.'));
  }).flat();
}

/**
 * The runs that begin with a figure which is no amount but the number of a
 * note, and how many letters that takes: a line begins with it, there is text
 * after it, and the number before it or after it begins a line too. (「2」 and
 * no more has to be set apart from its text, and in one column with the other.)
 */
function countedOn(lines: readonly Placed[][], params: NoteParams, rules: Rules): Map<FlowRun, number> {
  const counted = new Map<string, { run: FlowRun; lie: Lie; chars: number }[]>();
  for (const line of lines) {
    line.forEach(({ raws, run, lie }, n) => {
      const [before, next] = [line[n - 1], line[n + 1]];
      if (before && lie.start - before.lie.end <= params.gap * run.size && !rules.beside(before.lie, lie)) return;
      const number = FIGURES.exec(run.text)?.[0];
      if (number === undefined) return;
      let after = run.text.slice(number.length).trimStart();
      let isApart = /^\s/u.test(raws[0]!.str.normalize('NFKC').trimStart().slice(number.length));
      if (after === '') {
        const gap = next ? next.lie.start - lie.end : Infinity;
        if (gap > params.leadGap * run.size || rules.beside(lie, next!.lie)) return;
        after = next!.run.text;
        isApart = gap >= APART * run.size;
      }
      if (!/\p{L}{2}/u.test(after) || (!isApart && !number.includes('.'))) return;
      if (isApart ? isAmount(after) && !isCjk(after[0]) : isAmount(after) || /^\d/u.test(after)) return;
      const one = { run, lie, chars: number.length };
      const list = counted.get(number);
      if (list) list.push(one);
      else counted.set(number, [one]);
    });
  }
  const found = new Map<FlowRun, number>();
  for (const [number, ones] of counted) {
    for (const next of nextNumbers(number.split('.').map(Number))) {
      const isPlain = !number.includes('.') || !next.includes('.');
      for (const one of ones) {
        for (const other of counted.get(next) ?? []) {
          const reach = (number.includes('.') === next.includes('.') ? 1 : params.indent) * one.run.size;
          if (one.lie.turn !== other.lie.turn || (isPlain && Math.abs(one.lie.start - other.lie.start) > reach)) continue;
          found.set(one.run, one.chars).set(other.run, other.chars);
        }
      }
    }
  }
  return found;
}

const NONE: ReadonlyMap<FlowRun, number> = new Map();

/** Reads a piece again once it is whole: what it says, and where its number ends. `counted`: see `countedOn`. */
function finished({ raws, runs, size, lie }: Pick<Piece, 'raws' | 'runs' | 'size' | 'lie'>, counted = NONE): Piece {
  // With a space wherever there is room for one, also where none is written:
  // 「注1 設計…」 set apart is a number, 「注1設計…」 may be anything.
  let spaced = '';
  let text = '';
  const starts: number[] = [];
  const inText: number[] = [];
  let last: Lie | null = null;
  for (const run of runs) {
    const at = lieOf(run);
    const gap = last !== null && at.start - last.end > 0.2 * size;
    if (gap || (last !== null && (run.spaceBefore || runs[starts.length - 1]!.spaceAfter))) {
      spaced += ' ';
      if (!isCjk(text.at(-1)) && !isCjk(run.text[0])) text += ' ';
    }
    starts.push(spaced.length);
    inText.push(text.length);
    spaced += run.text;
    text += run.text;
    last = at;
  }
  const length = leadOf(spaced).trimEnd().length || (counted.get(runs[0]!) ?? 0);
  if (length === 0 || length === spaced.length) return { raws, runs, size, lie, text, number: length === 0 ? '' : text, body: lie.start, lead: null };
  const run = starts.findLastIndex((start) => start < length);
  const chars = length - starts[run]!;
  const own = runs[run]!;
  const end = inText[run]! + chars;
  const number = text.slice(0, end) + /^\s*/u.exec(text.slice(end))![0];
  // The text begins with the next run, or in this one.
  const next = chars >= own.text.length ? lieOf(runs[run + 1]!).start : lieOf({ angle: own.angle, bbox: partOf(own, chars, own.text.length) }).start;
  return { raws, runs, size, lie, text, number, body: next, lead: { run, chars } };
}

/**
 * The labels on a line: 「楼梯间　常闭」 is two. Single letters so far apart are
 * a word spaced out; and a line with a number before it is a note.
 */
export function labelsOf(piece: Piece): Piece[] {
  const labels: FlowRun[][] = [[]];
  let last: FlowRun | null = null;
  for (const run of piece.runs) {
    const gap = last ? lieOf(run).start - lieOf(last).end : 0;
    if (gap > APART * piece.size && [...last!.text].length > 1 && [...run.text].length > 1) labels.push([]);
    labels.at(-1)!.push(run);
    last = run;
  }
  if (labels.length === 1 || piece.lead) return [piece];
  const lies = labels.map((runs): Lie => ({ ...lieOf(runs[0]!), end: Math.max(...runs.map((run) => lieOf(run).end)) }));
  const labelOf = (raw: RawText) => Math.max(0, lies.findLastIndex(({ start }) => lieOf(raw).start >= start - 0.1 * piece.size));
  return labels.map((runs, n) => finished({ raws: piece.raws.filter((raw) => labelOf(raw) === n), runs, size: piece.size, lie: lies[n]! }));
}

/** The pieces the lines of a sheet are made of, down the page, and along each line. */
export function piecesOf(texts: readonly RawText[], page: number, params: NoteParams, rules: Rules = NO_RULES): Piece[] {
  const placed = withRaised(placedRuns(texts, page), params);
  placed.sort((a, b) => a.lie.turn - b.lie.turn || a.lie.across - b.lie.across || a.lie.start - b.lie.start);
  // Lines: what stands on one base line, or next to it.
  const lines: Placed[][] = [];
  let open: Placed[][] = [];
  for (const one of placed) {
    const near = (other: Placed) => 0.3 * Math.max(one.run.size, other.run.size);
    open = open.filter(([first]) => first!.lie.turn === one.lie.turn && one.lie.across - first!.lie.across <= near(first!));
    const line = open.at(-1);
    if (line) line.push(one);
    else {
      const fresh = [one];
      open.push(fresh);
      lines.push(fresh);
    }
  }
  for (const line of lines) line.sort((a, b) => a.lie.start - b.lie.start);
  const counted = countedOn(lines, params, rules);
  const pieces: Piece[] = [];
  for (const line of lines) {
    let last: { raws: RawText[]; runs: FlowRun[]; size: number; lie: Lie; said: string } | null = null;
    const close = () => {
      if (last) pieces.push(finished(last, counted));
      last = null;
    };
    for (const { raws: own, run, lie: at, raised } of line) {
      const raws = [...own, ...raised.flatMap((one) => one.raws)];
      const runs = [run, ...raised.map((one) => one.run)];
      const lie = { ...at, end: Math.max(at.end, ...raised.map((one) => one.lie.end)) };
      const text = runs.map((one) => one.text).join('');
      const before = last as { raws: RawText[]; runs: FlowRun[]; size: number; lie: Lie; said: string } | null;
      const size = Math.max(before?.size ?? 0, run.size);
      const gap = before ? lie.start - before.lie.end : 0;
      const numbered = before !== null && (leadOf(before.said).trimEnd() === before.said || counted.get(before.runs[0]!) === before.said.length);
      const same = before !== null && (numbered ? Math.min(before.size, run.size) >= params.leadSize * size : Math.abs(before.size - run.size) <= params.sizeChange * size);
      const joins = gap <= (numbered ? params.leadGap : params.gap) * size;
      if (before && same && gap >= -0.75 * size && joins && !rules.beside(before.lie, lie)) {
        before.raws.push(...raws);
        before.runs.push(...runs);
        // A line is as large as its text, whatever its number is.
        if (numbered) before.size = run.size;
        before.lie = { ...before.lie, end: Math.max(before.lie.end, lie.end) };
        before.said += (gap > 0.2 * size ? ' ' : '') + text;
        continue;
      }
      close();
      last = { raws, runs, size: run.size, lie, said: text };
    }
    close();
  }
  return pieces;
}

/**
 * Two lines begin at one place, if no further apart than this in units of
 * their size: a letter, and what that may be off as it is measured. (Text is
 * set in by whole letters, more often than not.)
 */
export const ONE_PLACE = 1.1;

/**
 * Lines that follow one another down the page, each beginning about where the
 * others do: at the edge of the note, or where the text of one of its items
 * begins. `loose`: wherever they begin, so long as they stand under the
 * others, and one may be set a little smaller. No line is drawn between them.
 */
export function blocksOf(pieces: readonly Piece[], params: NoteParams, rules: Rules = NO_RULES, loose = false): Piece[][] {
  const order = [...pieces].sort((a, b) => a.lie.turn - b.lie.turn || a.lie.across - b.lie.across || a.lie.start - b.lie.start);
  const used = new Uint8Array(order.length);
  const blocks: Piece[][] = [];
  order.forEach((first, n) => {
    if (used[n]) return;
    used[n] = 1;
    const block = [first];
    blocks.push(block);
    let { start, end } = first.lie;
    const begins = [first.lie.start, first.body];
    for (let last = first, at = n + 1; ; ) {
      let next = -1;
      for (let m = at; m < order.length; m++) {
        const piece = order[m]!;
        const step = piece.lie.across - last.lie.across;
        if (piece.lie.turn !== last.lie.turn || step > params.maxStep * last.size) break;
        if (used[m] || step < params.minStep * last.size) continue;
        const size = Math.max(piece.size, last.size);
        const from = piece.lie.start;
        if (Math.min(piece.lie.end, end) <= Math.max(from, start)) continue;
        // A number further out than all before it is that of something else.
        if (piece.lead && from < start - ONE_PLACE * size) break;
        if (Math.abs(piece.size - last.size) > (loose ? 2 : 1) * params.sizeChange * size) continue;
        if (!loose && Math.abs(from - start) > params.indent * size && !begins.some((one) => Math.abs(from - one) <= ONE_PLACE * size)) continue;
        if (rules.under(last.lie, piece.lie)) continue;
        next = m;
        break;
      }
      if (next < 0) break;
      last = order[next]!;
      used[next] = 1;
      block.push(last);
      start = Math.min(start, last.lie.start);
      end = Math.max(end, last.lie.end);
      begins.push(last.lie.start, last.body);
      at = next + 1;
    }
  });
  return blocks;
}

/** Where a block stands on its sheet. */
export const extentOf = (block: readonly Piece[]): Extent => ({
  turn: block[0]!.lie.turn,
  start: Math.min(...block.map(({ lie }) => lie.start)),
  end: Math.max(...block.map(({ lie }) => lie.end)),
  top: Math.min(...block.map(({ lie }) => lie.across - lie.thick)),
});

/** What ends a sentence, at the end of a line. */
export const STOP = /[。.;]$/u;

/**
 * Whether a block is running text, and not a label over two lines or a column
 * of names: a line of it is long, and more than one is, or one ends a
 * sentence, or it is a list.
 */
export function isNote(block: readonly Piece[], params: NoteParams): boolean {
  if (block.length < 2) return false;
  const long = block.filter((piece) => widthOf(piece.text) >= params.minWidth).length;
  if (long === 0) return false;
  return long > 1 || block.some((piece) => STOP.test(piece.text)) || block.filter((piece) => piece.number !== '').length > 1;
}
