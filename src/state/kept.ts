import type { CompareMode } from '../core/report';

/**
 * What was left of each way of comparing two files on going to the other
 * one, to come back to: of one pair of files only. The files are named by
 * `pair` (their load ids, in order): the same files swapped are another pair.
 */
export interface Kept<T> {
  pair: string;
  byMode: Partial<Record<CompareMode, T>>;
}

/** Keeps what was left of the files compared one way: the last of each way. Another pair starts afresh. */
export function keep<T>(kept: Kept<T> | null, pair: string, mode: CompareMode, left: T): Kept<T> {
  const byMode = kept?.pair === pair ? kept.byMode : {};
  return { pair, byMode: { ...byMode, [mode]: left } };
}

/** What was left of these files compared this way, if anything. */
export function keptOf<T>(kept: Kept<T> | null, pair: string, mode: CompareMode): T | undefined {
  return kept?.pair === pair ? kept.byMode[mode] : undefined;
}
