import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { PageSpan } from '../report';
import { stretchesOf, type SharedText } from './places';

/** A line of text 10 pt high: on which page, how far down. */
const line = (page: number, y: number): PageSpan => ({ page, box: { x: 60, y, width: 300, height: 10 } });
const lines = (count: number, at: (n: number) => [old: [number, number], now: [number, number]]): SharedText[] =>
  Array.from({ length: count }, (_, n) => {
    const [old, now] = at(n);
    return { old: line(...old), new: line(...now) };
  });
const of = (texts: SharedText[]) =>
  stretchesOf(texts, DEFAULT_PARAMS.flow.places).map(({ old, new: now }) => [old.page, old.from, old.to, now.page, now.from, now.to]);

describe('stretchesOf: which part of a page is which part of a page of the other file', () => {
  it('takes lines that follow one another alike as one', () => {
    expect(of(lines(30, (n) => [[4, 100 + 14 * n], [5, 100 + 14 * n]]))).toEqual([[4, 100, 516, 5, 100, 516]]);
  });

  it('begins another at the next page of either file', () => {
    // The new file breaks the page two lines earlier.
    const texts = lines(10, (n) => [n < 6 ? [0, 700 + 14 * n] : [1, 100 + 14 * (n - 6)], n < 4 ? [0, 728 + 14 * n] : [1, 100 + 14 * (n - 4)]]);
    expect(of(texts)).toEqual([
      [0, 700, 752, 0, 728, 780],
      [0, 756, 780, 1, 100, 124],
      [1, 100, 152, 1, 128, 180],
    ]);
  });

  it('begins another where something was put in between', () => {
    expect(of(lines(10, (n) => [[0, 100 + 14 * n], [0, 100 + 14 * n + (n < 5 ? 0 : 42)]]))).toEqual([
      [0, 100, 166, 0, 100, 166],
      [0, 170, 236, 0, 212, 278],
    ]);
  });

  it('takes lines set closer together as one still', () => {
    expect(of(lines(20, (n) => [[0, 100 + 16 * n], [0, 100 + 14 * n]]))).toEqual([[0, 100, 414, 0, 100, 376]]);
  });

  it('begins another at the next column, which is higher up', () => {
    const texts = lines(8, (n) => [[0, 100 + 14 * (n % 4)], [0, 120 + 14 * (n % 4)]]);
    expect(of(texts)).toEqual([
      [0, 100, 152, 0, 120, 172],
      [0, 100, 152, 0, 120, 172],
    ]);
  });

  it('has none of texts that share nothing', () => {
    expect(of([])).toEqual([]);
  });
});
