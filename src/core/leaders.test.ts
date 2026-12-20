import { describe, expect, it } from 'vitest';
import { shortenLeaders } from './leaders';

describe('shortenLeaders', () => {
  it('writes a row of leader dots as one ellipsis', () => {
    expect(shortenLeaders('第1章 総則.................3')).toBe('第1章 総則…3');
    expect(shortenLeaders('適用・・・・・・2')).toBe('適用…2');
    expect(shortenLeaders('Scope . . . . . . 2')).toBe('Scope … 2');
    expect(shortenLeaders('目次‥‥‥‥')).toBe('目次…');
  });
  it('leaves a few dots as they are', () => {
    expect(shortenLeaders('and so on...')).toBe('and so on...');
    expect(shortenLeaders('A・B・C・D')).toBe('A・B・C・D');
    expect(shortenLeaders('1.2.3')).toBe('1.2.3');
    expect(shortenLeaders('')).toBe('');
  });
});
