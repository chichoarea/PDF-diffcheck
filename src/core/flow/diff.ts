import { diffArrays } from 'diff';
import type { FlowParams } from '../params';
import { sameToken, type Token } from './tokens';

// Which words of the old text are which words of the new one.
//
// Two documents of hundreds of pages are far too long to compare word by
// word outright. They are first pinned together wherever a short run of
// words occurs exactly once in each: between two such pins there is little
// left, and that is compared directly (jsdiff's Myers diff).

export class FlowTimeoutError extends Error {
  constructor() {
    super('The comparison of the two texts took too long');
    this.name = 'FlowTimeoutError';
  }
}

export interface Clock {
  /** Milliseconds. */
  now(): number;
  /** The comparison fails once `now()` is past this. */
  deadline: number;
}

export interface TokenMatch {
  /** For every old token: the new token it is, or -1. Those that are not -1 rise. */
  match: Int32Array;
  /** How many stretches were given up on and left unmatched as a whole. */
  coarse: number;
}

/** The longest chain of pairs in which both numbers rise. `pairs` is sorted by the first. */
function risingChain(pairs: readonly (readonly [number, number])[]): (readonly [number, number])[] {
  const tails: number[] = []; // index into pairs of the last pair of the best chain of each length
  const previous = new Int32Array(pairs.length).fill(-1);
  pairs.forEach(([, j], index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairs[tails[middle]!]![1] < j) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[index] = tails[low - 1]!;
    tails[low] = index;
  });
  const chain: (readonly [number, number])[] = [];
  for (let at = tails.at(-1) ?? -1; at >= 0; at = previous[at]!) chain.push(pairs[at]!);
  return chain.reverse();
}

export function matchTokens(
  a: readonly Token[],
  b: readonly Token[],
  params: FlowParams['diff'],
  clock: Clock,
): TokenMatch {
  const match = new Int32Array(a.length).fill(-1);
  let coarse = 0;
  const k = params.anchorLength;

  const gram = (tokens: readonly Token[], at: number) => {
    let key = tokens[at]!.text;
    for (let t = 1; t < k; t++) key += `\u0000${tokens[at + t]!.text}`;
    return key;
  };

  /** Runs of k words that occur once in a[a0…a1) and once in b[b0…b1). */
  const pins = (a0: number, a1: number, b0: number, b1: number) => {
    const once = new Map<string, number>(); // -1: more than once
    for (let i = a0; i + k <= a1; i++) {
      const key = gram(a, i);
      once.set(key, once.has(key) ? -1 : i);
    }
    const found = new Map<string, number>();
    for (let j = b0; j + k <= b1; j++) {
      const key = gram(b, j);
      if ((once.get(key) ?? -1) < 0) continue;
      found.set(key, found.has(key) ? -1 : j);
    }
    const pairs: [number, number][] = [];
    for (const [key, j] of found) if (j >= 0) pairs.push([once.get(key)!, j]);
    pairs.sort((p, q) => p[0] - q[0]);
    return risingChain(pairs);
  };

  const solve = (a0: number, a1: number, b0: number, b1: number): void => {
    while (a0 < a1 && b0 < b1 && sameToken(a[a0]!, b[b0]!)) match[a0++] = b0++;
    while (a0 < a1 && b0 < b1 && sameToken(a[a1 - 1]!, b[b1 - 1]!)) match[--a1] = --b1;
    if (a0 === a1 || b0 === b1) return;
    if (clock.now() > clock.deadline) throw new FlowTimeoutError();

    if (a1 - a0 >= params.minAnchorSpan && b1 - b0 >= params.minAnchorSpan) {
      const chain = pins(a0, a1, b0, b1);
      if (chain.length > 0) {
        let i0 = a0;
        let j0 = b0;
        for (const [i, j] of chain) {
          // A pin that the one before already covers says nothing new.
          if (i < i0 || j < j0) continue;
          solve(i0, i, j0, j);
          for (let t = 0; t < k; t++) match[i + t] = j + t;
          i0 = i + k;
          j0 = j + k;
        }
        solve(i0, a1, j0, b1);
        return;
      }
    }

    const changes = diffArrays(a.slice(a0, a1), b.slice(b0, b1), {
      comparator: sameToken,
      maxEditLength: params.maxEditLength,
      timeout: Math.max(1, clock.deadline - clock.now()),
    });
    if (!changes) {
      if (clock.now() > clock.deadline) throw new FlowTimeoutError();
      coarse++;
      return;
    }
    let i = a0;
    let j = b0;
    for (const change of changes) {
      if (change.added) j += change.count;
      else if (change.removed) i += change.count;
      else for (let t = 0; t < change.count; t++) match[i++] = j++;
    }
  };

  solve(0, a.length, 0, b.length);
  return { match, coarse };
}
