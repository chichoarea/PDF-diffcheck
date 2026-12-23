// Which entries of one list are which of another, in order, and how much two
// lists have in common.

/** What two texts of cells are compared by: how they are spaced is not a change. */
export const keyOf = (text: string) => text.replace(/\s/gu, '');

/**
 * How many characters of two texts are not the same: those between what they
 * begin with alike and what they end with alike.
 */
export function differing(a: string, b: string): number {
  const least = Math.min(a.length, b.length);
  let start = 0;
  while (start < least && a[start] === b[start]) start++;
  let end = 0;
  while (end < least - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return a.length + b.length - 2 * (start + end);
}

/**
 * The least that pairing the entries of two lists, in order, leaves to say:
 * what `between` says of a pair, and what `alone` says of one without a pair.
 */
export function leastBetween<T>(a: readonly T[], b: readonly T[], between: (x: T, y: T) => number, alone: (x: T) => number): number {
  let row = [0];
  for (const y of b) row.push(row.at(-1)! + alone(y));
  for (const x of a) {
    const next = [row[0]! + alone(x)];
    b.forEach((y, n) => next.push(Math.min(row[n + 1]! + alone(x), next[n]! + alone(y), row[n]! + between(x, y))));
    row = next;
  }
  return row.at(-1)!;
}

/** How many of the keys of one list the other has too, each once. */
export function shared(a: readonly string[], b: readonly string[]): number {
  const count = new Map<string, number>();
  for (const key of a) count.set(key, (count.get(key) ?? 0) + 1);
  let both = 0;
  for (const key of b) {
    const left = count.get(key) ?? 0;
    if (left > 0) {
      both++;
      count.set(key, left - 1);
    }
  }
  return both;
}

/**
 * The pairs `same` says are one and the same, as many as there can be in
 * order; where there are several ways to have as many (three rows of one name
 * here, two there), the one with the most alike, by `alike` (0 to 1).
 */
export function anchors(
  m: number,
  n: number,
  same: (i: number, j: number) => boolean,
  alike: (i: number, j: number) => number = () => 0,
): [number, number][] {
  // No sum of how alike they are is worth a pair.
  const part = 1 / (Math.min(m, n) + 1);
  const worth = (i: number, j: number) => 1 + part * alike(i, j);
  const most = Array.from({ length: m + 1 }, () => new Float64Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      const without = Math.max(most[i + 1]![j]!, most[i]![j + 1]!);
      most[i]![j] = same(i, j) ? Math.max(without, most[i + 1]![j + 1]! + worth(i, j)) : without;
    }
  }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < m && j < n; ) {
    if (same(i, j) && most[i]![j] === most[i + 1]![j + 1]! + worth(i, j)) pairs.push([i++, j++]);
    else if (most[i + 1]![j]! >= most[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

/**
 * Pairs in order: the pairs `same` says are one and the same, as many as
 * there can be in order; between them, where both sides have as many, one
 * by one as they stand (a row whose name changed, in its place); else those
 * `alike` says are at least `least` alike, the most alike in order.
 */
export function align(
  m: number,
  n: number,
  same: (i: number, j: number) => boolean,
  alike: (i: number, j: number) => number,
  least: number,
): [number, number][] {
  const pairs: [number, number][] = [];
  const between = (i0: number, i1: number, j0: number, j1: number) => {
    const [a, b] = [i1 - i0, j1 - j0];
    if (a === 0 || b === 0) return;
    if (a === b) {
      for (let k = 0; k < a; k++) pairs.push([i0 + k, j0 + k]);
      return;
    }
    const score = Array.from({ length: a + 1 }, () => new Float64Array(b + 1));
    for (let i = a - 1; i >= 0; i--) {
      for (let j = b - 1; j >= 0; j--) {
        const value = alike(i0 + i, j0 + j);
        const take = value >= least ? value + score[i + 1]![j + 1]! : -Infinity;
        score[i]![j] = Math.max(take, score[i + 1]![j]!, score[i]![j + 1]!);
      }
    }
    for (let i = 0, j = 0; i < a && j < b; ) {
      const value = alike(i0 + i, j0 + j);
      if (value >= least && score[i]![j] === value + score[i + 1]![j + 1]!) pairs.push([i0 + i++, j0 + j++]);
      else if (score[i + 1]![j]! >= score[i]![j + 1]!) i++;
      else j++;
    }
  };
  let [i, j] = [0, 0];
  for (const [ai, aj] of anchors(m, n, same, alike)) {
    between(i, ai, j, aj);
    pairs.push([ai, aj]);
    [i, j] = [ai + 1, aj + 1];
  }
  between(i, m, j, n);
  return pairs;
}
