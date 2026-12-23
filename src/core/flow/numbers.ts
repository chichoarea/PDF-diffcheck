import { CIRCLED } from '../normalize';

// What the items of a list and the clauses of a contract are numbered with.

/** The order of the katakana that number the items of a list. */
const KANA = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワ';
/** 「9.4」, 「6.4.3.5」: a clause, by its chapter and its places in it. No level is 0, or written with one in front. */
const DOTTED = /^[1-9]\d{0,2}(?:\.[1-9]\d{0,2})+$/;

export interface Ordinal {
  /** Numbers of one list are of one kind. */
  kind: '1' | '①' | 'ア' | 'a' | 'A' | '1.1';
  /** Its place in the order: one figure, or for 「9.4」 one for each level. */
  levels: number[];
}

/** What place in the order of a list a text is, if it is what lists are numbered with. */
export function ordinal(text: string): Ordinal | null {
  if (/^\d{1,3}$/.test(text)) return { kind: '1', levels: [Number(text)] };
  if (DOTTED.test(text)) return { kind: '1.1', levels: text.split('.').map(Number) };
  if (text.length !== 1) return null;
  if (CIRCLED.includes(text)) return { kind: '①', levels: [CIRCLED.indexOf(text)] };
  if (KANA.includes(text)) return { kind: 'ア', levels: [KANA.indexOf(text)] };
  if (/^[a-z]$/.test(text)) return { kind: 'a', levels: [text.charCodeAt(0)] };
  if (/^[A-Z]$/.test(text)) return { kind: 'A', levels: [text.charCodeAt(0)] };
  return null;
}

/** How a number of a list became another: at which of its levels, and by how much. */
export interface Step {
  level: number;
  by: number;
}

/** …from one to the other; null if they are not numbers of one list, or differ at more than one level (or at none). */
export function stepBetween(was: Ordinal | null, is: Ordinal | null): Step | null {
  if (!was || !is || was.kind !== is.kind || was.levels.length !== is.levels.length) return null;
  const differing = was.levels.flatMap((value, level) => (value === is.levels[level] ? [] : [level]));
  if (differing.length !== 1) return null;
  const level = differing[0]!;
  return { level, by: is.levels[level]! - was.levels[level]! };
}

/**
 * Whether a number comes next after another in a list whose numbers all
 * changed at `level`: 「9.5」 after 「9.4」; where that is the chapter,
 * 「5.2」 after 「5.1」, or 「5.1.1」, and 「6.1」 after 「5.3」.
 */
export function comesNext(last: Ordinal, next: Ordinal, level: number): boolean {
  if (last.kind !== next.kind) return false;
  for (let k = 0; k < level; k++) if (last.levels[k] !== next.levels[k]) return false;
  const ahead = next.levels[level]! - last.levels[level]!;
  if (ahead === 1) return true;
  if (ahead !== 0) return false;
  for (let k = level + 1; k < Math.max(last.levels.length, next.levels.length); k++) {
    const further = (next.levels[k] ?? 0) - (last.levels[k] ?? 0);
    if (further !== 0) return further > 0;
  }
  return false;
}

/** What follows a number that is an amount, not that of a clause: its unit (「2.5 kg」), 「以上」, a particle. */
const AMOUNT = /^(?:[\p{Ll}%‰°℃~～〜×/±+\-–—,、。)）]|\p{Script=Hiragana}|以[上下内]|未満|超|倍|年|月|日|時|分|秒|万|億|[kKMG]?[mgWVANJ](?![\p{L}])|Pa)/u;

/** Whether a number is an amount, by what comes after it. */
export const isAmount = (after: string): boolean => AMOUNT.test(after);
/** Whether what a text begins with, 「9.4」, is the number of a clause, by what comes after it. */
export const isClause = (number: string, after: string): boolean => DOTTED.test(number) && !isAmount(after) && !/^\d/.test(after);
