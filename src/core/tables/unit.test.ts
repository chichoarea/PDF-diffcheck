import { describe, expect, it } from 'vitest';
import { bareTitle, isUnitNote } from './unit';

describe('isUnitNote', () => {
  it('knows a note of the unit from a title that has the word', () => {
    for (const text of ['(単位:百万円)', '単位 mm', '(Unit: €)', '(億円)', 'Units']) expect(isUnitNote(text), text).toBe(true);
    for (const text of ['Unit prices 2026', '吹出口・吸込口', '表 C.2 数据计量单位']) expect(isUnitNote(text), text).toBe(false);
  });
});

describe('bareTitle', () => {
  it('takes the note of the unit from the end of a title, in brackets or not', () => {
    expect(bareTitle('吹出口・吸込口 単位 mm')).toBe('吹出口・吸込口');
    expect(bareTitle('(a) 配管質量表単位 kg/m')).toBe('(a) 配管質量表');
    expect(bareTitle('(e) 配管の吊り金物単位mm')).toBe('(e) 配管の吊り金物');
    expect(bareTitle('事業別売上台数・金額 (単位:千台、百万円)')).toBe('事業別売上台数・金額');
    expect(bareTitle('Balance sheet (Unit: €)')).toBe('Balance sheet');
    expect(bareTitle('単位:mm')).toBe('');
  });

  it('…and what else is noted after it', () => {
    expect(bareTitle('柱の判定表 ( H = 2.8 ) ※梁の上端までの高さは3.2m以下とする')).toBe('柱の判定表 ( H = 2.8 )');
    expect(bareTitle('※梁の上端までの高さは3.2m以下とする')).toBe('※梁の上端までの高さは3.2m以下とする');
  });

  it('leaves the word where it is one of the title', () => {
    for (const title of ['表 C.2 数据计量单位', '計量単位の換算', 'Unit prices 2026', '各单位联系人', '(1) 空調機ユニット']) expect(bareTitle(title), title).toBe(title);
  });
});
