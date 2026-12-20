import type { Stream } from './stream';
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
    if (ABBREVIATIONS.has(before.text.toLowerCase())) return false;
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
