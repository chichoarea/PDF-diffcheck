// The names of two versions of a file are often the same but for a few
// characters near the end. Cut short at the end, as a long name is where
// there is little room, both read the same and nothing tells which is which.

/** How much of what the names have in common is kept with the part that differs. */
const BEFORE = 4;
const WORD = /[0-9A-Za-z]/;
const SEPARATOR = /[\s\-_.]/u;

/**
 * Each name in two parts: what may be cut short, and the part that tells the
 * two apart, which is to stay in sight. The second begins a little before
 * the names begin to differ, and not in the middle of a word or a number:
 * at the start of the word they differ in if that is close enough, else at
 * the start of the word it is in.
 */
export function tellApart(older: string, newer: string): [[string, string], [string, string]] {
  if (older === newer) return [[older, ''], [newer, '']];
  const a = [...older];
  const b = [...newer];
  let common = 0;
  while (common < a.length && common < b.length && a[common] === b[common]) common++;
  const within = (at: number) => at > 0 && WORD.test(a[at - 1]!) && WORD.test(a[at]!);
  let cut = Math.max(0, common - BEFORE);
  if (within(cut)) {
    // In the middle of a word: on to the start of the next one, if that is
    // not past where they differ…
    let ahead = cut;
    while (ahead < common && within(ahead)) ahead++;
    while (ahead < common && SEPARATOR.test(a[ahead]!)) ahead++;
    if (!within(ahead)) cut = ahead;
    // …else back to the start of this one.
    else while (within(cut)) cut--;
  }
  const parts = (name: string[]): [string, string] => [name.slice(0, cut).join(''), name.slice(cut).join('')];
  return [parts(a), parts(b)];
}
