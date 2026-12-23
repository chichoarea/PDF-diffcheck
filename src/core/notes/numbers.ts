import { isClause, ordinal } from '../flow/numbers';
import { isWhole, type ChangeItem } from '../report';
import { headOf, isLead, leadOf } from './lines';
import type { NoteText } from './match';

// The notes that have another number: told once for a list, not one by one.

/** A note that has another number: the words that stand for it in the two texts, and what it was and is. */
export interface Renumbered {
  old: number;
  new: number;
  was: string;
  is: string;
}

type Numbers = Pick<NoteText, 'numbers' | 'blocks'>;

/** The order of the katakana in 「いろは」, which older documents number their lists by. */
const IROHA = 'イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセス';

/** The number itself, without what stands around it: 「イ」 of 「(イ)」. */
const BARE = /[\p{L}\p{N}]+(?:\.\d+)*/u;
const bare = (number: string) => BARE.exec(number)?.[0] ?? '';

/** How a list writes its numbers: 「(ア)」 as 「(ア…)」, whatever number it is. */
function styleOf(number: string): string {
  const own = bare(number);
  return number.replace(own, `${ordinal(own)?.kind ?? ''}…`);
}

/** Whether a number may come after another in one list; so may any that is not known for its place in an order. */
function comesAfter(last: string, next: string): boolean {
  const [a, b] = [ordinal(bare(last)), ordinal(bare(next))];
  if (!a || !b) return !a && !b;
  if (a.kind !== b.kind) return false;
  const at = IROHA.indexOf(bare(next));
  if (at > 0 && at === IROHA.indexOf(bare(last)) + 1) return true;
  for (let level = 0; level < Math.max(a.levels.length, b.levels.length); level++) {
    const ahead = (b.levels[level] ?? 0) - (a.levels[level] ?? 0);
    if (ahead !== 0) return ahead > 0;
  }
  return false;
}

/** Whether a number is the very next one: 「4.2」 after 「4.1」, and 「5.1」 after 「4.6」. */
function comesNext(last: string, next: string): boolean {
  const [a, b] = [ordinal(bare(last)), ordinal(bare(next))];
  if (!a || !b || a.kind !== b.kind) return false;
  const at = IROHA.indexOf(bare(next));
  if (at > 0 && at === IROHA.indexOf(bare(last)) + 1) return true;
  const level = b.levels.findIndex((value, n) => value !== a.levels[n]);
  return level >= 0 && b.levels[level] === (a.levels[level] ?? 0) + 1 && b.levels.slice(level + 1).every((value) => value === 1);
}

/** The same all through: 「・」 before each item of a list, and 「●」 now. */
export const isOneChange = (run: readonly Renumbered[]): boolean => run.every(({ was, is }) => was === run[0]!.was && is === run[0]!.is);

/**
 * The notes that have another number, list by list: as far as it goes in one
 * note, its numbers written alike and rising, the ones before as those now. A
 * list within a list is one of its own, and the outer one goes on after it.
 * What came from elsewhere is none of it: from another note, where it does not
 * go right on there; or as told (`moved`, by the numbers of a note).
 */
export function numberedAnew(older: Numbers, newer: Numbers, back: Int32Array, moved: (old: number, now: number) => boolean = () => false): Renumbered[][] {
  const runs: Renumbered[][] = [];
  const open = new Map<string, Renumbered[]>();
  for (const [j, now] of newer.numbers) {
    const i = back[j]!;
    const before = i < 0 ? undefined : older.numbers.get(i);
    if (!before || (before.head === now.head && before.number === now.number)) continue;
    // 「注」 is said with its number only where that is the change, or there is none.
    const all = before.head !== now.head || before.number === '' || now.number === '';
    const [was, is] = [before, now].map(({ lead, number }) => (all ? lead : number)) as [string, string];
    const one = { old: i, new: j, was, is };
    const list = `${newer.blocks[j]} ${styleOf(was)} ${styleOf(is)} ${moved(i, j)}`;
    const run = open.get(list);
    const last = run?.at(-1);
    const goesOn = (a: Renumbered) => (older.blocks[a.old] === older.blocks[i] ? comesAfter : comesNext)(a.was, was) && comesAfter(a.is, is);
    if (last && (isOneChange([...run!, one]) || goesOn(last))) {
      run!.push(one);
      continue;
    }
    const fresh = [one];
    open.set(list, fresh);
    runs.push(fresh);
  }
  return runs;
}

/**
 * Whether a text is the number of the note that goes on with `rest`: 「(3)」,
 * 「③」, 「8.1」 of 「8.1 本工程应…」; not 「2.5」 of 「2.5 kg」, nor a bullet.
 */
const isNumber = (text: string, rest: string): boolean =>
  /[\p{L}\p{N}]/u.test(text.slice(headOf(text).length)) && (isLead(text) || isClause(text, rest.trimStart()));

/** The numbers a list in a text begins its items with, and between which of its words they stand. */
function numbersIn(text: string): Numbers & { words: string } {
  const numbers: NoteText['numbers'] = new Map();
  let words = '';
  for (const word of text.split(/\s+|(?<=。)/u)) {
    const lead = leadOf(word).trimEnd();
    const head = headOf(word).trimEnd();
    if (lead !== '') numbers.set(numbers.size, { lead, head, number: lead.slice(head.length) });
    words += lead === '' ? word : `\n${word.slice(lead.length)}`;
  }
  return { numbers, blocks: new Int32Array(numbers.size), words };
}

/**
 * What a list in a text (a cell of a table) was numbered from and to, and is
 * now, where its numbers are all that changed: 「(イ)–(ニ)」, 「(ア)–(エ)」. Null
 * for any other change, and for one number, which says itself what it was.
 */
export function listNumbers(older: string, newer: string): [was: string, is: string] | null {
  if (older === newer) return null;
  const [a, b] = [numbersIn(older), numbersIn(newer)];
  if (a.words !== b.words || a.words.trim() === '') return null;
  const runs = numberedAnew(a, b, Int32Array.from(b.blocks, (_, n) => n));
  const [run] = runs;
  if (runs.length !== 1 || run!.length < 2) return null;
  if (isOneChange(run!)) return [run![0]!.was, run![0]!.is];
  return [`${run![0]!.was}–${run!.at(-1)!.was}`, `${run![0]!.is}–${run!.at(-1)!.is}`];
}

/**
 * For a change of nothing but numbers of notes, from which to which they
 * went, and go: the number of one, as its text begins with it; or those of a
 * list in one text, as in a cell of remarks. Null for any other change, and
 * for a list told as one item, whose values are those already.
 */
export function numbersOf(item: ChangeItem): [was: string, is: string] | null {
  const { oldValue, newValue, context } = item;
  const text = item.target === 'text' || item.target === 'table';
  if (!text || item.kind !== 'changed' || oldValue === null || newValue === null) return null;
  if (isWhole(item) || (item.parts?.length ?? 0) > 1) return null;
  const rest = context?.startsWith(newValue) ? context.slice(newValue.length) : null;
  if (rest !== null && isNumber(oldValue, rest) && isNumber(newValue, rest)) return [oldValue, newValue];
  return listNumbers(oldValue, newValue);
}
