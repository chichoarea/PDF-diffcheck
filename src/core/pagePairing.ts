import type { PagePair } from './align';
import type { PageContent } from './engine';
import { normalizeString } from './normalize';
import type { PairingParams } from './params';

// Which page of the new file is which page of the old one.
//
// A revised set of drawings rarely has the same sheets in the same places: a
// sheet is taken out here, another put in there, and from then on page 43 of
// one file is page 42 of the other. So pages are paired by what is on them,
// keeping their order, and a page that has no counterpart stands alone.

/** What a page holds, as counted tokens: enough to recognise the page again. */
export type PageSignature = ReadonlyMap<string, number>;

const bump = (bag: Map<string, number>, token: string) => bag.set(token, (bag.get(token) ?? 0) + 1);

/**
 * The texts of a page as they read. A page without any text is recognised by
 * its lines instead: how many there are of each direction and rough length,
 * which stays the same wherever on the page the drawing was placed.
 */
export function pageSignature(content: PageContent): Map<string, number> {
  const bag = new Map<string, number>();
  for (const item of content.texts) {
    const text = normalizeString(item.str);
    if (text !== '') bump(bag, `t:${text}`);
  }
  if (bag.size > 0) return bag;

  for (const path of content.paths) {
    for (const subpath of path.subpaths) {
      for (const piece of subpath) {
        const dx = piece[piece.length - 2]! - piece[0]!;
        const dy = piece[piece.length - 1]! - piece[1]!;
        const length = Math.hypot(dx, dy);
        if (length < 1) continue;
        // A line has no direction: 0…180 degrees, in steps of 15.
        const turn = Math.round((((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 180) / 15) % 12;
        // Lengths in steps of a factor √2.
        const size = Math.round(Math.log2(length) * 2);
        bump(bag, `s:${piece.length === 4 ? 'l' : 'c'}:${turn}:${size}`);
      }
    }
  }
  return bag;
}

const EPSILON = 1e-9;

/**
 * The best order-preserving pairing of old pages i0…i1 with new pages j0…j1
 * (ends excluded): the one whose pairs are worth the most in total. A pair
 * worth less than nothing is never made. Where two pairings are worth the
 * same, pages are paired as early as possible.
 *
 * This is a global optimum (dynamic programming), not a page-by-page greedy
 * choice.
 */
function alignRange(
  i0: number,
  i1: number,
  j0: number,
  j1: number,
  worth: (i: number, j: number) => number,
): PagePair[] {
  const n = i1 - i0;
  const m = j1 - j0;
  const pairs: PagePair[] = [];
  if (n === 0 || m === 0) {
    for (let i = i0; i < i1; i++) pairs.push({ old: i, new: null });
    for (let j = j0; j < j1; j++) pairs.push({ old: null, new: j });
    return pairs;
  }

  // best[a][b]: the most that pages a… of the old and b… of the new can give.
  const width = m + 1;
  const gain = new Float64Array(n * m);
  const best = new Float64Array((n + 1) * width);
  for (let a = n - 1; a >= 0; a--) {
    for (let b = m - 1; b >= 0; b--) {
      const g = worth(i0 + a, j0 + b);
      gain[a * m + b] = g;
      let value = Math.max(best[(a + 1) * width + b]!, best[a * width + b + 1]!);
      if (g >= 0) value = Math.max(value, best[(a + 1) * width + b + 1]! + g);
      best[a * width + b] = value;
    }
  }

  let a = 0;
  let b = 0;
  while (a < n && b < m) {
    const g = gain[a * m + b]!;
    const here = best[a * width + b]!;
    if (g >= 0 && Math.abs(here - (best[(a + 1) * width + b + 1]! + g)) <= EPSILON) {
      pairs.push({ old: i0 + a++, new: j0 + b++ });
    } else if (Math.abs(here - best[(a + 1) * width + b]!) <= EPSILON) {
      pairs.push({ old: i0 + a++, new: null });
    } else {
      pairs.push({ old: null, new: j0 + b++ });
    }
  }
  while (a < n) pairs.push({ old: i0 + a++, new: null });
  while (b < m) pairs.push({ old: null, new: j0 + b++ });
  return pairs;
}

/**
 * Pairs the pages of two files, keeping their order.
 *
 * First the pages that are recognisably the same sheet are paired: those that
 * share at least `minSimilarity` of what is on them, so that the paired pages
 * are as alike as possible in total. They fix which stretch of one file goes
 * with which stretch of the other. Then, between two such pairs, the pages
 * left on both sides are paired with each other as far as they go — a sheet
 * that was redrawn beyond recognition is still the sheet in that place — and
 * only what is left over on one side stands alone, as a page that was taken
 * out or put in.
 *
 * How alike two pages are is the share of their tokens they have in common,
 * where a token counts for less the more pages it is on: a header that every
 * sheet carries says nothing about which sheet it is. Two pages with nothing
 * on them to go by are paired by position.
 */
export function pairPagesByContent(
  older: readonly PageSignature[],
  newer: readonly PageSignature[],
  params: PairingParams,
): PagePair[] {
  const n = older.length;
  const m = newer.length;

  // Rarer tokens weigh more.
  const pagesWith = new Map<string, number>();
  for (const signature of [...older, ...newer]) {
    for (const token of signature.keys()) pagesWith.set(token, (pagesWith.get(token) ?? 0) + 1);
  }
  const total = n + m;
  const weight = (token: string) => Math.log((total + 1) / pagesWith.get(token)!);
  const mass = (signature: PageSignature) => {
    let sum = 0;
    for (const [token, count] of signature) sum += weight(token) * count;
    return sum;
  };
  const oldMass = older.map(mass);
  const newMass = newer.map(mass);

  const similarity = new Float64Array(n * m);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = older[i]!;
      const b = newer[j]!;
      if (a.size === 0 && b.size === 0) {
        // Nothing to go by: just alike enough to be paired, by position.
        similarity[i * m + j] = params.minSimilarity;
        continue;
      }
      const [small, large] = a.size <= b.size ? [a, b] : [b, a];
      let common = 0;
      for (const [token, count] of small) {
        const other = large.get(token);
        if (other !== undefined) common += weight(token) * Math.min(count, other);
      }
      const union = oldMass[i]! + newMass[j]! - common;
      similarity[i * m + j] = union > 0 ? common / union : 0;
    }
  }

  const sure = alignRange(0, n, 0, m, (i, j) => similarity[i * m + j]! - params.minSimilarity);

  // Between the sure pairs: pair what is left on both sides, the more alike
  // the better, and as many as there are (each pair is worth more than any
  // likeness could add up to).
  const pairs: PagePair[] = [];
  let i = 0;
  let j = 0;
  const fill = (iEnd: number, jEnd: number) => {
    pairs.push(...alignRange(i, iEnd, j, jEnd, (a, b) => 1 + similarity[a * m + b]! / (n + m)));
  };
  for (const pair of sure) {
    if (pair.old === null || pair.new === null) continue;
    fill(pair.old, pair.new);
    pairs.push(pair);
    i = pair.old + 1;
    j = pair.new + 1;
  }
  fill(n, m);
  return pairs;
}
