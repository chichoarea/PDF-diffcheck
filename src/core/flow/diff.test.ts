import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { FlowTimeoutError, matchTokens } from './diff';
import type { Token } from './tokens';

const params = DEFAULT_PARAMS.flow.diff;
const never = { now: () => 0, deadline: Infinity };

const tokens = (words: string[]): Token[] => {
  let at = 0;
  return words.map((text) => {
    const token = { text, alt: null, start: at, end: at + text.length, word: true };
    at += text.length + 1;
    return token;
  });
};
const split = (text: string) => tokens(text.split(' '));

/** What was taken out and what was put in, as words. */
function changes(a: Token[], b: Token[], over = params) {
  const { match, coarse } = matchTokens(a, b, over, never);
  const kept = new Set<number>();
  let last = -1;
  match.forEach((j, i) => {
    if (j < 0) return;
    expect(j, 'matches keep their order').toBeGreaterThan(last);
    last = j;
    kept.add(j);
    expect(a[i]!.text === b[j]!.text || a[i]!.alt === b[j]!.text || a[i]!.text === b[j]!.alt).toBe(true);
  });
  return {
    removed: a.filter((_, i) => match[i]! < 0).map((token) => token.text),
    added: b.filter((_, j) => !kept.has(j)).map((token) => token.text),
    coarse,
  };
}

/** A long text in which no run of words repeats. */
const prose = (count: number, seed = 1) => {
  const words: string[] = [];
  let x = seed;
  for (let i = 0; i < count; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    words.push(`w${x % 5000}`);
  }
  return words;
};

describe('matchTokens', () => {
  it('matches every word of two equal texts', () => {
    expect(changes(split('a b c d'), split('a b c d'))).toEqual({ removed: [], added: [], coarse: 0 });
  });

  it('finds a word that was replaced', () => {
    expect(changes(split('within 30 days of signing'), split('within 60 days of signing'))).toEqual({
      removed: ['30'],
      added: ['60'],
      coarse: 0,
    });
  });

  it('finds words put in and words taken out', () => {
    expect(changes(split('a b c d'), split('a b x y c d')).added).toEqual(['x', 'y']);
    expect(changes(split('a b x y c d'), split('a b c d')).removed).toEqual(['x', 'y']);
    expect(changes([], split('a b')).added).toEqual(['a', 'b']);
    expect(changes(split('a b'), []).removed).toEqual(['a', 'b']);
  });

  it('takes a word broken at a line end as the same word', () => {
    const broken = split('an example of it');
    broken[1]!.alt = 'exam-ple';
    expect(changes(broken, split('an example of it')).removed).toEqual([]);
    expect(changes(split('an exam-ple of it'), broken).added).toEqual([]);
  });

  it('compares long texts through the runs of words they share', () => {
    const old = prose(60_000);
    const now = [...old];
    now.splice(50_000, 3); // three words out
    now.splice(30_000, 1, 'changed'); // one replaced
    now.splice(10_000, 0, 'new', 'words'); // two in
    const started = Date.now();
    const result = changes(tokens(old), tokens(now));
    expect(result.removed).toEqual([old[30_000], old[50_000], old[50_001], old[50_002]]);
    expect(result.added).toEqual(['new', 'words', 'changed']);
    expect(result.coarse).toBe(0);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('leaves a paragraph that moved unmatched at one of its two places', () => {
    const body = prose(3000);
    const paragraph = prose(40, 7).map((word) => `m${word}`);
    const old = [...body.slice(0, 500), ...paragraph, ...body.slice(500)];
    const now = [...body.slice(0, 2500), ...paragraph, ...body.slice(2500)];
    const result = changes(tokens(old), tokens(now));
    expect(result.removed).toEqual(paragraph);
    expect(result.added).toEqual(paragraph);
  });

  it('gives up on a stretch that shares too little, and says so', () => {
    const body = prose(400);
    const old = [...body.slice(0, 200), ...prose(300, 11).map((w) => `a${w}`), ...body.slice(200)];
    const now = [...body.slice(0, 200), ...prose(300, 13).map((w) => `b${w}`), ...body.slice(200)];
    const result = changes(tokens(old), tokens(now), { ...params, maxEditLength: 100 });
    expect(result.coarse).toBe(1);
    expect(result.removed).toHaveLength(300);
    expect(result.added).toHaveLength(300);
  });

  it('fails outright when it runs out of time', () => {
    const late = { now: () => 100, deadline: 50 };
    const old = tokens(prose(2000, 3));
    const now = tokens(prose(2000, 5));
    expect(() => matchTokens(old, now, params, late)).toThrow(FlowTimeoutError);
    // Two equal texts need no time at all.
    expect(() => matchTokens(old, old, params, late)).not.toThrow();
  });
});
