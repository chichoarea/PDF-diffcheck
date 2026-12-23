import { describe, expect, it } from 'vitest';
import { center, unionRect } from '../geometry';
import { clausesOf } from './clauses';
import { linesAround, type Drawing } from './drawing';
import { line, sheet, word } from './testSheet';

type Row = [text: string, x: number, size?: number];
/** Lines of text one under the other, `step` apart (or after the gap given before one of them). */
function column(rows: readonly (Row | number)[], y = 100, step = 14): Drawing['words'] {
  let at = y;
  return rows.flatMap((row) => {
    if (typeof row === 'number') return ((at += row), []);
    const [text, x, size = 10] = row;
    at += step;
    return [word(text, x, at, size)];
  });
}
/** Under what the change of a text that holds `part` is told to be. */
function under(drawing: Drawing, part: string) {
  const changed = drawing.words.find(({ text }) => text.includes(part))!;
  const { x, y } = center(changed.bbox);
  const told = clausesOf(drawing.words, linesAround(drawing.lines))({ x: x - 2, y: y - 2, width: 4, height: 4 });
  return told && [told.section, told.clause].filter(Boolean).join(' ');
}

describe('clausesOf', () => {
  it('tells the heading a clause is under, and its number, on whichever of its lines', () => {
    const notes = sheet({
      words: column([
        ['CONCRETE', 100, 12], 8, ['1.', 100], -14, ['CONCRETE WORK SHALL CONFORM TO ACI 301.', 120], ['STRENGTHS ARE LISTED IN TABLE 1.', 120],
        ['2.', 100], -14, ['PROVIDE 6 PERCENT ENTRAINED AIR', 120], ['IN CONCRETE EXPOSED TO FREEZING.', 120],
        12, ['STRUCTURAL STEEL', 100, 12], 8, ['1.', 100], -14, ['WIDE FLANGE SHAPES: ASTM A992.', 120],
      ]),
    });
    expect(under(notes, 'LISTED')).toBe('CONCRETE 1');
    expect(under(notes, 'PROVIDE')).toBe('CONCRETE 2');
    expect(under(notes, 'FREEZING')).toBe('CONCRETE 2');
    expect(under(notes, 'FLANGE')).toBe('STRUCTURAL STEEL 1');
  });

  it('knows a heading by how it is numbered, too, where all is in one size', () => {
    const chinese = sheet({ words: column([
      ['二、设计依据:', 100], ['2.1、本工程依据委托方提供的原有平面图。', 114], ['2.2、本工程遵守国内有关规范,主要包括:', 114], ['《建筑设计防火规范》', 136], 4,
      ['三、地面工程:', 100], ['3.1有水房间的楼地面应低于相邻房间20mm。', 114],
    ]) });
    expect(under(chinese, '防火')).toBe('二、设计依据 2.2');
    expect(under(chinese, '有水')).toBe('三、地面工程 3.1');
    const japanese = sheet({ words: column([
      ['3. 鉄筋工事', 100], ['(1) 鉄筋の種別はSD345とする。', 110], ['(2) 継手は重ね継手とし、その長さは', 110], ['40dとする。', 126],
    ]) });
    expect(under(japanese, '40d')).toBe('3. 鉄筋工事 (2)');
  });

  it('…of several headings over one another the one that has the clauses, not a clause of its own', () => {
    const nested = sheet({
      words: column([
        ['D. REINFORCING STEEL', 100, 11], ['1. ALL STEEL SHALL BE NEW STOCK.', 110], ['2. REINFORCING STEEL TO BE:', 110],
        ['a. ASTM A615, GRADE 60 DEFORMED BARS.', 124], ['b. ASTM A185, FOR WELDED WIRE FABRIC.', 124],
      ]),
    });
    expect(under(nested, 'A185')).toBe('D. REINFORCING STEEL 2');
    const titled = sheet({ words: column([
      ['構造設計標準仕様', 140, 16], 6, ['一、一般事項', 100, 12], ['1.1 本工程の設計図書は次による。', 100], ['1.2 寸法の単位はmmとする。', 100],
    ]) });
    expect(under(titled, '寸法')).toBe('一、一般事項 1.2');
  });

  it('knows a heading that has a line under it, or none but what stands under it', () => {
    const list = sheet({ words: column([['ABBREVIATIONS', 100], 4, ['HDG', 100], ['LLV', 100], ['NTS', 100], ['TYP', 100]]), lines: [line(100, 121, 178, 121)] });
    expect(under(list, 'NTS')).toBe('ABBREVIATIONS');
  });

  it('knows one over the first clause, and takes no callout or line of a sentence for one', () => {
    const plain = sheet({ words: column([
      ['NOTES:', 100], ['1. ALL DIMENSIONS ARE IN MILLIMETRES.', 100], ['2. DO NOT SCALE THIS DRAWING.', 100], ['REFER TO THE SCHEDULE FOR SIZES.', 114],
    ]) });
    expect(under(plain, 'REFER')).toBe('NOTES 2');
    expect(under(plain, 'NOTES')).toBe('');
    const callout = sheet({ words: column([
      ['W14x43 BLOCKING', 100, 12], ['BEAM UNDER W16x50', 100], ['BLOCKING BEAM @ 16" O.C.', 100], ['SEE ARCH. DRAWINGS', 100],
    ]).map((one) => ({ ...one, noted: true as const })) });
    expect(under(callout, 'UNDER')).toBeNull();
    const sentence = sheet({ words: column([
      ['1. 部材の寸法は次による。', 100], ['構造用合板は特類とする。', 116, 11], ['2. 継手は構造図による。', 100], ['3. 釘はN50とする。', 100],
    ]) });
    expect(under(sentence, 'N50')).toBe('');
  });

  it('takes what is only a space apart for one line, and the next column for another', () => {
    const line2 = [word('3.', 100, 142, 10), word('断熱材は高性能グラスウール16K', 124, 142, 10), word('120mmとする。', 280, 142, 10)];
    const other = column([['仕上表', 330, 12], ['1. 床は合板とする。', 330], ['2. 壁はクロス貼とする。', 330], ['天井も同じとする。', 330]]);
    const notes = sheet({ words: [...column([['特記事項', 100, 12], ['1. 寸法はmmとする。', 100], ['2. 柱は105角とする。', 100]]), ...line2, ...other] });
    expect(under(notes, '120mm')).toBe('特記事項 3');
    expect(under(notes, '天井')).toBe('仕上表 2');
  });

  it('tells of several clauses at once what all of them are under', () => {
    const notes = sheet({ words: column([
      ['二、设计依据', 100, 12], ['2.1', 100], -14, ['《建筑结构可靠性设计统一标准》', 124], ['2.2', 100], -14, ['《建筑结构荷载规范》', 124], ['2.3', 100], -14,
      ['《建筑抗震设计标准》', 124], 6, ['三、荷载取值', 100, 12], ['3.1', 100], -14, ['病房2.0kN/m2,走廊2.5kN/m2。', 124],
    ]) });
    const at = clausesOf(notes.words, linesAround(notes.lines));
    const over = (...texts: string[]) => at(texts.map((text) => notes.words.find((word) => word.text === text)!.bbox).reduce(unionRect));
    expect(over('2.2', '2.3')).toEqual({ section: '二、设计依据' });
    expect(over('2.3', '3.1')).toEqual({});
    // A whole part with its heading is what the heading says; the heading alone is in nothing.
    expect(over('三、荷载取值', '病房2.0kN/m2,走廊2.5kN/m2。')).toEqual({ section: '三、荷载取值' });
    expect(over('三、荷载取值')).toEqual({});
    // The small figure of m² is no line of its own.
    const load = sheet({ words: [
      ...column([['三、荷载取值', 100, 12], ['3.1 病房2.0kN/m2。', 100], ['3.2 走廊3.5kN/m', 100], ['3.3 屋面0.5kN/m2。', 100]]), word('2', 175, 142, 5),
    ] });
    const low = load.words.find(({ text }) => text.startsWith('3.2'))!.bbox;
    expect(clausesOf(load.words, linesAround([]))({ x: 124, y: low.y - 4, width: 60, height: low.height + 4 })).toEqual({ section: '三、荷载取值', clause: '3.2' });
  });

  it('knows the sections of a specification', () => {
    const page = sheet({
      words: column([
        ['SECTION A: GENERAL REQUIREMENTS', 100], ['1. THESE NOTES APPLY.', 112], ['2. VERIFY ALL DIMENSIONS.', 112],
        ['SECTION 05 12 00: STRUCTURAL TESTING, INSPECTION, AND OBSERVATION', 100], ['1. PROVIDE TESTS FOR ALL', 112], ['ITEMS.', 124],
        ['PART WILL BE COATED BEFORE', 124], ['2. SUBMIT RESULTS.', 112],
      ]),
    });
    expect(under(page, 'VERIFY')).toBe('SECTION A: GENERAL REQUIREMENTS 2');
    expect(under(page, 'COATED')).toBe('SECTION 05 12 00: STRUCTURAL TESTING, INSPECTION, AND OBSERVATION 1');
  });

  it('ends at the name of a figure under them', () => {
    const notes = sheet({ words: column([
      ['NOTES', 100, 12], ['1. NOTCH THE STUD WHERE BLOCKING', 100], ['ALLOWS.', 112], ['2. BEND THE TRACK.', 100], ['TYPICAL METAL STUD', 100, 12],
      ['INTERSECTION DETAIL', 100, 12], ['SEE PLAN.', 100],
    ]) });
    const names = new Set(notes.words.filter(({ text }) => text === 'TYPICAL METAL STUD'));
    const at = clausesOf(notes.words, linesAround([]), names);
    expect(notes.words.map(({ bbox }) => at(bbox)?.clause ?? null)).toEqual([null, '1', '1', '2', null, null, null]);
    // What is a heading of notes itself is not the name of a figure.
    expect(clausesOf(notes.words, linesAround([]), new Set([notes.words[0]!]))(notes.words[3]!.bbox)).toEqual({ section: 'NOTES', clause: '2' });
  });

  it('says so where the sheet has several notes with one heading, or where that is one letter', () => {
    const [left, right] = [100, 400].map((x) => column([['NOTES', x, 12], ['1. SEE PLAN FOR SIZES.', x], ['2. USE GRADE 50 STEEL.', x], ['3. FIELD WELD.', x]]));
    const clause = clausesOf([...left!, ...right!], linesAround([]));
    expect(clause(right![2]!.bbox)).toEqual({ section: 'NOTES', clause: '2', among: right![0]!.bbox, isShared: true });
    const one = column([['注:', 100], ['1. 后浇带两侧应设钢丝网。', 100], ['2. 板内钢筋不断开。', 100], ['3. 长度1600mm。', 100]]);
    expect(clausesOf(one, linesAround([]))(one[2]!.bbox)).toEqual({ section: '注', clause: '2', among: one[0]!.bbox });
  });

  it('knows a heading that stands before the first line of the notes, apart from it or in one text with it', () => {
    const at = (words: Drawing['words'], part: string) => clausesOf(words, linesAround([]))(words.find(({ text }) => text.includes(part))!.bbox);
    const apart = [
      word('注', 57, 114, 10),
      ...column([
        ['(ア)', 77], -14, ['ふたは、鋳鉄製とする。', 104], ['(イ)', 77], -14, ['立上り部は、硬質ポリ塩化ビニル管の', 104], ['VU又は同等品とする。', 98],
        ['(ウ)', 77], -14, ['台座を設ける。', 104],
      ]),
    ];
    const note = { section: '注', among: apart[0]!.bbox };
    expect(at(apart, '鋳鉄製')).toEqual({ ...note, clause: '(ア)' });
    expect(at(apart, '同等品')).toEqual({ ...note, clause: '(イ)' });
    expect(at(apart, '台座')).toEqual({ ...note, clause: '(ウ)' });
    const together = column([['说明:1、尺寸以毫米计。', 100], ['2、标高以米计。', 128], ['3、焊缝高度6mm。', 128], ['未注明的见总说明。', 142]]);
    expect(at(together, '毫米')).toEqual({ section: '说明', clause: '1' });
    expect(at(together, '未注明')).toEqual({ section: '说明', clause: '3' });
    const joined = column([['注(ア)表示は、次による。', 100], ['(イ)材質は、鋼板とする。', 110], ['(ウ)台座を設ける。', 110]]);
    expect(at(joined, '鋼板')).toMatchObject({ section: '注', clause: '(イ)' });
    // The number with the heading, and what it says a text of its own, over two lines.
    const broken = [
      word('注(ア)', 57, 645, 10), word('給油口、通気口の取付位置は、据付位置に適合させ', 101, 645, 10), word('る。', 101, 661, 10), word('(イ)', 68, 677, 10),
      word('必要に応じ、ブレースを入れる。', 102, 677, 10),
    ];
    expect([at(broken, '給油口'), at(broken, 'る。'), at(broken, 'ブレース')]).toMatchObject([
      { section: '注', clause: '(ア)' }, { section: '注', clause: '(ア)' }, { section: '注', clause: '(イ)' },
    ]);
    const english = column([['NOTES: 1. DO NOT SCALE.', 100], ['2. VERIFY IN FIELD.', 135], ['3. SEE S-101.', 135]]);
    expect(at(english, 'VERIFY')).toEqual({ section: 'NOTES', clause: '2' });
  });

  it('…and ends with what is set in under it: the text that goes on after a note is not in that', () => {
    const at = (words: Drawing['words'], part: string) => clausesOf(words, linesAround([]))(words.find(({ text }) => text.includes(part))!.bbox);
    const page = column([
      ['5.2 布点数量', 100], ['采样点数量按下式计算,式中各量见表2。', 120], ['注: s和d的量纲一致。', 120], ['示例:', 120],
      ['某地土壤的浓度范围为0~13,初步布设', 120], ['3.25倍的点位,再重新选择自由度。', 100],
    ]);
    expect(at(page, '量纲')).toMatchObject({ section: '注' });
    for (const text of ['示例', '某地土壤', '3.25']) expect(at(page, text)?.section, text).not.toBe('注');
    // Numbers go on where the heading is, too.
    const out = column([['NOTES: 1. DO NOT SCALE.', 100], ['2. ALL DIMENSIONS ARE GIVEN IN', 100], ['MILLIMETRES.', 112], ['3. PAINT GREY.', 100]]);
    expect([at(out, 'MILLI'), at(out, 'PAINT')]).toMatchObject([{ section: 'NOTES', clause: '2' }, { section: 'NOTES', clause: '3' }]);
  });

  it('…of one line or two, too: then it says where it is, as there may be more of them', () => {
    const words = [
      word('注', 100, 100, 10), word('アルミ合金製とする。', 120, 100, 10), word('NOTE: FIELD VERIFY.', 400, 300, 10), word('注意して施工する。', 100, 400, 10),
      word('備考', 300, 500, 10), word('有効長さ', 312, 500, 10),
    ];
    const at = clausesOf(words, linesAround([]));
    expect(at(words[1]!.bbox)).toEqual({ section: '注', among: words[0]!.bbox });
    expect(at(words[2]!.bbox)).toMatchObject({ section: 'NOTE' });
    expect(at(words[2]!.bbox)!.among!.x).toBe(words[2]!.bbox.x);
    expect(at(words[3]!.bbox)).toBeNull();
  });

  it('tells a heading that may as well be the name of a room: larger, over a few lines that are not numbered', () => {
    const room = sheet({ words: column([['LDK', 100, 16], 4, ['勾配天井 H=2800', 100], ['床暖房', 100], ['壁付エアコン', 100]]) });
    expect(clausesOf(room.words, linesAround([]))(room.words[2]!.bbox)).toEqual({ section: 'LDK', isName: true });
  });

  it('knows notes by their name, whatever number they go on with', () => {
    const at = (heading: string) => sheet({ words: column([
      [heading, 100], ['SCRIBE THE NUMBER OF THE PART ON', 112], ['THE SURFACE THAT IS NOTED.', 112], ['6. WEIGHT 2 LB.', 100],
      ['9. ALL HOLES SHALL BE PREPARED', 100], ['TO THE CATALOG.', 112],
    ]) });
    expect(under(at('NOTES CONTINUED:'), 'CATALOG')).toBe('NOTES CONTINUED 9');
    expect(under(at('GENERAL NOTES (CONT.)'), 'CATALOG')).toBe('GENERAL NOTES (CONT.) 9');
    expect(under(at('注記'), 'CATALOG')).toBe('注記 9');
    expect(under(at('SEE NOTES ON SHEET 3'), 'CATALOG')).toBe('');
    expect(under(at('SEE NOTES'), 'CATALOG')).toBe('');
  });

  it('goes by a clause with a name, where the heading over it is on another page', () => {
    const page = sheet({
      words: column([
        ['2.2.8.1', 100], -14, ['ベローズ形', 144], ['(1)', 104], -14, ['鋼製フランジ付きで、ベローズは、ステンレス鋼板', 130], ['によるものとする。', 118],
        ['2.2.8.2', 100], -14, ['合成ゴム製', 144], ['(1)', 104], -14, ['鋼製のフランジ付きで、補強材を挿入した', 130], ['ものとする。', 118],
      ]),
    });
    expect(under(page, '補強材')).toBe('2.2.8.2 合成ゴム製 (1)');
    expect(under(page, 'によるもの')).toBe('2.2.8.1 ベローズ形 (1)');
  });

  it('takes the number of the page for no clause', () => {
    const page = sheet({ words: column([
      ['第2章 地業工事', 100, 13], 4, ['2.1 一般事項', 100], ['この章は、地業工事に適用する。', 114], ['適用の範囲は特記による。', 114], ['24', 150],
    ]) });
    expect(under(page, '範囲')).toBe('第2章 地業工事 2.1');
    expect(under(page, '24')).toBe('第2章 地業工事 2.1');
  });

  it('…nor the end of a sentence, the first row of a table, or a measure', () => {
    const sentence = sheet({ words: column([
      ['OBSERVATION REQUIREMENTS OF THE BUILDING CODE', 100], -3, ['SECTION 1702 MAY BE SATISFIED:', 100], 6, ['a. PRIOR TO PLACEMENT OF CONCRETE.', 100],
      ['b. DURING STEEL ERECTION.', 100], ['c. PRIOR TO WELDING.', 100],
    ]) });
    expect(under(sentence, 'DURING')).toBe('');
    const rows = ['FLOW ALARM', 'LEVEL ALARM', 'PRESSURE ALARM', 'POWER FAILURE'];
    const table = sheet({ words: column(rows.map((text) => [text, 100])), lines: rows.map((_, i) => line(98, 121 + 14 * i, 190, 121 + 14 * i)) });
    expect(under(table, 'PRESSURE')).toBeNull();
    const near = sheet({ words: column(rows.map((text) => [text, 100])), lines: [line(100, 170, 160, 170), line(200, 121, 260, 121)] });
    expect(under(near, 'PRESSURE')).toBeNull();
    // The strokes of letters that are drawn as lines are no underline either.
    const marks = sheet({ words: column(['FI', 'FS', 'FT', 'FY', 'HS'].map((text) => [text, 100])), lines: [line(101, 120, 105, 120)] });
    expect(under(marks, 'FY')).toBeNull();
    const roof = sheet({ words: column([['下屋の仕様', 100, 13], 6, ['4.5寸勾配', 100], ['たる木間隔:303mm', 100], ['軒の出:600mm', 100]]) });
    expect(under(roof, '勾配')).toBe('下屋の仕様');
  });

  it('knows one in brackets', () => {
    const marked = sheet({ words: column([['【特記事項】', 100], ['・釘はN50とする。', 100], ['・合板は特類とする。', 100], ['・金物は同等品以上とする。', 100]]) });
    expect(under(marked, '合板')).toBe('【特記事項】');
  });

  it('keeps to its column, however near the next one is', () => {
    const [left, right] = [
      column([
        ['四、主要结构材料', 100, 12], ['4.1', 100], -14, ['混凝土强度等级见表1;处于地下室外墙、底板', 116], ['土抗渗等级为P10。', 116], ['4.2', 100], -14,
        ['钢筋采用HPB300级、HRB400级;抗震等级为一', 116],
      ]),
      column([
        ['七、地基与基础', 332, 12], ['7.1', 332], -14, ['本工程采用钻孔灌注桩基础。', 348], ['层中风化砂岩。', 348], ['7.2', 332], -14,
        ['基坑开挖至设计标高。', 348],
      ]),
    ];
    const notes = sheet({ words: [...left, ...right] });
    expect(under(notes, '基坑')).toBe('七、地基与基础 7.2');
    expect(under(notes, '砂岩')).toBe('七、地基与基础 7.1');
    expect(under(notes, 'HPB300')).toBe('四、主要结构材料 4.2');
  });

  it('says of a note without one that it is a note, and nothing of a label', () => {
    const bare = sheet({ words: column([['1. 図中の寸法はmmとする。', 100], ['2. 特記なき壁厚は150とする。', 100], ['3. 開口部の補強は構造図による。', 100]]) });
    expect(under(bare, '壁厚')).toBe('');
    const labels = sheet({ words: [word('LDK', 300, 300, 12), word('(24.60m2)', 296, 316), word('トイレ', 500, 300), word('主寝室', 300, 500)] });
    for (const label of ['24.60', 'トイレ', '主寝室']) expect(under(labels, label), label).toBeNull();
    // Labels one under the other, each of a thing of its own, stand further apart than the lines of a text.
    const stacked = sheet({ words: column([['90°支管(塩ビ製)', 100], ['接続雨水桝', 116], ['接続汚水桝', 116]], 100, 27) });
    for (const label of ['90°', '雨水', '汚水']) expect(under(stacked, label), label).toBeNull();
    // …or as close, at the ends of lines that point at the parts of one thing: but these are short.
    const parts = sheet({ words: column([['化粧キャップ', 100], ['ナット', 118], ['ボルト', 118], ['フランジ', 114]], 100, 14) });
    for (const label of ['キャップ', 'ナット', 'ボルト', 'フランジ']) expect(under(parts, label), label).toBeNull();
    const text = sheet({ words: column(
      [['排水立て管の伸頂通気管は、最高階の器具のあふれ縁より', 100], ['150mm以上高い点で、伸頂通気管に連結しなければ', 100], ['ならない。', 100]], 100, 14,
    ) });
    for (const line of ['伸頂通気管は', '150mm', 'ならない']) expect(under(text, line), line).toBe('');
  });
});
