import { describe, expect, it } from 'vitest';
import { comesNext, isClause, ordinal, stepBetween } from './numbers';

describe('ordinal: what lists are numbered with', () => {
  it('knows figures, letters, katakana and the numbers of clauses', () => {
    expect(ordinal('12')).toEqual({ kind: '1', levels: [12] });
    expect(ordinal('ウ')).toEqual({ kind: 'ア', levels: [2] });
    expect(ordinal('9.4')).toEqual({ kind: '1.1', levels: [9, 4] });
    expect(ordinal('③')).toEqual({ kind: '①', levels: [3] });
    expect(ordinal('㉑')).toEqual({ kind: '①', levels: [21] });
    expect(ordinal('6.4.3.5')).toEqual({ kind: '1.1', levels: [6, 4, 3, 5] });
  });

  it('takes no amount for the number of a clause', () => {
    for (const text of ['0.5', '1.05', '2019', '1.', 'ab', '9.4.0']) expect(ordinal(text), text).toBeNull();
  });
});

const step = (was: string, is: string) => stepBetween(ordinal(was), ordinal(is));

describe('stepBetween: from one number of a list to another', () => {
  it('says at which level they differ, and by how much', () => {
    expect(step('4', '3')).toEqual({ level: 0, by: -1 });
    expect(step('9.4', '9.3')).toEqual({ level: 1, by: -1 });
    expect(step('5.2.1', '6.2.1')).toEqual({ level: 0, by: 1 });
  });

  it('is nothing between numbers of two lists, or where more than one level differs', () => {
    for (const [was, is] of [['4', 'a'], ['9.4', '9.4.1'], ['9.4', '8.3'], ['9.4', '9.4']] as const) expect(step(was, is), `${was} ${is}`).toBeNull();
  });
});

describe('comesNext', () => {
  const next = (last: string, now: string, level: number) => comesNext(ordinal(last)!, ordinal(now)!, level);

  it('goes up by one at the level that changed', () => {
    expect(next('4', '5', 0)).toBe(true);
    expect(next('9.4', '9.5', 1)).toBe(true);
    expect(next('9.4', '9.6', 1)).toBe(false);
    expect(next('9.4', '10.5', 1)).toBe(false);
    expect(next('9.4', '9.4', 1)).toBe(false);
  });

  it('goes through a chapter where that is what changed, and on to the next one', () => {
    expect(next('5.1', '5.2', 0)).toBe(true);
    expect(next('5.1', '5.1.1', 0)).toBe(true);
    expect(next('5.1.3', '5.2', 0)).toBe(true);
    expect(next('5.4', '6.1', 0)).toBe(true);
    expect(next('5.4', '7.1', 0)).toBe(false);
    expect(next('5.2', '5.1', 0)).toBe(false);
  });
});

describe('isClause', () => {
  it('goes by what stands after the number', () => {
    expect(isClause('9.4', 'Neither')).toBe(true);
    expect(isClause('7.3', '生态')).toBe(true);
    for (const after of ['kg', 'm', 'mm', '以上', 'を', '~', '3', 'kN']) expect(isClause('2.5', after), after).toBe(false);
    expect(isClause('2019', 'Neither')).toBe(false);
  });
});
