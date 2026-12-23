import { describe, expect, it } from 'vitest';
import type { RawText } from '../engine';
import { DEFAULT_PARAMS } from '../params';
import { blocksOf, isNote, labelsOf, leadOf, piecesOf } from './lines';

const params = DEFAULT_PARAMS.notes;

const widthOf = (text: string, size: number) => [...text].reduce((w, ch) => w + (/[　-鿿＀-￯]/u.test(ch) ? size : size / 2), 0);

/** A text whose baseline starts at (x, y). */
const raw = (str: string, x: number, y: number, size = 10, width = widthOf(str, size)): RawText => ({
  str,
  x,
  y,
  bbox: { x, y: y - 0.8 * size, width, height: size },
  angle: 0,
  size,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
});

const pieces = (texts: RawText[]) => piecesOf(texts, 0, params);
const read = (texts: RawText[]) => pieces(texts).map((piece) => piece.text);

describe('what a note begins with', () => {
  it.each([
    ['(1)設計用水平震度', '(1)'],
    ['(イ)表示寸法は', '(イ)'],
    ['注(イ)危険物の', '注(イ)'],
    ['注 (イ) 危険物の', '注 (イ) '],
    ['注1) 既設配管', '注1) '],
    ['注1 既設配管', '注1 '],
    ['備考 1. 塗装は', '備考 1. '],
    ['NOTES: 1. All dimensions', 'NOTES: 1. '],
    ['注:所有尺寸', '注:'],
    ['※1 印は', '※1 '],
    ['2. All dimensions', '2. '],
    ['1、本工程采用', '1、'],
    ['一、工程概况', '一、'],
    ['十二、其他', '十二、'],
    ['①鋼材は溶融亜鉛めっきとする。', '①'],
    ['② 接合部は', '② '],
    ['①层高超过4m时', '①'],
    ['A. ALL CONCRETE SHALL', 'A. '],
    ['IV. MATERIALS', 'IV. '],
  ])('%s', (text, lead) => expect(leadOf(text)).toBe(lead));

  it.each([
    '・・・・・・64',
    '……12',
    '※印は、附属品とする。',
    '注3階の機器は別途。',
    '注意事項を守る。',
    '3階平面図',
    '100、150、200',
    'Noted on site',
    '①のみとし、それ以外は',
    '①～③の工程',
    '①和②的做法',
    // A layer of the ground, a line of the plan.
    '⑦层中风化砂岩',
    '③轴交Ⓐ轴',
    '①通りの柱',
    '1、2階の機器',
    '一、二级的框架',
    'I.D. 200',
    // Of a list, or an amount: the text alone does not say which.
    '4.1 GENERAL',
    '2 台',
  ])('not of %s', (text) => expect(leadOf(text)).toBe(''));
});

describe('a number that may be an amount', () => {
  /** What numbers each line, and the rest of it. */
  const parted = (texts: RawText[]) => pieces(texts).map(({ number, text }) => [number, text.slice(number.length)]);

  it('numbers a note where the one before it or after it does', () => {
    // Set apart from its text; the next one is in another column, and says a figure first.
    const apart = [raw('4.1', 50, 100), raw('混凝土强度等级见表', 96, 100), raw('钢筋的保护层厚度', 96, 116), raw('4.2', 300, 100), raw('200厚加气混凝土砌块', 346, 100)];
    expect(parted(apart)).toEqual([
      ['4.1', '混凝土强度等级见表'],
      ['4.2 ', '200厚加气混凝土砌块'],
      ['', '钢筋的保护层厚度'],
    ]);
    // In one text with it, and from one section to the next.
    expect(parted([raw('1.2 适用范围', 50, 100), raw('2.1　基本原则', 50, 120)])).toEqual([['1.2', '适用范围'], ['2.1', '基本原则']]);
    expect(parted([raw('3.1 GENERAL', 50, 100), raw('3.1.1 ALL WORK SHALL CONFORM', 50, 120)])).toEqual([['3.1 ', 'GENERAL'], ['3.1.1 ', 'ALL WORK SHALL CONFORM']]);
    // A figure and no more, set apart, in one column.
    expect(parted([raw('1　本工事は次による。', 50, 100), raw('2', 50, 120), raw('工事範囲は図示による。', 70, 120)])).toEqual([['1', '本工事は次による。'], ['2', '工事範囲は図示による。']]);
  });

  it('is an amount anywhere else', () => {
    const none = (texts: RawText[]) => expect(parted(texts).map(([number]) => number).filter(Boolean)).toEqual([]);
    none([raw('4.1', 50, 100), raw('混凝土强度等级见表', 96, 100)]);
    none([raw('1.5倍以上とする。', 50, 100), raw('1.5倍以上とする。', 50, 200)]);
    none([raw('1.5 kN/m2とする。', 50, 100), raw('1.6 kN/m2とする。', 50, 116)]);
    none([raw('2.5以上とする。', 50, 100), raw('2.6以下とする。', 50, 116)]);
    // The rows of a table without lines.
    none([raw('1.1', 50, 100), raw('200', 80, 100), raw('1.2', 50, 116), raw('210', 80, 116)]);
    none([raw('1.1', 50, 100), raw('mm', 80, 100), raw('1.2', 50, 116), raw('mm', 80, 116)]);
    // Without room after it, or in two places of the sheet.
    none([raw('1本とする。', 50, 100), raw('2本とする。', 50, 116)]);
    none([raw('1', 50, 100), raw('平面図', 70, 100), raw('2', 300, 100), raw('立面図', 320, 100)]);
  });
});

describe('the labels on one line', () => {
  const labels = (texts: RawText[]) => pieces(texts).flatMap((piece) => labelsOf(piece).map((label) => label.text));

  it('are two where words stand a letter apart', () => {
    const texts = [raw('鋼製フランジ', 153, 367), raw('遊合形フランジ', 221, 367)];
    expect(labels(texts)).toEqual(['鋼製フランジ', '遊合形フランジ']);
    const [piece] = pieces(texts);
    expect(labelsOf(piece!).map(({ raws, lie, body }) => [raws, lie.start, lie.end, body])).toEqual([
      [[texts[0]], 153, 213, 153],
      [[texts[1]], 221, 291, 221],
    ]);
    expect(labels([raw('楼梯间', 100, 50), raw('常闭', 140, 50)])).toEqual(['楼梯间', '常闭']);
  });

  it('are one where the letters of a word are spaced out, and where words follow one another', () => {
    expect(labels([raw('空', 100, 50), raw('気', 119, 50), raw('調', 138, 50)])).toEqual(['空気調']);
    expect(labels([raw('φ', 100, 50), raw('100', 112, 50)])).toEqual(['φ 100']);
    expect(labels([raw('PUMP', 100, 50), raw('ROOM', 124, 50)])).toEqual(['PUMP ROOM']);
    // The line of a note is one, whatever its number is away from it.
    expect(labels([raw('(1)', 100, 50), raw('設計用', 135, 50), raw('水平震度', 173, 50)])).toEqual(['(1)設計用水平震度']);
  });
});

describe('the pieces of the lines of a sheet', () => {
  it('joins what stands on one line without a wide gap, and parts what does not', () => {
    expect(read([raw('排水管は', 100, 200), raw('VPとする。', 143, 200), raw('W=1,200', 300, 200)])).toEqual(['排水管はVPとする。', 'W=1,200']);
  });

  it('takes the number of a note with what it is of, however wide the gap', () => {
    const texts = [raw('注', 90, 200), raw('(ｲ)', 115, 200), raw('排水管はVPとする。', 160, 200)];
    const [piece] = pieces(texts);
    expect(piece!.text).toBe('注(イ)排水管はVPとする。');
    expect(piece!.body).toBe(160);
    expect(piece!.raws).toEqual(texts);
  });

  it('takes a number set smaller than its text, and a little off the line, with it', () => {
    const [piece, ...others] = pieces([raw('（12）', 67, 505, 9), raw('温度指示調節器', 104, 505.6, 11), raw('の仕様', 181, 505.6, 11)]);
    expect(others).toEqual([]);
    expect([piece!.text, piece!.size]).toEqual(['(12)温度指示調節器の仕様', 11]);
    // Not a mark beside a heading twice its size, nor text of another size after the number's own.
    expect(read([raw('(a)', 50, 100, 7), raw('断面図', 72, 100, 14)])).toEqual(['(a)', '断面図']);
    expect(read([raw('(a)', 50, 100, 9), raw('断面図', 72, 100, 9), raw('S=1/50', 102, 100, 6)])).toEqual(['(a)断面図', 'S=1/50']);
  });

  it('does not take a gap that wide after anything else', () => {
    expect(read([raw('排水管', 90, 200), raw('VP', 160, 200)])).toEqual(['排水管', 'VP']);
  });

  it('puts a letter drawn into empty brackets into them', () => {
    expect(read([raw('注', 90, 200), raw('(  )', 110, 200, 11, 16), raw('ｱ', 115, 199.2, 9, 5), raw('表示は記号とする。', 138, 200)])).toEqual([
      '注(ア)表示は記号とする。',
    ]);
  });

  it('takes a raised or lowered figure with what it is of', () => {
    // As they are drawn: the 2 of N/mm² at the top of its line, the 2 of CO₂ at the foot of it.
    const strength = [raw('圧縮強度は18N/mm', 100, 200), raw('2', 180, 196, 6), raw('とする。', 183, 200)];
    const [piece, ...others] = pieces(strength);
    expect(others).toEqual([]);
    expect(piece!.text).toBe('圧縮強度は18N/mm2とする。');
    expect(piece!.raws).toEqual(strength);
    expect(piece!.size).toBe(10);
    expect(read([raw('CO', 100, 200), raw('2', 110, 202, 6), raw('濃度検出器', 113, 200)])).toEqual(['CO2濃度検出器']);
    // One over the other after the same letter.
    expect(read([raw('σ', 100, 200), raw('2', 105, 195, 6), raw('max', 105, 203, 6), raw('以下とする', 114, 200)])).toEqual(['σ2max以下とする']);
  });

  it('…but no smaller text further off, nor over or under it', () => {
    expect(read([raw('平面図', 100, 200), raw('A-1', 136, 198, 6)])).toEqual(['平面図', 'A-1']);
    expect(read([raw('平面図', 100, 200), raw('A-1', 130, 188, 6)])).toEqual(['A-1', '平面図']);
  });

  it('parts text of two sizes', () => {
    expect(read([raw('平面図', 100, 200, 14), raw('S=1/50', 144, 200, 8)])).toEqual(['平面図', 'S=1/50']);
  });

  it('leaves slanted text alone', () => {
    expect(read([{ ...raw('斜めの文字', 100, 200), angle: 30 }])).toEqual([]);
  });
});

/** The notes among the blocks of some lines of text, each [text, x], one under the other. */
const notes = (lines: [string, number][], pitch = 16) =>
  blocksOf(pieces(lines.map(([text, x], n) => raw(text, x, 200 + n * pitch))), params)
    .filter((block) => isNote(block, params))
    .map((block) => block.map((piece) => piece.text));

describe('the notes of a sheet', () => {
  it('finds a list whose items run over several lines', () => {
    // Its first line goes on where its text begins, not where its number does.
    const texts = [
      raw('注（ｲ）', 49, 200),
      raw('給水入口、給水出口、膨張口、排水口の取付位置は、タ', 104, 200),
      raw('ンクの据付位置に適合させる。', 104, 216),
      raw('（ﾛ）', 59, 232),
      raw('必要に応じ、架台にブレースを入れる。', 104, 232),
    ];
    expect(blocksOf(pieces(texts), params).map((block) => block.map((piece) => piece.text))).toEqual([
      ['注(イ)給水入口、給水出口、膨張口、排水口の取付位置は、タ', 'ンクの据付位置に適合させる。', '(ロ)必要に応じ、架台にブレースを入れる。'],
    ]);
  });

  it('finds general notes in English', () => {
    const lines: [string, number][] = [
      ['1. All dimensions are in millimetres unless', 50],
      ['noted otherwise.', 62],
      ['2. Do not scale from this drawing.', 50],
    ];
    expect(notes(lines)).toHaveLength(1);
  });

  it('takes no label for one, nor names under one another', () => {
    expect(notes([['ダンプ用出入口扉', 50], ['(H=1.0m・W=1.8m)', 50]])).toEqual([]);
    expect(notes([['平面図', 50], ['立面図', 50], ['断面図', 50]])).toEqual([]);
  });

  it('parts what is further down the page', () => {
    const lines: [string, number][] = [
      ['1. 排水管は硬質塩化ビニル管とする。', 50],
      ['2. 通気管は配管用炭素鋼鋼管とする。', 50],
    ];
    expect(notes(lines, 40)).toEqual([]);
  });

  it('begins anew at a number further out than all before it', () => {
    // The title of what comes next, right under the last line of a label.
    const lines = pieces([raw('(1)', 127, 231), raw('コンクリート', 155, 231), raw('床に設置する場合', 155, 244), raw('(b)', 95, 257), raw('アンカーボルトの取付要領', 129, 257), raw('下図による', 129, 270)]);
    const blocks = (loose: boolean) => blocksOf(lines, params, undefined, loose).map((block) => block.map((piece) => piece.text).join(' '));
    for (const loose of [false, true]) expect(blocks(loose)).toEqual(['(1)コンクリート 床に設置する場合', '(b)アンカーボルトの取付要領 下図による']);
    // A list goes on, its numbers a letter longer; and what is within a clause is followed by the next one.
    expect(notes([['(9)必要に応じ、架台にブレースを入れる。', 54], ['(10)必要に応じ、側板に補強を入れる。', 50]])).toHaveLength(1);
    expect(notes([['(1)次による。', 50], ['(ア)必要に応じ、架台にブレースを入れる。', 70], ['(2)必要に応じ、側板に補強を入れる。', 50]])).toHaveLength(1);
  });

  it('goes on in lines that begin a letter further out, or in, however that is rounded', () => {
    for (const off of [-0.01, 0, 0.01]) {
      const lines = [raw('注（ｲ）', 40, 100), raw('給水入口、給水出口、膨張口', 104, 100), raw('及び排水口の取付位置は', 94 + off, 116), raw('据付位置に適合させる。', 114 + off, 132)];
      expect(blocksOf(pieces(lines), params).map((block) => block.length)).toEqual([3]);
    }
  });

  it('keeps two columns side by side apart', () => {
    const left: [string, number][] = [['1. 排水管は硬質塩化ビニル管とする。', 50], ['2. 通気管は配管用炭素鋼鋼管とする。', 50]];
    const right: [string, number][] = [['3. 保温は特記仕様書による。', 400], ['4. 弁類はJIS規格品を使用する。', 400]];
    const texts = [left, right].flatMap((column) => column.map(([text, x], n) => raw(text, x, 200 + 16 * n)));
    expect(blocksOf(pieces(texts), params).map((block) => block.map((piece) => piece.text[0]))).toEqual([
      ['1', '2'],
      ['3', '4'],
    ]);
  });
});
