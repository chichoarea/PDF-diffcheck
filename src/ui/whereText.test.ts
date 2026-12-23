import { describe, expect, it } from 'vitest';
import type { ChangeItem, Where } from '../core/report';
import { messages } from '../i18n';
import { whereText, type Placed } from './whereText';

const at = (where: Where | undefined, over: Partial<ChangeItem> = {}): Placed => ({
  oldValue: null,
  newBox: { x: 0, y: 0, width: 1, height: 1 },
  ...(where ? { where } : {}),
  ...over,
});
const said = (where: Where, over: Partial<ChangeItem> = {}) => [messages.ja, messages.zh, messages.en].map((t) => whereText(at(where, over), t));

describe('whereText', () => {
  it('names the figure, and the axes something is at or between', () => {
    expect(said({
      figure: '1階平面図',
      axes: [['X2', 'X3'], ['Y0']],
      part: { x: 1, y: 2 },
    })).toEqual(['1階平面図 X2–X3・Y0通り', '1階平面図 X2–X3轴/Y0轴', '1階平面図, grid X2–X3 / Y0']);
    expect(said({ axes: [['X2'], ['Y0']], part: { x: 1 } })).toEqual(['X2・Y0通り', 'X2轴/Y0轴', 'grid X2 / Y0']);
  });

  it('says of what is beyond the last axis that it is outside of it', () => {
    expect(said({ axes: [['X2', 'X3'], ['', 'Y0']], part: {} })).toEqual(['X2–X3通り・Y0通りの外側', 'X2–X3轴/Y0轴外侧', 'grid X2–X3, outside grid Y0']);
    expect(said({ axes: [['8', ''], ['', 'A']], near: 'CANOPY', part: {} })).toEqual([
      '8・A通りの外側「CANOPY」付近', '8轴外侧/A轴外侧“CANOPY”附近', 'outside grid 8 / A, near “CANOPY”',
    ]);
  });

  it('…and of an elevation, where the axes only say how far along it is, how far up it is as well', () => {
    expect(said({ figure: '東立面図', axes: [['Y2']], part: { y: 0 } })).toEqual(['東立面図 Y2通り 上部', '東立面図 Y2轴 上部', '東立面図, grid Y2, top']);
    expect(said({ axes: [['Y2', 'Y3']], part: { y: 2 } })).toEqual(['Y2–Y3通り ページ下部', 'Y2–Y3轴 页面下部', 'grid Y2–Y3, bottom of page']);
    expect(said({ figure: '東立面図', axes: [['Y2']], near: '竪樋', part: { y: 0 } })[0]).toBe('東立面図 Y2通り「竪樋」付近');
    expect(said({ axes: [['X2']], part: {} })).toEqual(['X2通り', 'X2轴', 'grid X2']);
  });

  it('gives the field of the frame, and what is written near it', () => {
    expect(said({ field: ['B3'], near: 'R9', part: { x: 0, y: 0 } })).toEqual(['区域B3・「R9」付近', 'B3区“R9”附近', 'zone B3, near “R9”']);
    expect(said({ field: ['A6', 'B6'], part: { x: 2, y: 0 } })).toEqual(['区域A6–B6', 'A6–B6区', 'zone A6–B6']);
  });

  it('…or that alone, of a figure or of the page', () => {
    expect(said({ near: 'トイレ', part: { x: 0, y: 0 } })).toEqual(['「トイレ」付近', '“トイレ”附近', 'near “トイレ”']);
    expect(said({ figure: '5 SECTION', near: 'W12x26', part: {} })).toEqual(['5 SECTION 「W12x26」付近', '5 SECTION “W12x26”附近', '5 SECTION, near “W12x26”']);
  });

  it('gives it with the axes too, where these leave room for more than one such thing: not at a crossing', () => {
    expect(said({ axes: [['3', '4'], ['C']], near: 'L6(1)', part: {} })).toEqual(['3–4・C通り「L6(1)」付近', '3–4轴/C轴“L6(1)”附近', 'grid 3–4 / C, near “L6(1)”']);
    expect(said({ figure: '1階平面図', axes: [['X2']], near: '浴室', part: {} })).toEqual([
      '1階平面図 X2通り「浴室」付近', '1階平面図 X2轴“浴室”附近', '1階平面図, grid X2, near “浴室”',
    ]);
    expect(said({ axes: [['3'], ['C']], near: '浴室', part: {} })).toEqual(['3・C通り', '3轴/C轴', 'grid 3 / C']);
  });

  it('gives the heading of a note and its clause as they are written', () => {
    expect(said({ section: 'CONCRETE', clause: '5', part: { x: 1, y: 1 } })).toEqual(['CONCRETE 5', 'CONCRETE 5', 'CONCRETE, item 5']);
    expect(said({ figure: '1階平面図', section: '【特記事項】', part: {} })).toEqual(['【特記事項】', '【特記事項】', '【特記事項】']);
  });

  it('says of a clause that was taken out that this was its number: another may have it now', () => {
    const gone = { oldValue: '5.4同一连接区段内的受拉钢筋', newBox: null };
    expect(said({ section: '五、钢筋混凝土构造', clause: '5.4', part: {} }, gone)).toEqual([
      '五、钢筋混凝土构造 5.4（旧）', '五、钢筋混凝土构造 5.4（旧版）', '五、钢筋混凝土构造, item 5.4 (old)',
    ]);
    // Its heading stands before the first number of a note.
    expect(said({ section: '注', clause: '(イ)', part: {} }, { ...gone, oldValue: '注(イ)支持質量とは、' })[0]).toBe('注 (イ)（旧）');
    // Not of words taken out of one that is still there.
    expect(said({ section: 'STEEL', clause: '5', part: {} }, { ...gone, oldValue: 'OR PAINTED' })[2]).toBe('STEEL, item 5');
  });

  it('…and which of several notes with one heading it is', () => {
    const note: Where = { section: '注', clause: '2', ofSeveral: true, part: { x: 2, y: 2 } };
    expect(said({ ...note, near: '后浇带详图' })).toEqual(['「后浇带详图」付近 注 2', '“后浇带详图”附近 注 2', 'near “后浇带详图”, 注, item 2']);
    expect(said({ ...note, figure: 'SECTION A', near: 'W12' })).toEqual(['SECTION A 注 2', 'SECTION A 注 2', 'SECTION A, 注, item 2']);
    expect(said({ ...note, field: ['G8'] })).toEqual(['区域G8 注 2', 'G8区 注 2', 'zone G8, 注, item 2']);
    expect(said({ ...note, axes: [['3', '4'], ['C']] })).toEqual(['3–4・C通り 注 2', '3–4轴/C轴 注 2', 'grid 3–4 / C, 注, item 2']);
    expect(said(note)).toEqual(['ページ右下 注 2', '页面右下 注 2', 'lower right of page, 注, item 2']);
  });

  it('says of the title block that it is that, and which word of it', () => {
    expect(said({ block: true, part: {} })).toEqual(['表題欄', '图签', 'title block']);
    expect(said({ block: true, near: 'DATE', part: {} })).toEqual(['表題欄「DATE」', '图签“DATE”', 'title block, “DATE”']);
  });

  it('says that it is outside of the frame, and on which side; and that it is the number of the page', () => {
    expect(said({ outside: true, part: { x: 0, y: 2 } })).toEqual(['図枠の外（左下）', '图框外（左下）', 'outside the frame, lower left']);
    expect(said({ outside: true, part: {} })).toEqual(['図枠の外', '图框外', 'outside the frame']);
    expect(said({ pageNumber: true, part: {} })).toEqual(['ページ番号', '页码', 'page number']);
  });

  it('says where there is nothing else in which part of the page it is, or of the figure', () => {
    expect(said({ part: { x: 2, y: 0 } })).toEqual(['ページ右上', '页面右上', 'upper right of page']);
    expect(said({ part: { y: 2 } })).toEqual(['ページ下部', '页面下部', 'bottom of page']);
    expect(said({ part: { x: 1, y: 1 } })).toEqual(['ページ中央', '页面中部', 'center of page']);
    expect(said({ figure: 'SECTION A', part: { x: 0 } })).toEqual(['SECTION A 左側', 'SECTION A 左侧', 'SECTION A, left side']);
    expect(said({ part: {} })).toEqual(['', '', '']);
    expect(said({ figure: 'SECTION A', part: {} })).toEqual(['SECTION A', 'SECTION A', 'SECTION A']);
  });

  it('says that it is the title of a figure', () => {
    expect(said({ figure: '1階平面図', atTitle: true, part: {} })).toEqual(['1階平面図（図名）', '1階平面図（图名）', '1階平面図 (title)']);
  });

  it('gives the title of a table; of one without a title where it is, but no cell that is beside it', () => {
    const table: ChangeItem['table'] = { part: 'cell', caption: '柱リスト', row: ['C1'], column: ['断面'] };
    expect(said({ figure: '1階平面図', near: 'C2', part: { x: 0, y: 1 } }, { table })).toEqual(['柱リスト', '柱リスト', '柱リスト']);
    expect(said({ near: 'C2', part: { x: 0, y: 1 } }, { table: { ...table, caption: null } })).toEqual(['ページ左側', '页面左侧', 'left side of page']);
    // Without the unit of its figures, which says nothing of where it is; one that has no other title has none.
    expect(said({ part: { x: 0, y: 1 } }, { table: { ...table, caption: '吹出口・吸込口 単位 mm' } })[0]).toBe('吹出口・吸込口');
    expect(said({ part: { x: 0, y: 1 } }, { table: { ...table, caption: '単位 mm' } })[0]).toBe('ページ左側');
    // The title block is ruled as a table is.
    expect(said({ block: true, part: {} }, { table })[0]).toBe('表題欄');
  });

  it('gives of a whole table where it is: what it is called, the line itself says', () => {
    const table: ChangeItem['table'] = { part: 'table', caption: '柱リスト', row: [], column: [] };
    expect(said({ figure: '1階平面図', near: '柱リスト', part: { x: 0, y: 1 } }, { table })[0]).toBe('1階平面図 左側');
    expect(said({ near: '柱リスト', part: { x: 2, y: 2 } }, { table })).toEqual(['ページ右下', '页面右下', 'lower right of page']);
  });

  it('says nothing where nothing is recorded', () => {
    expect(whereText(at(undefined), messages.ja)).toBe('');
  });
});
