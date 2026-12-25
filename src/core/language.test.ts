import { describe, expect, it } from 'vitest';
import { languageOf, noLetters, tallyLetters } from './language';

const read = (...texts: string[]) => {
  const tally = noLetters();
  tallyLetters(tally, texts.map((text) => ({ text })));
  return languageOf(tally);
};

describe('languageOf', () => {
  it('tells Japanese by its kana, and Han characters without any', () => {
    expect(read('1階平面図', 'リビング', '105×105')).toBe('ja');
    expect(read('一层平面图', '卫生间', '厨房', '2275')).toBe('han');
    expect(read('一层平面图建筑设计说明'.repeat(20), 'トイレ')).toBe('han');
  });

  it('takes Latin letters for English only where English words are among them', () => {
    expect(read('NOTES', 'SEE DETAIL A', 'ALL DIMENSIONS TO BE VERIFIED BY THE CONTRACTOR')).toBe('en');
    expect(read('Grundriss Erdgeschoss', 'Höhe OK Rohdecke', 'Maße am Bau prüfen')).toBeNull();
    expect(read('X1', '2,275', 'GL')).toBeNull();
  });
});
