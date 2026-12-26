import { describe, expect, it } from 'vitest';
import { words } from './testMarks';
import { isLegendTitle, titleRank } from './title';

describe('the title of a legend', () => {
  it('knows the title of a legend in the languages of drawings, and not the word in a sentence', () => {
    for (const title of ['凡例', '凡　例', '電気設備 凡例', '図例', '图例', '圖例', 'ELECTRICAL LEGEND', 'Legend:', 'FIRE ALARM SYMBOL LEGEND', 'Légende', 'LEGENDE', 'シンボル', '記号', 'SYMBOLS']) expect(isLegendTitle(title), title).toBe(true);
    for (const text of ['凡例に記載のない機器は別途協議のうえ決定すること', 'See legend on sheet E-001 for all symbols used in this drawing set', '記号のないものは既設とする', '平面図', 'Legendary']) expect(isLegendTitle(text), text).toBe(false);
  });

  it('knows it with its letters far apart', () => {
    expect(titleRank([words('凡', 100, 20), words('例', 130, 20)])).toBe(2);
    expect(titleRank([words('凡', 100, 20), words('例', 130, 80)])).toBe(0);
  });
});
