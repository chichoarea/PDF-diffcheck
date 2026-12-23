import { describe, expect, it } from 'vitest';
import type { Stream } from './stream';
import { sameToken, textOf, tokenize, type Token } from './tokens';
import { unitsOf } from './units';

const stream = (text: string, over: Partial<Stream> = {}): Stream => ({
  text,
  runs: [],
  starts: [],
  lengths: [],
  breaks: [],
  joins: [],
  lineStarts: [],
  ...over,
});
const words = (text: string, over: Partial<Stream> = {}) =>
  tokenize(stream(text, over), 'en').map((token) => token.text);

describe('tokenize', () => {
  it('splits English into words and punctuation, without the spaces', () => {
    expect(words('The fox (a quick one) costs 1,000.50 yen.')).toEqual([
      'The', 'fox', '(', 'a', 'quick', 'one', ')', 'costs', '1,000.50', 'yen', '.',
    ]);
  });

  it('splits Japanese into words although it has no spaces', () => {
    expect(words('契約締結の日から30日以内に、提出する。')).toEqual([
      '契約', '締結', 'の', '日', 'から', '30', '日', '以内', 'に', '、', '提出', 'する', '。',
    ]);
  });

  it('splits Chinese into words', () => {
    expect(words('乙方应当提交报告。')).toEqual(['乙', '方', '应当', '提交', '报告', '。']);
  });

  it('keeps a hyphenated word in one piece', () => {
    expect(words('a well-known state-of-the-art thing')).toEqual(['a', 'well-known', 'state-of-the-art', 'thing']);
    expect(words('from 10 - 12 and -5')).toEqual(['from', '10', '-', '12', 'and', '-5']);
  });

  // 「△13.1 → △19.1」 written as 「13.1 → 19.1」 reads as another number.
  it('keeps a sign with the number it stands for', () => {
    expect(words('fell -5.2% to (−3) and +4 or –0.5, x=-2')).toEqual([
      'fell', '-5.2%', 'to', '(', '−3', ')', 'and', '+4', 'or', '–0.5', ',', 'x', '=', '-2',
    ]);
  });

  it('also right after a Japanese word, which has no space before it', () => {
    expect(words('営業利益 △13.1 689,609（▲1,234）前年比▽2.0')).toEqual([
      '営業', '利益', '△13.1', '689,609', '（', '▲1,234', '）', '前年', '比', '▽2.0',
    ]);
  });

  it('but not a sign between two numbers or words, nor one before a letter', () => {
    expect(words('1+1 C++11 ▼B 10-20')).toEqual(['1', '+', '1', 'C', '+', '+', '11', '▼', 'B', '10-20']);
  });

  it('takes a number in a circle for a word of its own', () => {
    expect(tokenize(stream('①と⑦层'), 'zh').map((token) => [token.text, token.word])).toEqual([
      ['①', true],
      ['と', true],
      ['⑦', true],
      ['层', true],
    ]);
  });

  // 「5 1/4 INCHES」 changed to 「6 1/4 INCHES」 is not 「5 → 6」.
  it('takes a fraction for one number, and a whole number with one after it', () => {
    expect(words('SLAB 5 1/4 INCHES ON 3/4" DECK')).toEqual(['SLAB', '5 1/4', 'INCHES', 'ON', '3/4', '"', 'DECK']);
    expect(words(`5-1/4, 3'-6 1/2", -2 1/8 and 1/2in`)).toEqual(['5-1/4', ',', '3', "'", '-', '6 1/2', '"', ',', '-2 1/8', 'and', '1/2in']);
    expect(words('S=1/100、管径の1/2以上')).toEqual(['S', '=', '1/100', '、', '管', '径', 'の', '1/2', '以上']);
  });

  it('but no two values with one unit, and no two numbers side by side', () => {
    expect(words('100/200V 1.5/2')).toEqual(['100', '/', '200V', '1.5', '/', '2']);
    expect(words('NO. 5 7/3 A-1/2')).toEqual(['NO', '.', '5', '7/3', 'A-1', '/', '2']);
    // Two cells of a table: 「3」, and 「1/2」.
    expect(words('3 1/2', { breaks: [2] })).toEqual(['3', '1/2']);
  });

  // 「φ8@200 → φ10@150」 was told as two changes, 「φ8 → φ10」 and 「200 → 150」; 「31.6% → 42.7%」 as 「31.6 → 42.7」.
  it('takes a size, or bars and their spacing, for one word', () => {
    expect(words('φ8@200附加 D13@125×4 D13 @100 4@80=320')).toEqual(['φ8@200', '附加', 'D13@125×4', 'D13', '@100', '4@80', '=', '320']);
    expect(words('H-300×150×6.5×9 W900×H2000 80A×50A 250*500 250x500')).toEqual([
      'H-300×150×6.5×9', 'W900×H2000', '80A×50A', '250*500', '250x500',
    ]);
    expect(words('100±5 35°C±5°C')).toEqual(['100±5', '35°C±5°C']);
  });

  it('and a number with the sign of what it is counted in', () => {
    expect(words('31.6%の 5 % −3‰ 35°C 45° 3.5kN/m2, 0.5mg/kg 30km/h 5t/日')).toEqual([
      '31.6%', 'の', '5%', '−3‰', '35°C', '45°', '3.5kN/m2', ',', '0.5mg/kg', '30km/h', '5t/日',
    ]);
    expect(words('§5.3, #4 №7')).toEqual(['§5.3', ',', '#4', '№7']);
  });

  it('and a date, and the time of day', () => {
    expect(words('2026/11/28 10:30~17:00')).toEqual(['2026/11/28', '10:30', '~', '17:00']);
    // The number of a note, or of a table, with what is said of it.
    expect(words('注1:20 表2:30 Note 1:20')).toEqual(['注', '1', ':', '20', '表', '2', ':', '30', 'Note', '1', ':', '20']);
  });

  it('but nothing that only looks like it', () => {
    expect(words('user@example.com 100 × 50 2×(a+b) ○× ×3 and/or')).toEqual([
      'user', '@', 'example.com', '100', '×', '50', '2', '×', '(', 'a', '+', 'b', ')', '○', '×', '×', '3', 'and', '/', 'or',
    ]);
    // Two cells of a table.
    expect(words('100×50', { breaks: [4] })).toEqual(['100', '×', '50']);
  });

  it('counts a signed number as a word', () => {
    expect(tokenize(stream('(△3)'), 'en').map((token) => [token.text, token.word])).toEqual([
      ['(', false],
      ['△3', true],
      [')', false],
    ]);
  });

  it('says which tokens are words', () => {
    const tokens = tokenize(stream('Yes, 30.'), 'en');
    expect(tokens.map((token) => token.word)).toEqual([true, false, true, false]);
  });

  it('knows where each token stands in the text', () => {
    const s = stream('The quick fox');
    const tokens = tokenize(s, 'en');
    expect(tokens.map((token) => [token.start, token.end])).toEqual([[0, 3], [4, 9], [10, 13]]);
    expect(textOf(s, tokens, 0, 2)).toBe('The quick');
    expect(textOf(s, tokens, 1, 1)).toBe('');
  });

  describe('a word that a line break went through', () => {
    // "exam-" / "ple" was joined to "example": the hyphen stood at offset 7.
    const broken = tokenize(stream('an example of', { joins: [7] }), 'en');
    const plain = (text: string): Token => tokenize(stream(text), 'en')[0]!;

    it('reads without the hyphen, and remembers the other reading', () => {
      expect(broken.map((token) => [token.text, token.alt])).toEqual([
        ['an', null],
        ['example', 'exam-ple'],
        ['of', null],
      ]);
    });

    it('is the same as either reading in the other file', () => {
      expect(sameToken(broken[1]!, plain('example'))).toBe(true);
      expect(sameToken(plain('exam-ple'), broken[1]!)).toBe(true);
      expect(sameToken(broken[1]!, plain('examples'))).toBe(false);
      expect(sameToken(broken[1]!, broken[1]!)).toBe(true);
    });

    it('so a hyphenated word broken at its hyphen is still that word', () => {
      const [joined] = tokenize(stream('wellknown', { joins: [4] }), 'en');
      expect(sameToken(joined!, plain('well-known'))).toBe(true);
      expect(sameToken(joined!, plain('wellknown'))).toBe(true);
    });

    it('remembers every break of a word that was broken twice', () => {
      const [twice] = tokenize(stream('stateoftheart', { joins: [5, 7] }), 'en');
      expect(twice!.alt).toBe('state-of-theart');
    });
  });
});

describe('unitsOf', () => {
  const sentences = (text: string, over: Partial<Stream> = {}) => {
    const s = stream(text, over);
    const tokens = tokenize(s, 'en');
    const units = unitsOf(s, tokens);
    const out: string[] = [];
    tokens.forEach((token, i) => {
      out[units[i]!] = out[units[i]!] === undefined ? token.text : `${out[units[i]!]}|${token.text}`;
    });
    return out;
  };

  it('ends a sentence at its full stop', () => {
    expect(sentences('提出する。なお、別途とする。')).toEqual(['提出|する|。', 'なお|、|別途|と|する|。']);
    expect(sentences('It ends. Then more! Why? Yes.')).toEqual(['It|ends|.', 'Then|more|!', 'Why|?', 'Yes|.']);
  });

  it('does not end one at a full stop between brackets', () => {
    expect(sentences('直結形(分離できる構造とする。)とする。次による。')).toEqual([
      '直結|形|(|分離|できる|構造|と|する|。|)|と|する|。',
      '次|による|。',
    ]);
    expect(sentences('「提出する。」という。')).toHaveLength(1);
    expect(sentences('He said (it ends. Really.) and left. Then more.')).toHaveLength(2);
  });

  it('but a bracket that is never closed does not reach over a break of the layout', () => {
    expect(sentences('(1 General rules. More This chapter. And that.', { breaks: [23] })).toHaveLength(3);
  });

  it('does not end one at a stop inside a number, an abbreviation or an initial', () => {
    expect(sentences('See Fig. 3 and e.g. Sec. 2.1 by J. Smith et al. for it.')).toHaveLength(1);
    expect(sentences('It costs 3.5 yen. about.')).toHaveLength(1);
    // As they are written on drawings, in capitals; and some that only a number after them makes one.
    expect(sentences('ALL REINF. SHALL BE GRADE 60. DIA. AS NOTED.')).toHaveLength(2);
    expect(sentences('Tab. 5 shows it, not Ref. 12 of Dec. 3. Then more.')).toHaveLength(2);
    expect(sentences('It is on the tab. The next one is not.')).toHaveLength(2);
  });

  it('ends one where the layout says something new begins', () => {
    // A heading and the paragraph after it: no full stop between them.
    expect(sentences('General rules This chapter applies.', { breaks: [14] })).toEqual([
      'General|rules',
      'This|chapter|applies|.',
    ]);
  });

  it('takes a break that falls inside a token as standing before the next one', () => {
    expect(sentences('運転及び停止 次', { breaks: [3] })).toEqual(['運転|及び', '停止|次']);
  });
});
