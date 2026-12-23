import type { FlowParams } from '../params';
import { pairsBetween } from './tokens';
import { bodyFrom, clauseAt, firstsOf, type FlowSide } from './units';

/** Where the words of a sentence begin: after the number it has as an item of a list, or as a clause. */
function wordsFrom(side: FlowSide, from: number, to: number): number {
  const body = bodyFrom(side, from, to);
  return body === from && from + 1 < to && clauseAt(side, from) ? from + 1 : body;
}

function wordCount({ tokens }: FlowSide, from: number, to: number): number {
  let words = 0;
  for (let at = from; at < to; at++) if (tokens[at]!.word) words++;
  return words;
}

/**
 * The comparison word by word takes the words as they come, whatever
 * sentence they are in: of 「The Supplier shall give …」, with 「The Contractor
 * shall check …」 put in before 「The Contractor shall give …」, it finds the
 * first word in the sentence that is new, and the rest in the one after it.
 *
 * Each sentence of `side` whose words are in several of `other`: where one of
 * those has all of its words, or all but a few, it is that sentence, and its
 * words are paired with that one alone. (All but a few: of neither the
 * sentence nor any of the others are `minKept` of the words in that other and
 * not in the one.) A sentence that was made two of stays as it is, since each
 * half is needed; and so does one that has little in common with any of them.
 *
 * `match` is for this side, `back` for the other. `left` is told of every
 * word that was let go of, or paired anew.
 */
export function settle(
  match: Int32Array,
  back: Int32Array,
  side: FlowSide,
  other: FlowSide,
  params: Pick<FlowParams, 'diff' | 'sentences'>,
  left: (at: number) => void,
): void {
  const { minKept, minSame } = params.sentences;
  const { tokens } = side;
  const first = firstsOf(side);
  const otherFirst = firstsOf(other);
  /** How many words a sentence of the other text has, its number aside. */
  const otherWords = (v: number) => {
    const end = otherFirst[v + 1]!;
    return wordCount(other, wordsFrom(other, otherFirst[v]!, end), end);
  };
  for (let u = 0; u + 1 < first.length; u++) {
    const from = first[u]!;
    const to = first[u + 1]!;
    const body = wordsFrom(side, from, to);
    /** The sentences its words are in, and how many of them are in each. */
    const found = new Map<number, number>();
    for (let i = from; i < to; i++) {
      if (match[i]! < 0) continue;
      const v = other.units[match[i]!]!;
      found.set(v, (found.get(v) ?? 0) + (i >= body && tokens[i]!.word ? 1 : 0));
    }
    if (found.size < 2) continue;

    // What it can be paired with: what lies between the words that the sentences around it are paired with.
    let before = from - 1;
    while (before >= 0 && match[before]! < 0) before--;
    let after = to;
    while (after < tokens.length && match[after]! < 0) after++;
    const low = before < 0 ? 0 : match[before]! + 1;
    const high = after === tokens.length ? other.tokens.length : match[after]!;

    let best: { v: number; words: number; pairs: Map<number, number> } | null = null;
    for (const [v] of [...found].sort((p, q) => q[1] - p[1] || p[0] - q[0]).slice(0, 3)) {
      const start = Math.max(low, otherFirst[v]!);
      const end = Math.min(high, otherFirst[v + 1]!);
      const pairs = new Map(pairsBetween(tokens, from, to, other.tokens, start, end, params.diff.maxEditLength));
      let words = 0;
      for (const i of pairs.keys()) if (i >= body && tokens[i]!.word) words++;
      if (!best || words > best.words) best = { v, words, pairs };
    }
    if (!best) continue;
    const { v: partner, pairs } = best;
    const own = wordCount(side, body, to);
    if (best.words < minSame * Math.min(own, otherWords(partner))) continue;

    /** The words that only another of them has; also a mark, where that is all there is of the other (「—」 in a cell). */
    const only = new Map<number, number>();
    for (let i = body; i < to; i++) {
      const v = match[i]! < 0 ? partner : other.units[match[i]!]!;
      if (v !== partner && !pairs.has(i) && (tokens[i]!.word || found.get(v) === 0)) only.set(v, (only.get(v) ?? 0) + 1);
    }
    if ([...only].some(([v, words]) => words >= minKept * Math.min(own, otherWords(v)))) continue;

    // Those that are in it already stay as they are, unless more of them can
    // be: paired anew they may come out in other places of the sentence, no
    // longer one after another.
    const isIn = (i: number) => match[i]! >= 0 && other.units[match[i]!] === partner;
    let already = 0;
    for (let i = from; i < to; i++) if (isIn(i)) already++;
    const anew = pairs.size > already;
    for (let i = from; i < to; i++) {
      if (!anew && isIn(i)) continue;
      if (match[i]! >= 0) back[match[i]!] = -1;
      match[i] = -1;
      left(i);
    }
    if (!anew) continue;
    for (const [i, j] of pairs) {
      match[i] = j;
      back[j] = i;
    }
  }
}
