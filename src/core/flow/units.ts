import { isClause } from './numbers';
import { LABEL, type Stream } from './stream';
import type { Token } from './tokens';

// What counts as "one sentence": changes within one are reported as one item.
// A sentence ends at its full stop. Text without one (a heading, a list item,
// a cell of a table) ends where the layout says something new begins.

/** These end a sentence wherever they stand. */
const STOPS = new Set(['。', '!', '?', '！', '？']);
/** What may still follow a stop and belong to the sentence: closing brackets and quotes. */
const CLOSERS = /^[)\]}」』】〕〉》）］｝"'”’]$/u;
/** Brackets: a full stop between a pair of them ends no sentence. */
const OPENS = /^[([{「『【〔〈《]$/u;
const CLOSES = /^[)\]}」』】〕〉》]$/u;
/** A full stop after one of these is no end of a sentence. */
const ABBREVIATIONS = new Set([
  'e.g', 'i.e', 'etc', 'vs', 'cf', 'al', 'no', 'nos', 'fig', 'figs', 'eq', 'eqs', 'sec', 'ch', 'vol',
  'dr', 'mr', 'mrs', 'ms', 'prof', 'inc', 'ltd', 'co', 'st', 'approx', 'art', 'para', 'pp', 'p',
  'reinf', 'conc', 'dia', 'galv', 'horiz', 'vert', 'struct', 'arch', 'mech', 'elec', 'thk', 'incl',
]);
/** …nor after one of these where a number comes next: "Tab. 5", "Dec. 3". */
const BEFORE_NUMBER = new Set([
  'tab', 'tabs', 'eqn', 'eqns', 'ref', 'refs', 'sect', 'chap', 'cl', 'par', 'pt', 'app', 'dwg', 'dwgs', 'rev', 'ver', 'std', 'rm',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);
const STARTS_SENTENCE = /^[\p{Lu}\p{Lo}\p{N}([「『"'“‘]/u;

function endsSentence(tokens: readonly Token[], at: number): boolean {
  const token = tokens[at]!;
  if (STOPS.has(token.text)) return true;
  if (token.text !== '.') return false;
  // What follows, past any brackets and quotes that close right after the stop.
  let k = at + 1;
  while (k < tokens.length && CLOSERS.test(tokens[k]!.text) && tokens[k]!.start === tokens[k - 1]!.end) k++;
  const next = tokens[k];
  if (!next) return true;
  // "3.5", "a.b": no space after the stop.
  if (k === at + 1 && next.start === token.end) return false;
  const before = tokens[at - 1];
  if (before && before.end === token.start) {
    const word = before.text.toLowerCase();
    if (ABBREVIATIONS.has(word) || (BEFORE_NUMBER.has(word) && /^\d/u.test(next.text))) return false;
    // An initial: "J. Smith".
    if (/^\p{Lu}$/u.test(before.text)) return false;
  }
  return STARTS_SENTENCE.test(next.text);
}

/**
 * The number of the sentence each token is in. Sentences are counted from 0
 * in reading order; the numbers never go down.
 */
export function unitsOf(stream: Stream, tokens: readonly Token[]): Int32Array {
  const units = new Int32Array(tokens.length);
  let unit = 0;
  let ended = false;
  /** How many brackets are open. */
  let depth = 0;
  let b = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (i > 0) {
      // A break of the layout between the token before and this one.
      while (b < stream.breaks.length && stream.breaks[b]! <= tokens[i - 1]!.start) b++;
      const broken = b < stream.breaks.length && stream.breaks[b]! <= token.start;
      // Whatever was open: a bracket does not reach over a break.
      if (broken) depth = 0;
      if (broken || (ended && !CLOSERS.test(token.text))) {
        unit++;
        ended = false;
      }
    }
    units[i] = unit;
    if (OPENS.test(token.text)) depth++;
    else if (CLOSES.test(token.text)) depth = Math.max(0, depth - 1);
    // "…(the two can be parted.) and so on": the sentence goes on.
    else if (depth === 0 && endsSentence(tokens, i)) ended = true;
  }
  return units;
}

/** A text as it is compared: its words, and the number of the sentence each of them is in. */
export interface FlowSide {
  stream: Stream;
  tokens: readonly Token[];
  units: Int32Array;
  /** Where the text is put together from what stands in several places (the notes of a sheet): in which of them each word is… */
  blocks?: Int32Array;
  /**
   * …and of which note, or item of a note, and how far down the list that is
   * (see notes/match.ts). What was put in in two places, or two notes put in
   * one after the other, are two changes; a note with its items is one.
   */
  notes?: Int32Array;
  depths?: Int32Array;
}

/** The first word of each sentence, by its number; and after the last one, where the text ends. */
export function firstsOf({ tokens, units }: FlowSide): Int32Array {
  const count = tokens.length === 0 ? 0 : units[tokens.length - 1]! + 1;
  const first = new Int32Array(count + 1).fill(tokens.length);
  for (let i = tokens.length - 1; i >= 0; i--) first[units[i]!] = i;
  return first;
}

/** Whether a sentence begins at this word with the number of a clause: 「9.4 Neither party …」. */
export function clauseAt({ stream, tokens, units }: FlowSide, at: number): boolean {
  const token = tokens[at];
  if (!token || (at > 0 && units[at] === units[at - 1])) return false;
  return isClause(token.text, stream.text.slice(token.end, token.end + 8).trimStart());
}

/**
 * Where the text of a sentence (the words from…to) begins: after the number
 * it has as an item of a list, if it has one. A number and nothing else is
 * its own text.
 */
export function bodyFrom({ stream, tokens }: FlowSide, from: number, to: number): number {
  if (from >= to) return from;
  const start = tokens[from]!.start;
  const label = LABEL.exec(stream.text.slice(start, tokens[to - 1]!.end))?.[0];
  let at = from;
  if (label !== undefined) while (at < to && tokens[at]!.end <= start + label.length) at++;
  return at < to ? at : from;
}
