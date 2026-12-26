import type { Known } from '../report';

/** Between the cells of the row a legend has for a mark: as wide as the letters they are written in. */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const joined = (words: readonly string[]) => words.join(WIDE.test(words.join('')) ? '／' : ' / ');
/** A row no longer than this is a name. */
const SHORT = 16;
/** A cell of fewer letters is a number or a sign: what the mark is called comes after it. */
const FEW = 3;

/** What the sheet calls a mark, by its whole row; or, of a long one, by the first cells of it that say something. */
function nameOf(words: readonly string[], whole: boolean): string {
  const all = joined(words);
  if (whole || all.length <= SHORT) return all;
  const at = words.findIndex((word, n) => words.slice(0, n + 1).join('').length >= FEW && word !== '');
  return joined(words.slice(0, at + 1));
}

/** What the marks of a change are called: by as much as tells the two apart. `whole`: all that the sheet says of them. */
export function markNames({ old, new: now }: NonNullable<Known['mark']>, whole = false): { old: string | null; new: string | null } {
  const by = (all: boolean) => ({ old: old && nameOf(old, all), new: now && nameOf(now, all) });
  const names = by(whole);
  return names.old === names.new ? by(true) : names;
}

/** Whether the two are one and the same, that went elsewhere or was turned. */
export const isSameMark = ({ old, new: now }: NonNullable<Known['mark']>): boolean => old !== null && now !== null && joined(old) === joined(now);
