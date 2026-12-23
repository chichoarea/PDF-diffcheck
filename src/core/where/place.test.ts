import { describe, expect, it } from 'vitest';
import type { Rect } from '../geometry';
import { DEFAULT_PARAMS } from '../params';
import type { ChangeItem } from '../report';
import type { Drawing } from './drawing';
import { placesOf, tells, whereIs, withWhere, type Places } from './place';
import { at, figure, frame, grid, line, named, sheet, table, word } from './testSheet';

const params = DEFAULT_PARAMS.where;
const where = (drawing: Drawing, x: number, y: number, width?: number, height?: number) => whereIs(placesOf(drawing, params), at(x, y, width, height), params);
const names = (prefix: string, from: number, to: number) => Array.from({ length: Math.abs(to - from) + 1 }, (_, n) => `${prefix}${from + Math.sign(to - from) * n}`);
const under = (text: string, x: number, y: number, size = 10) => ({ words: [named(text, x, y, size)], lines: [line(x - 40, y + 7, x + 40, y + 7)] });
const labels = { words: Array.from({ length: 12 }, (_, n) => word('柱', 500 + 8 * n, 30, 6)) };

describe('tells', () => {
  it('knows by what a place can be told: a name, a mark; not a figure, nor how something is done', () => {
    for (const text of [
      '食洗機', 'トイレ', 'A部', 'LB4', 'L6(1)', 'KW12-R', 'K2X', 'W12x26', 'C232', 'KL5(5) 300x700', 'Print room 2.09', 'STRINGER', 'AW-3', '45L', '200 HDPE FRM',
      'EMBED AT DOUBLE COLUMN', 'のり面', 'コンセント',
    ]) expect(tells(text), text).toBe(true);
    for (const text of [
      '910', '1,820', 'φ13', 'H=2100', 'W900', 't1.5', 'R25.5', 'TYP', '2 MIN', 'X5" X6"', '1/4"', '1/50', '2.5帖', 'L5X3X', '" CLOSURE PL.', '令和元年', '元年',
      '平成27年3月', '7月', 'THICK 0.031', '4 PLACES', '300x700', '200×200×2', '700×700程度', '100程度', '110R', '0.024m3', 'R.050', '375LBS', '1,525 LBS-FT', '4x',
      'x12 LOCATIONS', 'O.D.', 'FEB/21/2012', 'PROVIDE', '3 SIDES TYP', 'MAXIMUM', '追加', '全面改訂', '变更', 'REVISED', '同上', '以下同じとする',
      '詳細は構造図による', 'SEE PLAN', '-', '柱', '(ステンレス鋼板製)', '(BY OTHERS)',
    ]) expect(tells(text), text).toBe(false);
    // Half of something: of brackets, of a sentence; or two of them that stand close together.
    for (const text of [
      '3ヵ所)', '(溝形鋼', 'AT STAIR SUPPORT', 'OF CTRLINE', 'A2 A2', 'COLUMN PER', 'SPLICE PL. WHERE', 'NOTE: PROVIDE', 'BLOCKING W/', 'の寸法', '調節器への',
      '原盥洗间墙砖、地砖及',
    ]) expect(tells(text), text).toBe(false);
    for (const text of ['(ア) 台座', '給水管 (冷水)', 'AT-1', 'ON-OFF弁', 'INLET']) expect(tells(text), text).toBe(true);
  });
});

describe('whereIs', () => {
  it('tells a place on a plan by its axes', () => {
    const plan = sheet(grid(names('X', 0, 6), names('Y', 4, 0), 200, 200));
    expect(where(plan, 350, 260)).toEqual({ axes: [['X2', 'X3'], ['Y3']], part: { x: 0, y: 0 } });
    expect(where(plan, 440, 380, 130, 130)).toEqual({ axes: [['X3', 'X5'], ['Y0', 'Y2']], part: { x: 1, y: 1 } });
    // Beside the plan, as far as its names stand; and far off.
    expect(where(plan, 260, 443)).toMatchObject({ axes: [['X1'], ['Y0']] });
    expect(where(plan, 260, 470)).toMatchObject({ axes: [['X1'], ['', 'Y0']] });
    expect(where(plan, 160, 160)).toMatchObject({ axes: [['', 'X0'], ['Y4', '']] });
    expect(where(plan, 1100, 700)).toEqual({ part: { x: 2, y: 2 } });
  });

  it('…of an elevation, which has them only one way, with how far up it is', () => {
    const { words, lines } = grid(names('', 1, 5), ['A'], 200, 200, 110);
    const elevation = sheet({
      words: words.filter(({ text }) => text !== 'A'),
      lines: [...lines.filter(({ pts }) => pts[0]! > 180), ...names('', 1, 5).map((_, n) => line(200 + 110 * n, 200, 200 + 110 * n, 500))],
    });
    expect(where(elevation, 310, 300)).toEqual({ axes: [['2']], part: { y: 1 } });
    expect(where(elevation, 365, 230)).toEqual({ axes: [['2', '3']], part: { y: 0 } });
  });

  it('…and not one figure by the axes of the plan beside it', () => {
    const plans = [grid(names('X', 0, 4), names('Y', 4, 0), 150, 200), { lines: [...figure(150, 200, 240, 240), ...figure(470, 200, 240, 240)] }] as const;
    const beside = sheet(labels, ...plans, under('1階平面図', 270, 520), under('A-A断面図', 590, 520));
    expect(where(beside, 210, 320)).toMatchObject({ figure: '1階平面図', axes: [['X1'], ['Y2']] });
    expect(where(beside, 480, 320)).toEqual({ figure: 'A-A断面図', part: { x: 0, y: 1 } });
  });

  it('…its numbers before its letters, and the figure first where there are several', () => {
    const turned = sheet(grid(['A', 'B', 'C', 'D'], ['1', '2', '3', '4', '5'], 200, 200));
    expect(where(turned, 260, 260).axes).toEqual([['2'], ['B']]);
    const both = sheet(
      labels, grid(names('X', 0, 4), names('Y', 4, 0), 150, 200), grid(names('X', 0, 4), names('Y', 4, 0), 700, 200),
      { lines: [...figure(150, 200, 240, 240), ...figure(700, 200, 240, 240)] }, under('1階平面図', 270, 520), under('2階平面図', 820, 520),
    );
    expect(where(both, 210, 320)).toEqual({ figure: '1階平面図', axes: [['X1'], ['Y2']], part: { x: 1, y: 1 } });
    expect(where(both, 940, 200)).toMatchObject({ figure: '2階平面図', axes: [['X4'], ['Y4']] });
    // Two that are called the same are not told by it.
    const alike = sheet(
      labels, { lines: figure(150, 200, 240, 240) }, { lines: figure(500, 200, 240, 240) }, { lines: figure(850, 200, 240, 240) }, under('断面図', 270, 520),
      under('断面図', 620, 520), under('平面図', 970, 520),
    );
    expect([where(alike, 210, 320).figure, where(alike, 560, 320).figure, where(alike, 910, 320).figure]).toEqual([undefined, undefined, '平面図']);
    // The title itself is no part of its figure.
    expect(where(both, 820, 520)).toEqual({ figure: '2階平面図', atTitle: true, part: {} });
  });

  it('says that it is in the title block, and no more', () => {
    const block = table(700, 770, [90, 120, 90, 120], [['工事名称', '〇〇邸新築工事', '図面番号', 'A-01'], ['図面名称', '平面図', '縮尺', '1/50']]);
    const drawing = sheet(block, grid(names('X', 0, 6), names('Y', 4, 0), 200, 200));
    expect(where(drawing, 1060, 793)).toEqual({ block: true, near: '縮尺', part: {} });
    expect(where(drawing, 1115, 785)).toEqual({ block: true, part: {} });
  });

  it('says that it is the number of the page, on a page that is no drawing sheet', () => {
    const page = (...more: Partial<Drawing>[]) => sheet({ words: [word('第2章 配管', 100, 60), word('41', 590, 800), word('41', 300, 400)] }, ...more);
    expect(where(page(), 594, 800)).toEqual({ pageNumber: true, part: {} });
    expect(where(page(), 304, 400)).not.toHaveProperty('pageNumber');
    expect(where(page(), 120, 60)).not.toHaveProperty('pageNumber');
    for (const text of ['- 41 -', '41/120', 'P.41', 'Page 41 of 120']) expect(
      whereIs(placesOf(sheet({ words: [word(text, 590, 800)] }), params), word(text, 590, 800).bbox, params), text,
    ).toMatchObject({ pageNumber: true });
    // There it may be anything: a field of the frame, an axis.
    expect(where(page({ lines: frame(20, 20, 1150, 802) }), 594, 800)).not.toHaveProperty('pageNumber');
  });

  it('says that it is outside of the frame of the sheet, as when it was plotted is', () => {
    const plotted = sheet({ lines: frame(40, 30, 1110, 782), words: [word('C:\\PLANS\\A-01.DWG', 60, 826, 6)] });
    expect(where(plotted, 80, 826)).toEqual({ outside: true, part: { x: 0, y: 2 } });
    expect(where(plotted, 80, 780)).toMatchObject({ part: { x: 0, y: 2 } });
    expect(where(plotted, 80, 780)).not.toHaveProperty('outside');
  });

  it('tells it by the fields of the frame', () => {
    const [w, h] = [1190, 842];
    const frames = {
      words: [
        ...names('', 8, 1).flatMap((name, n) => [14, h - 14].map((y) => named(name, 20 + ((w - 40) * (n + 0.5)) / 8, y, 7))),
        ...['F', 'E', 'D', 'C', 'B', 'A'].flatMap((name, n) => [14, w - 14].map((x) => named(name, x, 20 + ((h - 40) * (n + 0.5)) / 6, 7))),
      ],
      lines: frame(20, 20, w - 40, h - 40),
    };
    const circuit = sheet(frames, { words: [word('R12', 300, 300, 6), word('10k', 300, 308, 6), word('GND', 340, 320, 6), word('GND', 700, 320, 6)] });
    expect(where(circuit, 290, 306)).toEqual({ field: ['D7'], near: 'R12', part: { x: 0, y: 1 } });
    expect(where(circuit, 600, 400, 400, 300)).toEqual({ field: ['E6', 'C3'], part: { x: 1, y: 1 } });
  });

  it('tells it by what is written near it and nowhere else, larger letters from further off', () => {
    const plan = sheet({
      words: [word('洋室', 300, 300), word('洋室', 600, 300), word('ホール', 450, 340), word('910', 440, 300), word('LDK', 480, 280, 16)],
      lines: figure(250, 200, 500, 300),
    });
    expect(where(plan, 460, 325).near).toBe('ホール');
    expect(where(plan, 470, 300).near).toBe('LDK');
    // None is near enough; and something that goes over half of the sheet is near nothing.
    expect(where(plan, 700, 480).near).toBeUndefined();
    expect(where(plan, 500, 350, 500, 300).near).toBeUndefined();
    // A room by its name, whatever is said of it under that.
    const room = sheet({ words: [word('LDK', 300, 300), word('(24.60m2)', 290, 312), word('(14.8帖)', 292, 324)] });
    expect(where(room, 330, 340).near).toBe('LDK');
    // A name that goes on in the next lines is told whole, without what is said of its size.
    const callout = ['PEEK', 'INSULATING', 'WASHER', 'I.D. 0.250', 'THICK 0.031'].map((text, n) => word(text, 300, 300 + 9 * n, 7));
    expect(where(sheet({ words: callout }), 290, 330).near).toBe('PEEK INSULATING WASHER');
    // In a list of marks each is its own.
    const marks = ['HS', 'HCH', 'ACU', 'TEX'].map((text, n) => word(text, 300, 300 + 9 * n, 7));
    expect(where(sheet({ words: marks }), 290, 310).near).toBe('HCH');
    // Not by itself.
    expect(whereIs(placesOf(sheet({ words: [word('ホール', 450, 340)] }), params), word('ホール', 450, 340).bbox, params).near).toBeUndefined();
    const twoLines = sheet({ words: [word('メカニカル', 300, 300), word('アンカー', 300, 310), word('受け金物', 300, 340)] });
    expect(whereIs(placesOf(twoLines, params), { x: 300, y: 296, width: 40, height: 18 }, params, { isText: true }).near).toBe('受け金物');
    // Names close under each other are each its own if they do not line up, as the lines of one do.
    const leaders = sheet({ words: [word('通気口', 303, 300), word('返油口', 311, 313), word('油量指示計', 314, 326), word('の取付座', 314, 336)] });
    expect([
      where(leaders, 296, 300).near, where(leaders, 304, 313).near, where(leaders, 306, 326).near, where(leaders, 360, 340).near,
    ]).toEqual(['通気口', '返油口', '油量指示計', '油量指示計']);
    // What is said of a thing in longer lines under its name is no note.
    const said = sheet({ words: ['通気金物', '32A以上', 'GLより4,000以上立上げ', '建物開口部より1,000以上'].map((text, n) => word(text, 300, 300 + 10 * n)) });
    expect(where(said, 290, 330).near).toBe('通気金物');
    // Nor by the end of a text, whose line before is made of words as short as OF.
    const bracket = sheet({ words: ['WELD W/IN', 'OF PL @', 'SLAB'].map((text, n) => word(text, 300, 300 + 10 * n)) });
    expect(where(bracket, 296, 322).near).toBeUndefined();
    // Nor by a line of a note, or a cell of a table.
    const notes = { words: ['コンクリートの強度', '鉄筋の種別は次', 'アンカーボルト'].map((text, n) => word(text, 300, 300 + 12 * n)) };
    expect(where(sheet(notes, table(500, 300, [60, 60], [['記号', '寸法'], ['柱脚', '100']])), 290, 325).near).toBeUndefined();
    expect(where(sheet(notes, table(500, 300, [60, 60], [['記号', '寸法'], ['柱脚', '100']])), 495, 320).near).toBeUndefined();
  });

  it('…and not by the number of another sheet, as it stands in the mark of a section: it has the form of its own', () => {
    const own = (number: string) => sheet(
      { words: [word('S3.0', 300, 300), word('SA-1', 420, 300)], lines: figure(250, 200, 500, 300) },
      table(700, 770, [90, 120, 90, 120], [['PROJECT', 'HILLSIDE HOUSE', 'SHEET NO.', number], ['TITLE', 'FRAMING PLAN', 'SCALE', '1/50']]),
    );
    expect([where(own('S2.1'), 296, 310).near, where(own('S2.1'), 416, 310).near]).toEqual([undefined, 'SA-1']);
    // On a sheet that is numbered otherwise it may be anything.
    expect(where(own('A-01'), 296, 310).near).toBe('S3.0');
  });

  it('…from less far where its figure is told as well: beside a part of that it only leads astray', () => {
    const [near, far] = [at(300, 335), at(300, 350)];
    const lone = placesOf(sheet({ words: [word('給気口', 290, 300)], lines: figure(150, 250, 240, 240) }), params);
    expect([near, far].map((box) => whereIs(lone, box, params).near)).toEqual(['給気口', '給気口']);
    const both = placesOf(
      sheet(
        labels, { words: [word('給気口', 290, 300)], lines: figure(150, 250, 240, 240) }, { lines: figure(700, 250, 240, 240) }, under('正面図', 270, 520),
        under('側面図', 820, 520),
      ),
      params,
    );
    expect([near, far].map((box) => whereIs(both, box, params))).toEqual([
      { figure: '正面図', near: '給気口', part: { x: 1, y: 0 } }, { figure: '正面図', part: { x: 1, y: 1 } },
    ]);
  });

  it('…and not by a label that is there twice, the second of them beside the title of the figure', () => {
    const unit = (more: ReturnType<typeof word>[]) => sheet({
      words: [word('(a) 立形', 100, 60, 10), word('(b) 横形', 100, 460, 10), word('エアフィルター', 430, 280), ...more],
      lines: [...figure(120, 70, 300, 260), ...figure(120, 480, 300, 200)],
    });
    expect(where(unit([]), 415, 285).near).toBe('エアフィルター');
    expect(where(unit([word('エアフィルター', 340, 58)]), 415, 285)).toEqual({ figure: '(a) 立形', part: { x: 2, y: 2 } });
  });

  it('…also by a name of one letter that stands by itself, and by one whose letters are set apart, but not by a letter of that', () => {
    const lid = sheet({ words: [
      word('蓋', 300, 300), word('中蓋', 360, 330), word('上', 300, 420), word('受枠', 360, 450),
      ...[...'質量表'].map((letter, n) => word(letter, 600 + 16 * n, 300)),
    ] });
    expect(where(lid, 290, 290).near).toBe('蓋');
    // Between the two, a name says more.
    expect(where(lid, 345, 318).near).toBe('中蓋');
    // Up is up in many places.
    expect(where(lid, 325, 430).near).toBe('受枠');
    expect(where(lid, 604, 310).near).toBe('質量表');
  });

  it('…and the title of a table that stands beside a figure by itself, not by that figure', () => {
    const list = table(100, 540, [60, 60], [['種別', '質量(kg)'], ['縁塊', '89'], ['上ブロック', '60']]);
    const parts = sheet(
      labels, { lines: figure(230, 250, 240, 310) }, { lines: figure(700, 250, 240, 310) }, under('側面図', 350, 590), under('A-A断面図', 820, 590),
      { words: [...'質量表'].map((letter, n) => word(letter, 130 + 16 * n, 522)), lines: [line(125, 530, 175, 530)] }, list,
    );
    expect(where(parts, 150, 530, 50, 0)).toMatchObject({ near: '質量表' });
    expect(where(parts, 150, 530, 50, 0).figure).toBeUndefined();
    expect(where(parts, 300, 400).figure).toBe('側面図');
  });

  it('…nor by a word of the title of its figure, which is told already', () => {
    const parts = sheet({
      words: [word('(a)', 100, 60, 10), word('注油逆止弁', 125, 60, 10), word('(b)', 100, 360, 10), word('注油口金具', 125, 360, 10)],
      lines: [...figure(120, 90, 300, 180), ...figure(120, 390, 300, 180)],
    });
    expect(where(parts, 150, 94)).toEqual({ figure: '(a) 注油逆止弁', part: { x: 0, y: 0 } });
  });

  it('…if that is in the same bays, or in the same field: not by what is in the room next to it', () => {
    const rooms = { words: [word('洗面室', 330, 230), word('浴室', 450, 230), word('C1818', 330, 290, 6), word('C1818', 510, 290, 6)] };
    const plan = sheet(grid(names('X', 0, 6), names('Y', 4, 0), 200, 200), rooms);
    expect(where(plan, 340, 215)).toMatchObject({ axes: [['X2', 'X3'], ['Y3', 'Y4']], near: '洗面室' });
    expect(where(plan, 400, 215)).toEqual({ axes: [['X3', 'X4'], ['Y3', 'Y4']], part: { x: 1, y: 0 } });
    // On an axis, by what is on either side of it; and by what is there once, though it is elsewhere, too.
    expect(where(plan, 380, 232)).toMatchObject({ axes: [['X3'], ['Y3', 'Y4']], near: '洗面室' });
    expect(where(plan, 340, 280)).toMatchObject({ axes: [['X2', 'X3'], ['Y2', 'Y3']], near: 'C1818' });
  });

  it('tells it by the heading and the clause in the notes, and by nothing beside them', () => {
    const notes = [
      ['コンクリート工事', 100, 13], ['1. 強度は24N/mm2とする。', 124, 10], ['2. スランプは18cmとする。', 138, 10], ['鉄骨工事', 164, 13],
      ['1. 鋼材はSS400とする。', 188, 10],
    ] as const;
    const plan = sheet(grid(names('X', 0, 3), names('Y', 3, 0), 500, 200), { words: notes.map(([text, y, size]) => word(text, 80, y, size)) });
    expect(where(plan, 130, 134)).toEqual({ section: 'コンクリート工事', clause: '2', part: { x: 0, y: 0 } });
    expect(where(plan, 560, 260)).toMatchObject({ axes: [['X1'], ['Y2']] });
  });

  it('…and which of several notes with one heading it is: by the figure, or by what is near the heading', () => {
    const notes = (x: number, y: number) => [
      'NOTES:', '1. SEE PLAN FOR SIZES.', '2. USE GRADE 50 STEEL.', '3. FIELD WELD.',
    ].map((text, n) => word(text, x, y + 12 * n, 8));
    const details = sheet({ words: [named('BASE PLATE', 200, 280, 10), ...notes(170, 300), named('STAIR POST', 800, 280, 10), ...notes(770, 300)] });
    expect(where(details, 180, 324)).toMatchObject({ section: 'NOTES', clause: '2', ofSeveral: true, near: 'BASE PLATE' });
    expect(where(details, 780, 336)).toMatchObject({ section: 'NOTES', clause: '3', ofSeveral: true, near: 'STAIR POST' });
    const plan = sheet(grid(names('X', 0, 6), names('Y', 4, 0), 200, 200), { words: [word('注', 330, 270, 8), word('梁下端を揃える。', 346, 270, 8)] });
    expect(where(plan, 380, 270)).toMatchObject({ section: '注', ofSeveral: true, axes: [['X2', 'X3'], ['Y2', 'Y3']] });
  });

  it('takes what stands a little beside a figure for a part of it, if no other is as near', () => {
    const both = sheet(
      labels, { lines: figure(150, 200, 240, 240) }, { lines: figure(700, 200, 240, 240) }, under('1階平面図', 270, 520), under('2階平面図', 820, 520),
    );
    expect(where(both, 405, 300)).toMatchObject({ figure: '1階平面図' });
    expect(where(both, 545, 300)).not.toHaveProperty('figure');
    const close = sheet(
      labels, { lines: figure(150, 200, 240, 240) }, { lines: figure(420, 200, 240, 240) }, under('1階平面図', 270, 520), under('2階平面図', 540, 520),
    );
    expect(where(close, 405, 300)).not.toHaveProperty('figure');
  });

  it('…and the labels of a figure that stand under the one beside it for its own', () => {
    const callouts = [['モルタル', 330], ['コンクリート', 380], ['円環', 430], ['砕石', 480]] as const;
    const labelled = callouts.map(([text, y]) => word(text, 230, y));
    const leaders = labelled.map(({ bbox: { x, y, width, height } }) => line(x + width + 4, y + height / 2, 430, y + height / 2 + 6));
    const own = [word('砕石', 160, 260), line(180, 258, 200, 236)] as const;
    const two = sheet({
      words: [word('(a)', 130, 80, 10), word('SC-1', 155, 80, 10), word('(b)', 430, 80, 10), word('SC-4', 455, 80, 10), ...labelled, own[0]],
      lines: [...figure(120, 110, 150, 130), ...figure(400, 110, 200, 420), ...leaders, own[1]],
    });
    expect(where(two, 290, 482, 60, 6)).toMatchObject({ figure: '(b) SC-4', near: '砕石' });
    expect(where(two, 330, 332, 60, 6)).toMatchObject({ figure: '(b) SC-4', near: 'モルタル' });
    expect(where(two, 190, 247, 10, 10)).toMatchObject({ figure: '(a) SC-1', near: '砕石' });
  });

  it('…but gives the only note of a page to none of its figures: it is for all of them', () => {
    const parts = (more: ReturnType<typeof word>[]) => sheet({
      words: [word('(a)', 100, 60, 10), word('注油逆止弁', 125, 60, 10), word('(b)', 100, 360, 10), word('注油口金具', 125, 360, 10), ...more],
      lines: [...figure(120, 90, 300, 180), ...figure(120, 390, 300, 180)],
    });
    const last = [
      word('注', 120, 590, 9), word('(ア)', 140, 590, 9), word('材質は、特記による。', 165, 590, 9), word('(イ)', 140, 606, 9), word('台座を設ける。', 165, 606, 9),
    ];
    expect(where(parts(last), 180, 606)).toEqual({ section: '注', clause: '(イ)', part: { x: 0, y: 2 } });
    const each = [word('注', 120, 285, 9), word('鋳鉄製とする。', 140, 285, 9), word('注', 120, 585, 9), word('青銅製とする。', 140, 585, 9)];
    expect(where(parts(each), 160, 285)).toMatchObject({ figure: '(a) 注油逆止弁', section: '注', ofSeveral: true });
    expect(where(parts(each), 160, 585)).toMatchObject({ figure: '(b) 注油口金具', section: '注', ofSeveral: true });
  });

  it('tells a figure by its own title, and what has none by the numbered part it is in', () => {
    const parts = sheet(
      { words: [word('(a)', 100, 60, 10), word('送風機2番以上', 125, 60, 10), word('(b)', 100, 460, 10), word('送風機2番未満', 125, 460, 10)] },
      { lines: [...figure(120, 80, 200, 130), ...figure(420, 80, 200, 130)] },
      ...[['A部詳細図', 220], ['B部詳細図', 520]].flatMap(([text, x]) => [{
        words: [named(text as string, x as number, 420, 10)],
        lines: figure((x as number) - 80, 260, 160, 130),
      }]),
      { lines: figure(120, 490, 400, 200) },
    );
    expect(where(parts, 520, 320).figure).toBe('B部詳細図');
    expect(where(parts, 500, 150).figure).toBe('(a) 送風機2番以上');
    expect(where(parts, 300, 600).figure).toBe('(b) 送風機2番未満');
  });

  it('…the last of them no further than to what is said of them all, also right under it', () => {
    const parts = [word('(a) スリットフィン', 100, 60, 10), word('(b) ルーバーフィン', 100, 300, 10)];
    const said = [word('スリットフィン: 平板に切り込みを入れたもの', 100, 512), word('切り込みの幅', 100, 526)];
    const fins = sheet({ words: [...parts, ...said], lines: [80, 320].flatMap((y) => figure(120, y, 300, 180)) });
    expect([[250, 400], [130, 512], [130, 526]].map(([x, y]) => where(fins, x!, y!).figure)).toEqual(['(b) ルーバーフィン', undefined, undefined]);
  });

  it('…the last of them to the next heading over them all, and no further', () => {
    const headings = [
      word('1. 当期の業績', 100, 40, 10), word('(1) 経営成績', 100, 60, 10), word('(2) 資金の状況', 100, 300, 10), word('2. 配当の状況', 100, 540, 10),
    ];
    const report = sheet({ words: headings, lines: [80, 320, 560].flatMap((y) => figure(120, y, 500, 180)) });
    expect([170, 410, 650].map((y) => where(report, 400, y).figure)).toEqual(['(1) 経営成績', '(2) 資金の状況', undefined]);
  });

  it('takes what is said of a room under its name for that room, not for a note', () => {
    const said = ['LDK', '勾配天井', '床暖房', '壁付エアコン'].map((text, n) => word(text, 230, 290 + 13 * n + (n > 0 ? 6 : 0), n === 0 ? 16 : 9));
    const plan = sheet(grid(names('X', 0, 3), names('Y', 3, 0), 200, 200), { words: said });
    expect(where(plan, 240, 322)).toEqual({ axes: [['X0', 'X1'], ['Y1']], near: 'LDK', part: { x: 0, y: 1 } });
    // Where there is no plan the heading is all there is to tell.
    expect(where(sheet({ words: said }), 240, 322)).toMatchObject({ section: 'LDK' });
  });

  it('else says in which part of the sheet it is, as far as it is in one', () => {
    const empty = sheet({ lines: figure(100, 100, 900, 600) });
    expect(where(empty, 1100, 100)).toEqual({ part: { x: 2, y: 0 } });
    expect(where(empty, 595, 60, 1000, 20)).toEqual({ part: { y: 0 } });
    expect(where(empty, 595, 420, 1000, 700)).toEqual({ part: {} });
  });
});

describe('withWhere', () => {
  it('tells each change by the sheet it is on: the new one, or the old one for what is gone; whole pages have no place', () => {
    const plan = (prefix: string) => placesOf(sheet(grid(names(prefix, 0, 6), ['D', 'C', 'B', 'A'], 200, 200)), params);
    type Item = Pick<ChangeItem, 'target' | 'oldBox' | 'newBox'>;
    const items: Item[] = [
      { target: 'stroke', oldBox: at(260, 260), newBox: at(320, 260) },
      { target: 'text', oldBox: at(260, 260), newBox: null },
      { target: 'page', oldBox: null, newBox: null },
    ];
    const [older, newer] = [plan('X'), plan('Y')];
    const told = withWhere(items, { old: () => older, new: () => newer }, params);
    expect(told.map((item) => item.where?.axes?.[0] ?? null)).toEqual([['Y2'], ['X1'], null]);
    // A sheet is not read if nothing on it changed.
    const unread = (): Places => { throw new Error('read'); };
    expect(withWhere([items[0]!], { old: unread, new: () => newer }, params)).toHaveLength(1);
    expect(withWhere([items[2]!], { old: unread, new: unread }, params)).toEqual([items[2]]);
    // What is gone is told by what is still there.
    const rooms = (...texts: string[]) => placesOf(sheet({ words: texts.map((text, n) => word(text, 300, 300 + 40 * n)) }), params);
    const gone = withWhere(
      [{ target: 'stroke', oldBox: at(310, 316), newBox: null }], { old: () => rooms('和室', '押入'), new: () => rooms('洋室', '押入') }, params,
    );
    expect(gone[0]!.where!.near).toBe('押入');
  });

  it('tells what stands in the title block by its word there, not as a cell of a table: a form has no names of columns', () => {
    const cell = { target: 'table' as const, oldBox: null, table: { caption: null, part: 'cell' as const, row: ['日付'], column: ['丘の上の家新築工事'] } };
    const form = {
      size: { width: 1200, height: 800 },
      frame: null,
      block: { x: 900, y: 700, width: 250, height: 80 },
      headAt: ({ y }: Rect) => (y > 740 ? '日付' : null),
      figures: [],
      areParts: false,
      apart: [],
      pageNumbers: [],
      axes: [],
      fields: null,
      clauseAt: () => null,
      labels: [],
    } satisfies Places;
    const told = (y: number, over: Partial<typeof cell> = {}) => withWhere(
      [{ ...cell, newBox: at(1000, y, 60, 10), ...over }], { old: () => form, new: () => form }, params,
    )[0]!;
    expect(told(760)).toEqual({ target: 'text', oldBox: null, newBox: at(1000, 760, 60, 10), where: { block: true, near: '日付', part: {} } });
    // Where nothing says what it is, the names of the table are all there is; and a row put in is one.
    expect(told(710)).toMatchObject({ target: 'table', table: cell.table });
    const row = { ...cell.table, part: 'row' as 'cell' };
    expect(told(760, { table: row })).toMatchObject({ target: 'table', table: row });
  });
});
