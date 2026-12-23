// Which of two files is the newer one, by their names: for two files chosen
// together whose dates do not say (see orderingSlotsReducer). The system
// hands them over in its own order, which says nothing; people name versions
// so that they can tell them apart, and the names often say it.

/** Words for the older and the newer of two versions, as names have them. */
const OLDER_WORDS = ['旧', 'old', 'before', 'previous', 'prev', 'draft', '改訂前', '修正前', '変更前', '前回', '前年', '修订前', '修改前', '变更前', '初版', '初稿'];
const NEWER_WORDS = ['新', 'new', 'after', 'current', 'latest', 'final', '改訂後', '修正後', '変更後', '今回', '本年', '今年', '確定', '修订后', '修改后', '变更后', '定稿'];
/**
 * Words for a change made to a version: the name that has one is the newer
 * (A-04_初版 and A-04_変更1, 契約書 and 契約書_改定版). Not where 前 follows:
 * 変更前 is the version before the change, and is among the words above.
 */
const CHANGE_WORDS = ['改訂', '改定', '修正', '訂正', '変更', '修订', '修改', '变更', '更正'];
const CHANGED = new RegExp(`(${CHANGE_WORDS.join('|')})(?!前)`, 'u');

/** The name has the word: a word in Latin letters whole, not inside another one (no "old" in "holder"). */
function hasWord(name: string, word: string): boolean {
  if (!/^[a-z]+$/u.test(word)) return name.includes(word);
  return new RegExp(`(^|[^a-z])${word}([^a-z]|$)`, 'u').test(name);
}

/** A name as it is compared: without its extension, full-width forms and capitals alike. */
const stem = (name: string) => name.replace(/\.[^.]+$/u, '').normalize('NFKC').toLowerCase();

/** The last number in a text, or null. */
function lastNumber(text: string): number | null {
  const all = text.match(/\d+/gu);
  return all ? Number(all[all.length - 1]) : null;
}

/**
 * Whether the file named `a` is the newer of the two, by what tells the
 * names apart: a larger number (v10 against v9, 第3版 against 第2版, a later
 * date written in the name), a word only one of them has (新／旧, 今回／前回,
 * new／old, final／draft, 初版 against anything else), a word for a change
 * that only one of them has (変更, 改定, 修订), or a later letter after a word for a revision
 * (rev B against rev A). Null where the names do not say, or say both.
 */
export function newerByName(a: string, b: string): boolean | null {
  const [x, y] = [stem(a), stem(b)];
  if (x === y) return null;
  // The part that differs: the same beginning and end taken off, but a
  // number not cut in two (9 and 10 are read whole).
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) head++;
  while (head > 0 && /\d/u.test(x[head - 1]!)) head--;
  let tail = 0;
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
  while (tail > 0 && /\d/u.test(x[x.length - tail]!)) tail--;
  const p = x.slice(head, x.length - tail);
  const q = y.slice(head, y.length - tail);
  const [m, n] = [lastNumber(p), lastNumber(q)];
  if (m !== null && n !== null && m !== n) return m > n;
  // A word only one of the two names has, read in the whole name: in
  // 改訂後 and 改訂前 only the last letter differs.
  const only = (one: string, other: string, words: readonly string[]) =>
    words.some((word) => hasWord(one, word) && !hasWord(other, word));
  const changed = (one: string, other: string) => CHANGED.test(one) && !CHANGE_WORDS.some((word) => other.includes(word));
  const xNewer = only(x, y, NEWER_WORDS) || only(y, x, OLDER_WORDS) || changed(x, y);
  const yNewer = only(y, x, NEWER_WORDS) || only(x, y, OLDER_WORDS) || changed(y, x);
  if (xNewer !== yNewer) return xNewer;
  // A single letter, only after what names a revision: plan_A and plan_B
  // may be two parts as well as two versions.
  const revision = /(rev|revision|ver|version|版|改訂|改)[\s._-]*$/u.test(x.slice(0, head));
  const [r, s] = [p.trim(), q.trim()];
  if (revision && /^[a-z]$/u.test(r) && /^[a-z]$/u.test(s)) return r > s;
  return null;
}
