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

export function tokenize(stream: Stream, locale: string): Token[] {
  const { text } = stream;
  const tokens: Token[] = [];
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
  for (const { segment, index, isWordLike } of segmenter.segment(text)) {
    if (segment.trim() === '') continue;
    const token = {
      text: segment,
      alt: null,
      start: index,
      end: index + segment.length,
      word: isWordLike === true,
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
