// Which language the sheets are written in, as far as their letters tell: what
// the tool writes for the change history is put in that, whatever its user
// has the page in. Many read a Japanese drawing with the page in Chinese, and
// the history goes with the drawing.

/** 'han': Han characters and no kana, Chinese as a rule. */
export type SheetLanguage = 'ja' | 'han' | 'en';

export interface LetterTally {
  kana: number;
  han: number;
  latin: number;
  /** Words that English has and its neighbours have not. */
  english: Set<string>;
}

export const noLetters = (): LetterTally => ({ kana: 0, han: 0, latin: 0, english: new Set() });

const ENGLISH = /\b(?:the|and|of|with|see|shall|from|all|by|note|notes|to)\b/gi;

export function tallyLetters(tally: LetterTally, texts: Iterable<{ text: string }>): void {
  for (const { text } of texts) {
    tally.kana += text.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
    tally.han += text.match(/\p{Script=Han}/gu)?.length ?? 0;
    tally.latin += text.match(/\p{Script=Latin}/gu)?.length ?? 0;
    for (const word of text.match(ENGLISH) ?? []) tally.english.add(word.toLowerCase());
  }
}

/** Null where the letters do not tell. */
export function languageOf({ kana, han, latin, english }: LetterTally): SheetLanguage | null {
  // A name or two in kana stand on many a Chinese drawing of a Japanese firm.
  if (kana >= 3 && kana >= 0.02 * han) return 'ja';
  if (han >= 5 && han >= 0.05 * latin) return 'han';
  return english.size >= 3 ? 'en' : null;
}
