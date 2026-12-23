import { diffArrays } from 'diff';
import { CIRCLED } from '../normalize';
import { shownText, type Stream } from './stream';

// The words of the text. Japanese and Chinese have no spaces between words:
// Intl.Segmenter knows where the words are all the same.

export interface Token {
  text: string;
  /**
   * The word as it would read if the hyphen at a line's end belonged to it
   * ("well-known" broken after "well-"); null where there was none. Whether
   * it does cannot be told from one file, so such a word is the same as
   * either reading in the other file.
   */
  alt: string | null;
  /** Where it stands in the stream's text. */
  start: number;
  end: number;
  /** A word or a number; false for punctuation and symbols. */
  word: boolean;
}

export const sameToken = (a: Token, b: Token): boolean =>
  a.text === b.text ||
  ((a.alt !== null || b.alt !== null) &&
    (a.alt === b.text || b.alt === a.text || (a.alt !== null && a.alt === b.alt)));

/**
 * The words that two stretches (a word's place, and the place after the last
 * one) have in common, in the order of both: which of `a` is which of `b`.
 * None where it would take more than `maxEditLength` words taken out and put in.
 */
export function pairsBetween(
  a: readonly Token[],
  from: number,
  to: number,
  b: readonly Token[],
  bFrom: number,
  bTo: number,
  maxEditLength = Infinity,
): [number, number][] {
  const pairs: [number, number][] = [];
  let i = from;
  let j = bFrom;
  for (const change of diffArrays(a.slice(from, to), b.slice(bFrom, bTo), { comparator: sameToken, maxEditLength }) ?? []) {
    if (change.added) j += change.count;
    else if (change.removed) i += change.count;
    else for (let t = 0; t < change.count; t++) pairs.push([i++, j++]);
  }
  return pairs;
}

const HYPHEN = /^[-‐]$/;
/**
 * A plus or minus sign, as tables write them: 「△」「▲」 (and 「▽」「▼」) are a
 * minus in Japanese accounts, and a minus often comes out of a PDF as a dash.
 */
const SIGN = /^[-+−±△▲▽▼–]$/u;
/** What may stand right before a sign that belongs to the number after it. */
const OPENER = /^[(\[{（［｛「『【〔〈《:：=＝/／,，、;；~〜～]$/u;
/** A word that ends so stands with a sign after it for a sum or a range (「1+1」, 「x-1」). */
const LATIN_END = /[\p{Script=Latin}\d]$/u;

/** 「1/4」 (and 「1/2in」), with a whole number before it 「5 1/4」, "5-1/4", "3'-6 1/2". */
const FRACTION = /(?<![\d.,/]|[^'’′\s]-)(?:\d{1,3}[ -](?=\d{1,2}\/\d{1,2}(?!\d)))?(\d{1,4})\/(\d{1,4})(?![\d/]|[.,-]\d)/gu;
/** What the parts of an inch, or of anything, are counted in. */
const PARTS: ReadonlySet<number> = new Set([2, 3, 4, 5, 6, 8, 10, 12, 16, 32, 64]);

/**
 * Makes one word of each fraction, and of the whole number before it: 「5 1/4」
 * changed to 「6 1/4」 is not 「5 → 6」. A date is none (「2026/11/28」), nor are
 * two values with one unit (「100/200V」); and nothing goes on into the next
 * cell of a table.
 */
function withFractions(tokens: readonly Token[], { text, breaks }: Stream): Token[] {
  const out: Token[] = [];
  let next = 0;
  for (const match of text.matchAll(FRACTION)) {
    const [above, below] = [Number(match[1]), Number(match[2])];
    const isPart = above < below && PARTS.has(below);
    const end = match.index + match[0].length;
    const isParted = (from: number) => breaks.some((at) => at > from && at < end);
    let start = match.index;
    // 「5 7/3」 is two numbers, and so is 「3」 in one cell with 「1/2」 in the next.
    const whole = match[0].length - `${match[1]}/${match[2]}`.length;
    if (whole > 0 && (!isPart || isParted(start))) start += whole;
    while (next < tokens.length && tokens[next]!.end <= start) out.push(tokens[next++]!);
    let to = next;
    while (to < tokens.length && tokens[to]!.start < end) to++;
    const [first, last] = [tokens[next], tokens[to - 1]];
    // From the beginning of a word (a sign may stand before it) to the end of one (「1/2in」).
    if (!first || !last || to - next < 2 || isParted(start)) continue;
    if (first.start !== start && !(first.start === start - 1 && SIGN.test(text[start - 1]!))) continue;
    if (last.end !== end && !(isPart && /^\d+\p{L}+$/u.test(last.text))) continue;
    out.push({ text: text.slice(first.start, last.end), alt: null, start: first.start, end: last.end, word: true });
    next = to;
  }
  return next === 0 && out.length === 0 ? [...tokens] : [...out, ...tokens.slice(next)];
}

/** A part of a size: figures, with a few letters or a sign to them: 「D13」, 「80A」, 「H-300」, 「125mm」, 「35°C」. */
const PART = /^[\p{Script=Latin}\p{Script=Greek}\p{Nd}.,/ ⌀±+−–%°-]*\p{Nd}[\p{Script=Latin}\p{Script=Greek}\p{Nd}.,/ %°-]*$/u;
/** …and what stands between two of them: 「φ8@200」, 「H-300×150×6.5×9」, 「100±5」. */
const JOINT = /^[@×✕*±]$/u;
/** What a number is of, or is counted in, where that is no word: 「@200」, 「§5」, 「#4」; 「5%」, 「35°C」. */
const BEFORE = /^[@§#№]$/u;
const AFTER = /^[%‰°]$/u;
/** 「3.5kN/m2」, 「5t/日」: of what so much is. */
const PER = /^(?:\p{Script=Latin}{1,3}\d?|[日時时分秒年月人回台天])$/u;
/** The number of a note or a table, and a colon, are no time of day: 「注1:20」. */
const LABELLED = /(?:注記?|備考|备注|[説说]明|[表図图式例※*]|\b(?:tab(?:le)?|fig(?:ure)?|notes?|no|item|step)\.?)\s*$/iu;

/**
 * Makes one word of what is one thing: a size, bars and their spacing, a
 * number with the sign it is counted in, a date, the time of day. 「φ8@200」
 * changed to 「φ10@150」 is not 「φ8 → φ10」 and 「200 → 150」, nor is 「5% → 6%」
 * 「5 → 6」. Nothing goes on into the next cell of a table.
 */
function withSizes(tokens: readonly Token[], { text, breaks }: Stream): Token[] {
  let b = 0;
  /** For each: how far after the one before it it stands; not at all, where the layout parts them. */
  const gaps = tokens.map((token, i) => {
    const before = tokens[i - 1];
    if (!before) return Infinity;
    while (b < breaks.length && breaks[b]! <= before.start) b++;
    return b < breaks.length && breaks[b]! <= token.start ? Infinity : token.start - before.end;
  });
  const is = (at: number, what: RegExp) => gaps[at] === 0 && what.test(tokens[at]!.text);
  const out: Token[] = [];
  for (let from = 0; from < tokens.length; ) {
    const first = tokens[from]!;
    let to = from + 1;
    if (/^\d{1,4}$/u.test(first.text) && is(to, /^\/$/u) && is(to + 1, /^\d{1,2}$/u) && is(to + 2, /^\/$/u) && is(to + 3, /^\d{1,4}$/u)) {
      to += 4;
    } else if (/^\d{1,2}$/u.test(first.text) && is(to, /^:$/u) && is(to + 1, /^\d{2}$/u)) {
      if (!LABELLED.test(text.slice(Math.max(0, first.start - 12), first.start))) to += 2;
    } else {
      if (BEFORE.test(first.text) && is(to, /^\d/u)) to++;
      for (const begun = PART.test(tokens[to - 1]!.text); begun; ) {
        if (is(to, AFTER) || (gaps[to] === 1 && /^[%‰]$/u.test(tokens[to]!.text))) {
          to += tokens[to]!.text === '°' && is(to + 1, /^[CFK]$/u) ? 2 : 1;
        } else if (is(to, JOINT) && is(to + 1, tokens[to]!.text === '@' ? /^\d/u : PART)) {
          to += 2;
        } else if (is(to, /^\/$/u) && /\p{L}$/u.test(tokens[to - 1]!.text) && is(to + 1, PER)) {
          to += 2;
        } else break;
      }
    }
    const last = tokens[to - 1]!;
    // 「5 %」 is 「5%」.
    out.push(to === from + 1 ? first : { text: text.slice(first.start, last.end).replace(/ (?=[%‰]$)/u, ''), alt: null, start: first.start, end: last.end, word: true });
    from = to;
  }
  return out;
}

export function tokenize(stream: Stream, locale: string): Token[] {
  const { text } = stream;
  let tokens: Token[] = [];
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
  for (const { segment, index, isWordLike } of segmenter.segment(text)) {
    if (segment.trim() === '') continue;
    const token = {
      text: segment,
      alt: null,
      start: index,
      end: index + segment.length,
      // A number in a circle is a sign to the segmenter.
      word: isWordLike === true || CIRCLED.includes(segment),
    };
    // "well" "-" "known" with nothing between them is one word.
    const hyphen = tokens.at(-1);
    const head = tokens.at(-2);
    if (
      token.word &&
      hyphen &&
      head &&
      head.word &&
      HYPHEN.test(hyphen.text) &&
      head.end === hyphen.start &&
      hyphen.end === token.start
    ) {
      tokens.pop();
      head.text += hyphen.text + token.text;
      head.end = token.end;
      continue;
    }
    // 「△13.1」 is one number: changed to 「△19.1」, it is not 「13.1 → 19.1」.
    // The sign touches it, and stands where a number starts: after a space,
    // a bracket or the like, or a word of Japanese, which has no space before it.
    const sign = hyphen;
    if (
      token.word &&
      /^\d/.test(token.text) &&
      sign &&
      SIGN.test(sign.text) &&
      sign.end === token.start &&
      (!head ||
        head.end < sign.start ||
        (head.word ? !LATIN_END.test(head.text) : OPENER.test(head.text)))
    ) {
      sign.text += token.text;
      sign.end = token.end;
      sign.word = true;
      continue;
    }
    tokens.push(token);
  }

  tokens = withSizes(withFractions(tokens, stream), stream);

  // Words that a line break went through.
  let t = 0;
  for (const join of stream.joins) {
    while (t < tokens.length && tokens[t]!.end <= join) t++;
    const token = tokens[t];
    if (!token || token.start >= join) continue;
    const base = token.alt ?? token.text;
    // Earlier joins in this word have already made it longer.
    const at = join - token.start + (base.length - token.text.length);
    token.alt = `${base.slice(0, at)}-${base.slice(at)}`;
  }
  return tokens;
}

/** The text from one token to another (the last one not included), as it is shown. */
export function textOf(stream: Stream, tokens: readonly Token[], from: number, to: number): string {
  return to <= from ? '' : shownText(stream, tokens[from]!.start, tokens[to - 1]!.end);
}
