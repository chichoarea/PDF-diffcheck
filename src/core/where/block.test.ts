import { describe, expect, it } from 'vitest';
import { frameOf, headIn, titleBlockOf } from './block';
import { frame, line, sheet, table, upright, word } from './testSheet';

describe('frameOf', () => {
  it('is what is drawn round everything on the sheet', () => {
    expect(frameOf(sheet({ lines: [...frame(20, 20, 1150, 802), ...frame(100, 100, 400, 300)] }))).toEqual({ x: 20, y: 20, width: 1150, height: 802 });
    // Of two in one another the outer one.
    expect(frameOf(sheet({ lines: [...frame(30, 30, 1130, 782), ...frame(20, 20, 1150, 802)] }))).toMatchObject({ x: 20, y: 20 });
  });

  it('is none where a side is missing, or it is the table of a page', () => {
    expect(frameOf(sheet({ lines: frame(20, 20, 1150, 802).slice(1) }))).toBeNull();
    expect(frameOf(sheet({ lines: frame(150, 100, 890, 650) }))).toBeNull();
    expect(frameOf(sheet({ lines: [line(20, 20, 1170, 20), line(20, 822, 1170, 822), line(300, 20, 300, 822), line(1170, 20, 1170, 822)] }))).toBeNull();
  });
});

describe('headIn', () => {
  const at = (words: ReturnType<typeof word>[], text: string) => headIn(
    { x: 700, y: 700, width: 480, height: 130 }, words,
  )(words.find((one) => one.text === text)!.bbox);

  it('is the word a title block has over what is filled in, or to its left', () => {
    const over = [
      word('图名', 710, 710, 6), word('图号', 900, 710, 6), word('日期', 1050, 710, 6), word('结构设计总说明', 710, 726, 9), word('结施-01', 900, 726, 9),
      word('2026-11-28', 1050, 726, 9),
    ];
    expect([at(over, '结构设计总说明'), at(over, '结施-01'), at(over, '2026-11-28')]).toEqual(['图名', '图号', '日期']);
    const beside = [
      word('工事名称', 710, 720), word('〇〇邸新築工事', 780, 720), word('図面番号', 900, 720), word('A-01', 970, 720), word('縮尺', 900, 750),
      word('1/50', 970, 750),
    ];
    expect([at(beside, '〇〇邸新築工事'), at(beside, 'A-01'), at(beside, '1/50')]).toEqual(['工事名称', '図面番号', '縮尺']);
  });

  it('…in the cell over it too, with a rule between the two', () => {
    const cells = [word('REV', 1026, 779, 8), word('DATE', 1097, 779, 8), word('2', 1026, 803.5, 9), word('27 Nov 2026', 1097, 803.5, 9)];
    expect(headIn({ x: 737, y: 763, width: 425, height: 51 }, cells)(cells[2]!.bbox)).toBe('REV');
    expect(headIn({ x: 737, y: 763, width: 425, height: 51 }, cells)(cells[3]!.bbox)).toBe('DATE');
  });

  it('…the first of the row, where none is right over it, and none where none is near', () => {
    const rows = [
      word('PART NAME', 705, 710, 6), word('TOP PLATE', 710, 722, 12), word('DESIGNER', 705, 737, 5), word('J.DOE', 735, 739, 7), word('MAR/12', 780, 737, 5),
      word('DRAFTER', 705, 749, 5), word('J.ROE', 735, 751, 7), word('JUL/11', 780, 749, 5),
    ];
    expect([at(rows, 'TOP PLATE'), at(rows, 'MAR/12'), at(rows, 'JUL/11'), at(rows, 'J.ROE')]).toEqual(['PART NAME', 'DESIGNER', 'DRAFTER', 'DRAFTER']);
    expect(at([word('DATE', 950, 710, 6), word('ABC CO.', 710, 820, 12)], 'ABC CO.')).toBeNull();
    // Large letters reach up beside it.
    expect(at([word('REV.', 1104, 744, 5), word('v5', 1100, 757, 20), word('CHECKER', 942, 757, 5)], 'v5')).toBe('REV');
    // Not itself, where it is what changed; nor has it one, where they stand one under the other.
    expect(at([word('DATE', 950, 710, 6)], 'DATE')).toBeNull();
    const column = [word('図面名称', 710, 710, 8), word('縮尺', 710, 726, 8), word('1/50', 780, 726, 8)];
    expect([at(column, '縮尺'), at(column, '1/50')]).toEqual([null, '縮尺']);
  });
});

describe('titleBlockOf', () => {
  it('is the table by the lower edge with the words a title block has', () => {
    const block = table(700, 770, [90, 120, 90, 120], [['工事名称', '〇〇邸新築工事', '図面番号', 'A-01'], ['図面名称', '平面図', '縮尺', '1/50']]);
    const finishes = table(60, 60, [90, 120], [['室名', '仕上'], ['洋室', '日付']]);
    expect(titleBlockOf(sheet(block, finishes))).toEqual({ x: 700, y: 770, width: 420, height: 32 });
  });

  it('is the strip beside the rule along the right edge, however its text runs', () => {
    const words = [
      upright('PROJECT', 1080, 500), word('SHEET TITLE', 1062, 640), word('DATE', 1062, 700), word('Sheet Number', 1062, 760), word('S2.1', 1062, 780, 14),
    ];
    expect(titleBlockOf(sheet({ words, lines: [...frame(20, 20, 1150, 802), line(1050, 20, 1050, 822)] }))).toEqual({ x: 1050, y: 20, width: 140, height: 802 });
  });

  it('knows its words with their letters set apart, and does not mind a scale under every figure', () => {
    const block = table(700, 770, [60, 90, 60, 90], [['縮', '1/50', '図', 'A-01'], ['TITLE', '平面図', 'ITEMS', '仕様']]);
    const apart = [word('尺', 720, 778, 7), word('番', 865, 778, 7)];
    const scales = [200, 400, 600, 800].map((x) => word('SCALE', x, 400));
    expect(titleBlockOf(sheet(block, { words: [...apart, ...scales] }))).toMatchObject({ x: 700, y: 770 });
  });

  it('takes no list of drawings for one: there each of its words is the head of a column', () => {
    const rows = ['一层平面图', '二层平面图', '立面图', '剖面图', '节点详图'].map((name, n) => [`${n + 1}`, `JS-0${n + 1}`, name, '1:100']);
    const list = table(760, 300, [50, 90, 180, 80], [['序号', '图号', '图名', '比例'], ...rows]);
    expect(titleBlockOf(sheet(list))).toBeNull();
    const block = table(700, 770, [90, 120, 90, 120], [['工程名称', '教学楼', '图号', 'JS-01'], ['图名', '图纸目录', '比例', '1:100']]);
    expect(titleBlockOf(sheet(list, block))).toMatchObject({ x: 700, y: 770 });
  });

  it('is none where there is none, or its words stand here and there', () => {
    expect(titleBlockOf(sheet({ words: [word('平面図', 100, 100)], lines: frame(20, 20, 1150, 802) }))).toBeNull();
    const about = [word('SCALE', 200, 300), word('DATE', 900, 100), word('TITLE', 1080, 780), word('SCALE', 600, 500)];
    expect(titleBlockOf(sheet({ words: about, lines: [line(1050, 20, 1050, 822)] }))).toBeNull();
  });
});
